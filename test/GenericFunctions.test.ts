import { createHmac } from 'crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	INode,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';

import {
	computeTwilioSignature,
	encodeFormBody,
	getApiBaseUrl,
	getSigningToken,
	getTwilioErrorCode,
	getTwilioErrorHint,
	isValidTwilioSignature,
	simplifyMessage,
	supportsMessaging,
	twilioApiRequest,
	twilioApiRequestAllItems,
} from '../nodes/TwilioRegional/GenericFunctions';
import type { TwilioRegionalCredentials } from '../nodes/TwilioRegional/GenericFunctions';

const ACCOUNT_SID = 'AC00000000000000000000000000000000';

function mockContext(
	responses: IDataObject[],
	credentials: Partial<TwilioRegionalCredentials> = {},
) {
	const httpRequestWithAuthentication = vi.fn(async () => responses.shift() ?? {});
	const context = {
		getCredentials: vi.fn(async () => ({
			authType: 'authToken',
			accountSid: ACCOUNT_SID,
			region: 'ie1',
			...credentials,
		})),
		helpers: { httpRequestWithAuthentication },
	} as unknown as IExecuteFunctions;
	const requestAt = (index: number) =>
		(httpRequestWithAuthentication.mock.calls[index] as unknown[])[1] as IHttpRequestOptions;
	return { context, httpRequestWithAuthentication, requestAt };
}

describe('getApiBaseUrl', () => {
	it.each([
		['us1', 'https://api.twilio.com/2010-04-01'],
		['ie1', 'https://api.dublin.ie1.twilio.com/2010-04-01'],
		['au1', 'https://api.sydney.au1.twilio.com/2010-04-01'],
	])('uses the host of region %s', (region, expected) => {
		expect(getApiBaseUrl(region)).toBe(expected);
	});

	it('falls back to US1 for a missing or unknown region', () => {
		expect(getApiBaseUrl(undefined)).toBe('https://api.twilio.com/2010-04-01');
		expect(getApiBaseUrl('xx1')).toBe('https://api.twilio.com/2010-04-01');
	});
});

describe('getSigningToken', () => {
	it('uses the Auth Token when the credential authenticates with it', () => {
		expect(
			getSigningToken({ authType: 'authToken', accountSid: ACCOUNT_SID, authToken: ' secret ' }),
		).toBe('secret');
	});

	it('uses the webhook token when the credential authenticates with an API key', () => {
		expect(
			getSigningToken({
				authType: 'apiKey',
				accountSid: ACCOUNT_SID,
				authToken: 'ignored',
				webhookAuthToken: 'hook',
			}),
		).toBe('hook');
	});

	it('returns an empty string when no token is set', () => {
		expect(getSigningToken({ authType: 'apiKey', accountSid: ACCOUNT_SID })).toBe('');
	});
});

describe('Twilio signature', () => {
	// The example from Twilio's "Webhooks security" documentation.
	const authToken = '12345';
	const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
	const params = {
		CallSid: 'CA1234567890ABCDE',
		Caller: '+12349013030',
		Digits: '1234',
		From: '+12349013030',
		To: '+18005551212',
	};
	const expected = '0/KCTR6DLpKmkAf8muzZqo1nDgQ=';

	it('matches the signature from the Twilio documentation', () => {
		expect(computeTwilioSignature(authToken, url, params)).toBe(expected);
	});

	it('accepts a valid signature', () => {
		expect(isValidTwilioSignature(authToken, expected, url, params)).toBe(true);
	});

	it('rejects a changed parameter, a wrong token and a missing header', () => {
		expect(isValidTwilioSignature(authToken, expected, url, { ...params, Digits: '9' })).toBe(
			false,
		);
		expect(isValidTwilioSignature('other', expected, url, params)).toBe(false);
		expect(isValidTwilioSignature(authToken, undefined, url, params)).toBe(false);
		expect(isValidTwilioSignature('', expected, url, params)).toBe(false);
	});

	it('accepts a signature made over the URL with the default port', () => {
		const signedWithPort = computeTwilioSignature(
			authToken,
			'https://mycompany.com:443/myapp.php?foo=1&bar=2',
			params,
		);
		expect(isValidTwilioSignature(authToken, signedWithPort, url, params)).toBe(true);
	});

	it('accepts a signature made over the URL without the default port', () => {
		const signedWithoutPort = computeTwilioSignature(authToken, url, params);
		expect(
			isValidTwilioSignature(
				authToken,
				signedWithoutPort,
				'https://mycompany.com:443/myapp.php?foo=1&bar=2',
				params,
			),
		).toBe(true);
	});

	it('signs repeated parameters once per sorted, distinct value', () => {
		const signature = computeTwilioSignature(authToken, url, {
			MediaUrl: ['b', 'a', 'b'],
		});
		const manual = createHmac('sha1', authToken)
			.update(`${url}MediaUrlaMediaUrlb`)
			.digest('base64');
		expect(signature).toBe(manual);
	});
});

describe('encodeFormBody', () => {
	it('repeats array values and drops undefined and null', () => {
		expect(
			encodeFormBody({
				To: '+4915112345678',
				MediaUrl: ['https://a.example/1.png', 'https://a.example/2.png'],
				Empty: undefined,
				Nothing: null,
			}),
		).toBe(
			'To=%2B4915112345678&MediaUrl=https%3A%2F%2Fa.example%2F1.png&MediaUrl=https%3A%2F%2Fa.example%2F2.png',
		);
	});
});

describe('twilioApiRequest', () => {
	it('sends a form-encoded body to the region of the credential', async () => {
		const { context, requestAt } = mockContext([{ sid: 'SM1' }]);

		const response = await twilioApiRequest.call(context, 'POST', '/Messages.json', {
			To: '+4915112345678',
			Body: 'Hallo',
		});

		expect(response).toEqual({ sid: 'SM1' });
		const options = requestAt(0);
		expect(options.url).toBe(
			`https://api.dublin.ie1.twilio.com/2010-04-01/Accounts/${ACCOUNT_SID}/Messages.json`,
		);
		expect(options.body).toBe('To=%2B4915112345678&Body=Hallo');
		expect(options.headers).toEqual({ 'Content-Type': 'application/x-www-form-urlencoded' });
	});

	it('sends no body on GET', async () => {
		const { context, requestAt } = mockContext([{}]);

		await twilioApiRequest.call(context, 'GET', '/Messages.json', { ignored: 'x' }, { To: '+49' });

		const options = requestAt(0);
		expect(options.body).toBeUndefined();
		expect(options.qs).toEqual({ To: '+49' });
	});
});

describe('twilioApiRequestAllItems', () => {
	const nextPage = `/2010-04-01/Accounts/${ACCOUNT_SID}/Messages.json?PageSize=2&Page=1&PageToken=PA1`;

	it('follows next_page_uri until the last page', async () => {
		const { context, httpRequestWithAuthentication, requestAt } = mockContext([
			{ messages: [{ sid: 'SM1' }, { sid: 'SM2' }], next_page_uri: nextPage },
			{ messages: [{ sid: 'SM3' }], next_page_uri: null },
		]);

		const items = await twilioApiRequestAllItems.call(context, 'messages', '/Messages.json', {
			To: '+49',
		});

		expect(items.map((item) => item.sid)).toEqual(['SM1', 'SM2', 'SM3']);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(requestAt(0).qs).toEqual({ To: '+49', PageSize: 1000 });
		expect(requestAt(1).url).toBe(`https://api.dublin.ie1.twilio.com${nextPage}`);
		expect(requestAt(1).qs).toEqual({});
	});

	it('stops once the limit is reached', async () => {
		const { context, httpRequestWithAuthentication, requestAt } = mockContext([
			{ messages: [{ sid: 'SM1' }, { sid: 'SM2' }], next_page_uri: nextPage },
		]);

		const items = await twilioApiRequestAllItems.call(
			context,
			'messages',
			'/Messages.json',
			{},
			2,
		);

		expect(items).toHaveLength(2);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(1);
		expect(requestAt(0).qs).toEqual({ PageSize: 2 });
	});

	it('returns an empty list when the property is missing', async () => {
		const { context } = mockContext([{ next_page_uri: null }]);

		expect(await twilioApiRequestAllItems.call(context, 'messages', '/Messages.json')).toEqual([]);
	});
});

describe('Phase 1 helpers', () => {
	it('allows SMS only in US1 and IE1', () => {
		expect(supportsMessaging('us1')).toBe(true);
		expect(supportsMessaging('ie1')).toBe(true);
		expect(supportsMessaging(undefined)).toBe(true);
		expect(supportsMessaging('au1')).toBe(false);
	});

	it('finds the Twilio error code in a raw and in an already wrapped error', () => {
		const raw = Object.assign(new Error('Request failed'), {
			response: { status: 404, data: { code: 20404, message: 'Not found' } },
		});
		expect(getTwilioErrorCode(raw)).toBe(20404);

		const node = { name: 'Twilio Regional', type: 'twilioRegional', typeVersion: 1 } as INode;
		const wrapped = new NodeApiError(node, raw as unknown as JsonObject);
		expect(getTwilioErrorCode(wrapped)).toBe(20404);

		expect(getTwilioErrorCode(new Error('plain'))).toBeUndefined();
	});

	it('links unknown codes and explains known ones', () => {
		expect(getTwilioErrorHint({ response: { data: { code: 21610 } } })).toContain('unsubscribed');
		expect(getTwilioErrorHint({ response: { data: { code: 30001 } } })).toBe(
			'Twilio error 30001: https://www.twilio.com/docs/api/errors/30001',
		);
	});

	it('keeps only the main message fields', () => {
		expect(simplifyMessage({ sid: 'SM1', status: 'sent', uri: '/x', subresource_uris: {} })).toEqual({
			sid: 'SM1',
			status: 'sent',
		});
	});

	it('gives simplified dates in the workflow time zone', () => {
		const message = { sid: 'SM1', date_sent: 'Sat, 12 Dec 2026 13:56:15 +0000', date_created: null };
		expect(simplifyMessage(message, 'Europe/Berlin')).toEqual({
			sid: 'SM1',
			date_sent: '2026-12-12T14:56:15+01:00',
			date_created: null,
		});
		expect(simplifyMessage(message)).toEqual(message);
	});
});

describe('twilioApiRequestAllItems with a filter', () => {
	it('reads full pages and counts only the kept entries', async () => {
		const nextPage = `/2010-04-01/Accounts/${ACCOUNT_SID}/Messages.json?Page=1&PageToken=PA1`;
		const { context, httpRequestWithAuthentication, requestAt } = mockContext([
			{ messages: [{ sid: 'SM1', ok: false }, { sid: 'SM2', ok: true }], next_page_uri: nextPage },
			{ messages: [{ sid: 'SM3', ok: true }, { sid: 'SM4', ok: true }], next_page_uri: null },
		]);

		const items = await twilioApiRequestAllItems.call(
			context,
			'messages',
			'/Messages.json',
			{},
			2,
			(item) => item.ok === true,
		);

		expect(items.map((item) => item.sid)).toEqual(['SM2', 'SM3']);
		expect(httpRequestWithAuthentication).toHaveBeenCalledTimes(2);
		expect(requestAt(0).qs).toEqual({ PageSize: 1000 });
	});
});
