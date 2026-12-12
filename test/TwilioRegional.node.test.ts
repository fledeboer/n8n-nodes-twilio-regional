import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';

import { TwilioRegional } from '../nodes/TwilioRegional/TwilioRegional.node';

const ACCOUNT_SID = 'AC00000000000000000000000000000000';
const MESSAGE_SID = 'SM0123456789abcdef0123456789abcdef';
const BASE = `https://api.dublin.ie1.twilio.com/2010-04-01/Accounts/${ACCOUNT_SID}`;

const fullMessage = {
	sid: MESSAGE_SID,
	status: 'delivered',
	direction: 'outbound-api',
	from: '+353861234567',
	to: '+4915112345678',
	body: 'Hallo',
	num_segments: '1',
	price: '-0.07',
	price_unit: 'EUR',
	error_code: null,
	error_message: null,
	messaging_service_sid: null,
	date_created: 'Sat, 12 Dec 2026 10:00:00 +0000',
	date_sent: 'Sat, 12 Dec 2026 10:00:01 +0000',
	account_sid: ACCOUNT_SID,
	api_version: '2010-04-01',
	uri: `/2010-04-01/Accounts/${ACCOUNT_SID}/Messages/${MESSAGE_SID}.json`,
};

interface MockOptions {
	params: IDataObject;
	responses?: Array<IDataObject | Error>;
	region?: string;
	continueOnFail?: boolean;
}

function run({ params, responses = [], region = 'ie1', continueOnFail = false }: MockOptions) {
	const httpRequestWithAuthentication = vi.fn(async () => {
		const next = responses.shift() ?? {};
		if (next instanceof Error) throw next;
		return next;
	});
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string, _index: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getCredentials: async () => ({ authType: 'apiKey', accountSid: ACCOUNT_SID, region }),
		getNode: () => ({ name: 'Twilio Regional', type: 'twilioRegional', typeVersion: 1 }),
		continueOnFail: () => continueOnFail,
		getTimezone: () => 'Europe/Berlin',
		helpers: { httpRequestWithAuthentication },
	} as unknown as IExecuteFunctions;

	const requestAt = (index: number) =>
		(httpRequestWithAuthentication.mock.calls[index] as unknown[])[1] as IHttpRequestOptions;
	const result = new TwilioRegional().execute.call(context);
	return { result, httpRequestWithAuthentication, requestAt };
}

describe('SMS → Send', () => {
	const params = {
		resource: 'sms',
		operation: 'send',
		from: ' +353861234567 ',
		to: '+4915112345678',
		message: 'Hallo',
		options: {},
	};

	it('posts the message with From', async () => {
		const { result, requestAt } = run({ params, responses: [fullMessage] });

		const [items] = await result;
		expect(items).toEqual([{ json: fullMessage, pairedItem: { item: 0 } }]);
		expect(requestAt(0).method).toBe('POST');
		expect(requestAt(0).url).toBe(`${BASE}/Messages.json`);
		expect(requestAt(0).body).toBe('To=%2B4915112345678&Body=Hallo&From=%2B353861234567');
	});

	it('sends a Messaging Service SID as MessagingServiceSid, with the options', async () => {
		const { result, requestAt } = run({
			params: {
				...params,
				from: 'MG0123456789abcdef0123456789abcdef',
				options: { statusCallback: 'https://example.com/status', validityPeriod: 600 },
			},
			responses: [fullMessage],
		});

		await result;
		const body = new URLSearchParams(requestAt(0).body as string);
		expect(body.get('MessagingServiceSid')).toBe('MG0123456789abcdef0123456789abcdef');
		expect(body.has('From')).toBe(false);
		expect(body.get('StatusCallback')).toBe('https://example.com/status');
		expect(body.get('ValidityPeriod')).toBe('600');
	});

	it('stops in AU1 before calling Twilio', async () => {
		const { result, httpRequestWithAuthentication } = run({ params, region: 'au1' });

		await expect(result).rejects.toBeInstanceOf(NodeOperationError);
		await expect(result).rejects.toThrow('Twilio does not offer SMS in the Region');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('adds a hint for known Twilio error codes', async () => {
		const apiError = Object.assign(new Error('Request failed with status code 400'), {
			response: { status: 400, data: { code: 21211, message: 'Invalid To' } },
		});
		const { result } = run({ params, responses: [apiError] });

		const error = (await result.catch((caught: unknown) => caught)) as NodeApiError;
		expect(error).toBeInstanceOf(NodeApiError);
		expect(error.description).toContain('E.164');
		expect(error.description).toContain('21211');
	});

	it('returns the error as an item when Continue On Fail is set', async () => {
		const { result } = run({
			params,
			responses: [new Error('boom')],
			continueOnFail: true,
		});

		const [items] = await result;
		expect(items).toEqual([{ json: { error: 'boom' }, pairedItem: { item: 0 } }]);
	});
});

describe('SMS → Get', () => {
	it('returns the simplified message by default', async () => {
		const { result, requestAt } = run({
			params: { resource: 'sms', operation: 'get', messageSid: MESSAGE_SID },
			responses: [fullMessage],
		});

		const [items] = await result;
		expect(requestAt(0).method).toBe('GET');
		expect(requestAt(0).url).toBe(`${BASE}/Messages/${MESSAGE_SID}.json`);
		expect(items[0].json).not.toHaveProperty('uri');
		expect(items[0].json).toMatchObject({
			sid: MESSAGE_SID,
			status: 'delivered',
			date_sent: '2026-12-12T11:00:01+01:00',
		});
	});

	it('returns the raw message when Simplify is off', async () => {
		const { result } = run({
			params: { resource: 'sms', operation: 'get', messageSid: MESSAGE_SID, simplify: false },
			responses: [fullMessage],
		});

		const [items] = await result;
		expect(items[0].json).toEqual(fullMessage);
	});

	it('rejects an invalid SID without calling Twilio', async () => {
		const { result, httpRequestWithAuthentication } = run({
			params: { resource: 'sms', operation: 'get', messageSid: 'not-a-sid' },
		});

		await expect(result).rejects.toThrow('is not a valid Message SID');
		expect(httpRequestWithAuthentication).not.toHaveBeenCalled();
	});
});

describe('SMS → Get Many', () => {
	const at = (sid: string, status: string, direction: string, dateSent: string | null) => ({
		...fullMessage,
		sid,
		status,
		direction,
		date_sent: dateSent,
	});

	it('passes To and the UTC days to Twilio and checks the exact times itself', async () => {
		const { result, requestAt } = run({
			params: {
				resource: 'sms',
				operation: 'getAll',
				returnAll: true,
				filters: { to: '+4915112345678', sentAfter: '2026-12-12T14:00:00' },
			},
			responses: [
				{
					messages: [
						at('SM1', 'delivered', 'outbound-api', 'Sat, 12 Dec 2026 13:56:15 +0000'),
						at('SM2', 'delivered', 'outbound-api', 'Sat, 12 Dec 2026 12:59:59 +0000'),
						at('SM3', 'queued', 'outbound-api', null),
					],
					next_page_uri: null,
				},
			],
		});

		const [items] = await result;
		// 14:00 in Berlin is 13:00 UTC: only SM1 was sent after it.
		expect(items.map((item) => item.json.sid)).toEqual(['SM1']);
		expect(items[0].json.date_sent).toBe('2026-12-12T14:56:15+01:00');
		expect(requestAt(0).qs).toEqual({
			To: '+4915112345678',
			'DateSent>': '2026-12-12',
			PageSize: 1000,
		});
	});

	it('reads Sent On as the local day', async () => {
		const { result, requestAt } = run({
			params: {
				resource: 'sms',
				operation: 'getAll',
				returnAll: true,
				filters: { sentOn: '2026-12-12T00:00:00' },
			},
			responses: [
				{
					messages: [
						at('SM1', 'sent', 'outbound-api', 'Fri, 11 Dec 2026 23:30:00 +0000'),
						at('SM2', 'sent', 'outbound-api', 'Fri, 11 Dec 2026 22:30:00 +0000'),
						at('SM3', 'sent', 'outbound-api', 'Sat, 12 Dec 2026 23:30:00 +0000'),
					],
					next_page_uri: null,
				},
			],
		});

		const [items] = await result;
		expect(items.map((item) => item.json.sid)).toEqual(['SM1']);
		expect(requestAt(0).qs).toEqual({
			'DateSent>': '2026-12-11',
			'DateSent<': '2026-12-12',
			PageSize: 1000,
		});
	});

	it('filters by status and direction and applies the limit to the matches', async () => {
		const { result } = run({
			params: {
				resource: 'sms',
				operation: 'getAll',
				returnAll: false,
				limit: 2,
				filters: { status: ['failed', 'undelivered'], direction: ['outbound-api'] },
			},
			responses: [
				{
					messages: [
						at('SM1', 'failed', 'outbound-api', null),
						at('SM2', 'delivered', 'outbound-api', null),
						at('SM3', 'failed', 'inbound', null),
						at('SM4', 'undelivered', 'outbound-api', null),
						at('SM5', 'failed', 'outbound-api', null),
					],
					next_page_uri: null,
				},
			],
		});

		const [items] = await result;
		expect(items.map((item) => item.json.sid)).toEqual(['SM1', 'SM4']);
	});

	it('uses the limit as page size without own filters', async () => {
		const { result, requestAt } = run({
			params: { resource: 'sms', operation: 'getAll', returnAll: false, limit: 2, filters: {} },
			responses: [{ messages: [fullMessage, fullMessage, fullMessage], next_page_uri: null }],
		});

		const [items] = await result;
		expect(items).toHaveLength(2);
		expect(items[1].pairedItem).toEqual({ item: 0 });
		expect(requestAt(0).qs).toEqual({ PageSize: 2 });
	});

	it('rejects an invalid date', async () => {
		const { result } = run({
			params: {
				resource: 'sms',
				operation: 'getAll',
				returnAll: true,
				filters: { sentBefore: 'gestern' },
			},
		});

		await expect(result).rejects.toThrow('"gestern" is not a valid date');
	});
});

describe('SMS → Delete', () => {
	it('deletes the message and reports it', async () => {
		const { result, requestAt } = run({
			params: { resource: 'sms', operation: 'delete', messageSid: MESSAGE_SID },
			responses: [{}],
		});

		const [items] = await result;
		expect(requestAt(0).method).toBe('DELETE');
		expect(requestAt(0).url).toBe(`${BASE}/Messages/${MESSAGE_SID}.json`);
		expect(items[0].json).toEqual({ sid: MESSAGE_SID, deleted: true });
	});
});
