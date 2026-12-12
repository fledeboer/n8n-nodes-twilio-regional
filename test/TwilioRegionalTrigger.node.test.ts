import type { IDataObject, IHookFunctions, IWebhookFunctions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';

import { computeTwilioSignature } from '../nodes/TwilioRegional/GenericFunctions';
import { replyTwiml, TwilioRegionalTrigger } from '../nodes/TwilioRegional/TwilioRegionalTrigger.node';

const ACCOUNT_SID = 'AC00000000000000000000000000000000';
const AUTH_TOKEN = 'regional-auth-token';
const WEBHOOK_URL = 'https://n8n.example.com/webhook/abc/webhook';
const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

const incomingSms = {
	MessageSid: 'SM0123456789abcdef0123456789abcdef',
	From: '+4915112345678',
	To: '+353861234567',
	Body: 'Hallo',
};

const statusCallback = {
	MessageSid: 'SM0123456789abcdef0123456789abcdef',
	MessageStatus: 'delivered',
	To: '+4915112345678',
};

function webhookContext(params: IDataObject, body: IDataObject, signature?: string) {
	const send = vi.fn();
	const res = { status: vi.fn(), type: vi.fn(), send };
	res.status.mockReturnValue(res);
	res.type.mockReturnValue(res);

	const context = {
		getBodyData: () => body,
		getResponseObject: () => res,
		getHeaderData: () => ({ 'x-twilio-signature': signature }),
		getRequestObject: () => ({ originalUrl: '/webhook/abc/webhook' }),
		getNodeWebhookUrl: () => WEBHOOK_URL,
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getCredentials: async () => ({
			authType: 'authToken',
			accountSid: ACCOUNT_SID,
			authToken: AUTH_TOKEN,
			region: 'ie1',
		}),
		helpers: { returnJsonArray: (data: IDataObject) => [{ json: data }] },
	} as unknown as IWebhookFunctions;

	return { context, res, send };
}

const sign = (body: IDataObject) => computeTwilioSignature(AUTH_TOKEN, WEBHOOK_URL, body);

describe('webhook: signature', () => {
	it('rejects a request with a wrong signature', async () => {
		const { context, res } = webhookContext({}, incomingSms, 'wrong');

		const result = await new TwilioRegionalTrigger().webhook.call(context);

		expect(res.status).toHaveBeenCalledWith(401);
		expect(result).toEqual({ noWebhookResponse: true });
	});

	it('accepts an unsigned request when validation is off', async () => {
		const { context } = webhookContext({ validateSignature: false }, incomingSms);

		const result = await new TwilioRegionalTrigger().webhook.call(context);

		expect(result.workflowData).toEqual([[{ json: incomingSms }]]);
	});
});

describe('webhook: incoming SMS', () => {
	it('answers with empty TwiML by default', async () => {
		const { context, send } = webhookContext({}, incomingSms, sign(incomingSms));

		const result = await new TwilioRegionalTrigger().webhook.call(context);

		expect(send).toHaveBeenCalledWith(EMPTY_TWIML);
		expect(result).toEqual({ noWebhookResponse: true, workflowData: [[{ json: incomingSms }]] });
	});

	it('answers with an escaped reply text', async () => {
		const { context, send } = webhookContext(
			{ reply: 'text', replyText: 'Danke! <Team> & "Support"' },
			incomingSms,
			sign(incomingSms),
		);

		await new TwilioRegionalTrigger().webhook.call(context);

		expect(send).toHaveBeenCalledWith(
			'<?xml version="1.0" encoding="UTF-8"?><Response><Message>Danke! &lt;Team&gt; &amp; &quot;Support&quot;</Message></Response>',
		);
	});

	it('sends empty TwiML when the reply text is blank', async () => {
		const { context, send } = webhookContext(
			{ reply: 'text', replyText: '   ' },
			incomingSms,
			sign(incomingSms),
		);

		await new TwilioRegionalTrigger().webhook.call(context);

		expect(send).toHaveBeenCalledWith(EMPTY_TWIML);
	});

	it("answers with empty TwiML for the removed 'responseNode' setting of 0.4.0", async () => {
		const { context, send } = webhookContext({ reply: 'responseNode' }, incomingSms, sign(incomingSms));

		const result = await new TwilioRegionalTrigger().webhook.call(context);

		expect(send).toHaveBeenCalledWith(EMPTY_TWIML);
		expect(result).toEqual({ noWebhookResponse: true, workflowData: [[{ json: incomingSms }]] });
	});

	it('always answers Twilio right away', () => {
		const [webhook] = new TwilioRegionalTrigger().description.webhooks ?? [];
		expect(webhook.responseMode).toBe('onReceived');
	});
});

describe('webhook: message status', () => {
	it('starts the workflow for every status without a filter', async () => {
		const { context, send } = webhookContext(
			{ event: 'messageStatus' },
			statusCallback,
			sign(statusCallback),
		);

		const result = await new TwilioRegionalTrigger().webhook.call(context);

		expect(send).toHaveBeenCalledWith(EMPTY_TWIML);
		expect(result.workflowData).toEqual([[{ json: statusCallback }]]);
	});

	it('only starts the workflow for the selected statuses', async () => {
		const params = { event: 'messageStatus', statusOptions: { statuses: ['failed', 'undelivered'] } };

		const delivered = webhookContext(params, statusCallback, sign(statusCallback));
		const skipped = await new TwilioRegionalTrigger().webhook.call(delivered.context);
		expect(skipped).toEqual({ noWebhookResponse: true });
		expect(delivered.send).toHaveBeenCalledWith(EMPTY_TWIML);

		const failedBody = { ...statusCallback, MessageStatus: 'failed', ErrorCode: '30003' };
		const failed = webhookContext(params, failedBody, sign(failedBody));
		const started = await new TwilioRegionalTrigger().webhook.call(failed.context);
		expect(started.workflowData).toEqual([[{ json: failedBody }]]);
	});

	it('ignores a reply setting left over from the incoming event', async () => {
		const { context, send } = webhookContext(
			{ event: 'messageStatus', reply: 'responseNode' },
			statusCallback,
			sign(statusCallback),
		);

		const result = await new TwilioRegionalTrigger().webhook.call(context);

		expect(send).toHaveBeenCalledWith(EMPTY_TWIML);
		expect(result.noWebhookResponse).toBe(true);
	});
});

function hookContext(params: IDataObject, staticData: IDataObject = {}, region = 'ie1') {
	const httpRequestWithAuthentication = vi.fn(async () => ({
		sms_url: 'https://old.example.com/sms',
		sms_method: 'POST',
	}));
	const context = {
		getNodeWebhookUrl: () => WEBHOOK_URL,
		getNodeParameter: (name: string, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getCredentials: async () => ({
			authType: 'authToken',
			accountSid: ACCOUNT_SID,
			authToken: AUTH_TOKEN,
			region,
		}),
		getWorkflowStaticData: () => staticData,
		getNode: () => ({ name: 'Twilio Regional Trigger', type: 'twilioRegionalTrigger', typeVersion: 1 }),
		logger: { warn: vi.fn() },
		helpers: { httpRequestWithAuthentication },
	} as unknown as IHookFunctions;
	return { context, httpRequestWithAuthentication, staticData };
}

describe('webhook methods', () => {
	const hooks = new TwilioRegionalTrigger().webhookMethods.default;

	it('registers nothing for message status', async () => {
		const { context, httpRequestWithAuthentication } = hookContext({ event: 'messageStatus' });

		expect(await hooks.checkExists.call(context)).toBe(true);
		expect(await hooks.create.call(context)).toBe(true);
		expect(await hooks.delete.call(context)).toBe(true);
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('sets the SMS webhook of the number and remembers the previous one', async () => {
		const { context, httpRequestWithAuthentication, staticData } = hookContext({
			phoneNumber: 'PN1',
		});

		await hooks.create.call(context);

		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		const update = (httpRequestWithAuthentication.mock.calls[1] as unknown[])[1] as IDataObject;
		expect(update.method).toBe('POST');
		expect(new URLSearchParams(update.body as string).get('SmsUrl')).toBe(WEBHOOK_URL);
		expect(staticData).toMatchObject({
			phoneNumberSid: 'PN1',
			previousSmsUrl: 'https://old.example.com/sms',
		});
	});

	it('still restores a number after the event was switched to message status', async () => {
		const { context, httpRequestWithAuthentication, staticData } = hookContext(
			{ event: 'messageStatus' },
			{ phoneNumberSid: 'PN1', previousSmsUrl: 'https://old.example.com/sms' },
		);
		httpRequestWithAuthentication.mockResolvedValueOnce({ sms_url: WEBHOOK_URL, sms_method: 'POST' });

		expect(await hooks.delete.call(context)).toBe(true);

		const restore = (httpRequestWithAuthentication.mock.calls[1] as unknown[])[1] as IDataObject;
		expect(new URLSearchParams(restore.body as string).get('SmsUrl')).toBe(
			'https://old.example.com/sms',
		);
		expect(staticData).toEqual({});
	});

	it('refuses to activate in AU1', async () => {
		const { context } = hookContext({ phoneNumber: 'PN1' }, {}, 'au1');

		await expect(hooks.create.call(context)).rejects.toThrow('Twilio does not offer SMS');
	});
});

describe('replyTwiml', () => {
	it('wraps the text in a Message element', () => {
		expect(replyTwiml("It's ok")).toBe(
			'<?xml version="1.0" encoding="UTF-8"?><Response><Message>It&apos;s ok</Message></Response>',
		);
	});
});
