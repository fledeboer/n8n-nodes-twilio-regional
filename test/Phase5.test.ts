import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
} from 'n8n-workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TwilioRegional } from '../nodes/TwilioRegional/TwilioRegional.node';
import { purgeCutoff } from '../nodes/TwilioRegional/actions/purge';

const ACCOUNT_SID = 'AC00000000000000000000000000000000';
const IE1 = `https://api.dublin.ie1.twilio.com/2010-04-01/Accounts/${ACCOUNT_SID}`;
const sid = (prefix: string, n: number) => `${prefix}${String(n).padStart(32, '0')}`;

type Responder = (options: IHttpRequestOptions) => IDataObject | Promise<IDataObject>;

function run(params: IDataObject, respond: Responder, typeVersion = 1) {
	const httpRequestWithAuthentication = vi.fn(
		async (_name: string, options: IHttpRequestOptions) => await respond(options),
	);
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string, _index: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getCredentials: async () => ({ authType: 'apiKey', accountSid: ACCOUNT_SID, region: 'ie1' }),
		getNode: () => ({ name: 'Twilio Regional', type: 'twilioRegional', typeVersion }),
		continueOnFail: () => false,
		getTimezone: () => 'Europe/Berlin',
		helpers: { httpRequestWithAuthentication },
	} as unknown as IExecuteFunctions;
	const requests = () =>
		httpRequestWithAuthentication.mock.calls.map((call) => call[1] as IHttpRequestOptions);
	return { result: new TwilioRegional().execute.call(context), requests };
}

const body = (options: IHttpRequestOptions) => new URLSearchParams(options.body as string);

const NOW = new Date('2026-12-13T12:00:00Z');

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});
afterEach(() => {
	vi.useRealTimers();
});

describe('SMS → Redact', () => {
	it('clears the text of the message', async () => {
		const { result, requests } = run(
			{ resource: 'sms', operation: 'redact', messageSid: sid('SM', 1) },
			() => ({ sid: sid('SM', 1), body: '' }),
		);

		const [items] = await result;
		expect(items[0].json).toEqual({ sid: sid('SM', 1), body: '' });
		const [request] = requests();
		expect(request.method).toBe('POST');
		expect(request.url).toBe(`${IE1}/Messages/${sid('SM', 1)}.json`);
		expect(request.body).toBe('Body=');
	});
});

describe('Call → Delete', () => {
	it('deletes the call', async () => {
		const { result, requests } = run(
			{ resource: 'call', operation: 'delete', callSid: sid('CA', 7) },
			() => ({}),
		);

		const [items] = await result;
		expect(items[0].json).toEqual({ sid: sid('CA', 7), deleted: true });
		expect(requests()[0].method).toBe('DELETE');
		expect(requests()[0].url).toBe(`${IE1}/Calls/${sid('CA', 7)}.json`);
	});
});

const messages = [
	// 100 days old, delivered: purged
	{ sid: sid('SM', 1), status: 'delivered', direction: 'outbound-api', body: 'Hallo', from: '+353861234567', to: '+4915112345678', date_sent: 'Fri, 04 Sep 2026 10:00:00 +0000' },
	// already redacted
	{ sid: sid('SM', 2), status: 'received', direction: 'inbound', body: '', from: '+4915112345678', to: '+353861234567', date_sent: 'Fri, 04 Sep 2026 11:00:00 +0000' },
	// still on its way
	{ sid: sid('SM', 3), status: 'queued', direction: 'outbound-api', body: 'Neu', from: '+353861234567', to: '+4915112345678', date_sent: null },
	// too young: 10 days
	{ sid: sid('SM', 4), status: 'delivered', direction: 'outbound-api', body: 'Jung', from: '+353861234567', to: '+4915112345678', date_sent: 'Thu, 03 Dec 2026 10:00:00 +0000' },
	// inbound, 100 days old: purged
	{ sid: sid('SM', 5), status: 'received', direction: 'inbound', body: 'Antwort', from: '+4915112345678', to: '+353861234567', date_sent: 'Fri, 04 Sep 2026 12:00:00 +0000' },
];

const listOrApply =
	(list: IDataObject, apply: Responder = () => ({})): Responder =>
	(options) =>
		options.method === 'GET' ? list : apply(options);

describe('SMS → Purge', () => {
	const purge = { resource: 'sms', operation: 'purge', olderThanDays: 90 };

	it('lists only in a dry run and asks Twilio for the right days', async () => {
		const { result, requests } = run(purge, listOrApply({ messages }));

		const [items] = await result;
		expect(items.map((item) => item.json)).toEqual([
			{
				sid: sid('SM', 1),
				date_sent: '2026-09-04T12:00:00+02:00',
				direction: 'outbound-api',
				from: '+353861234567',
				to: '+4915112345678',
				status: 'delivered',
				result: 'dryRun',
			},
			expect.objectContaining({ sid: sid('SM', 5), result: 'dryRun' }),
		]);
		expect(requests()).toHaveLength(1);
		const list = requests()[0];
		expect(list.url).toBe(`${IE1}/Messages.json`);
		// 90 days before 2026-12-13
		expect(list.qs).toMatchObject({ 'DateSent<': '2026-09-14' });
	});

	it('redacts by default and reports failures without stopping', async () => {
		const { result, requests } = run(
			{ ...purge, dryRun: false },
			listOrApply({ messages }, (options) => {
				if (String(options.url).includes(sid('SM', 5))) {
					throw Object.assign(new Error('Request failed'), {
						response: { data: { code: 20009 } },
					});
				}
				return {};
			}),
		);

		const [items] = await result;
		expect(items.map((item) => [item.json.sid, item.json.result, item.json.errorCode])).toEqual([
			[sid('SM', 1), 'redacted', undefined],
			[sid('SM', 5), 'failed', 20009],
		]);
		const changes = requests().slice(1);
		expect(changes.map((request) => [request.method, body(request).get('Body')])).toEqual([
			['POST', ''],
			['POST', ''],
		]);
	});

	it('deletes, including redacted messages, and filters by direction', async () => {
		const { result, requests } = run(
			{ ...purge, dryRun: false, purgeAction: 'delete', purgeFilters: { direction: ['inbound'] } },
			listOrApply({ messages }),
		);

		const [items] = await result;
		expect(items.map((item) => [item.json.sid, item.json.result])).toEqual([
			[sid('SM', 2), 'deleted'],
			[sid('SM', 5), 'deleted'],
		]);
		expect(requests().slice(1).map((request) => request.method)).toEqual(['DELETE', 'DELETE']);
	});

	it('refuses less than one day', async () => {
		const { result } = run({ ...purge, olderThanDays: 0 }, listOrApply({ messages }));
		await expect(result).rejects.toThrow('"Older Than (Days)" must be at least 1');
	});
});

describe('Call → Purge', () => {
	it('deletes only calls that have ended', async () => {
		const calls = [
			{ sid: sid('CA', 1), status: 'completed', direction: 'inbound', from: '+4915112345678', to: '+353861234567', start_time: 'Fri, 04 Sep 2026 10:00:00 +0000' },
			{ sid: sid('CA', 2), status: 'in-progress', direction: 'inbound', from: '+4915112345678', to: '+353861234567', start_time: 'Fri, 04 Sep 2026 10:00:00 +0000' },
			{ sid: sid('CA', 3), status: 'no-answer', direction: 'outbound-api', from: '+353861234567', to: '+4915112345678', start_time: 'Fri, 04 Sep 2026 10:00:00 +0000' },
		];
		const { result, requests } = run(
			{ resource: 'call', operation: 'purge', olderThanDays: 30, dryRun: false, purgeFilters: { from: ' +353861234567 ' } },
			listOrApply({ calls }),
		);

		const [items] = await result;
		expect(items.map((item) => [item.json.sid, item.json.result])).toEqual([
			[sid('CA', 1), 'deleted'],
			[sid('CA', 3), 'deleted'],
		]);
		expect(requests()[0].qs).toMatchObject({ From: '+353861234567', 'StartTime<': '2026-11-13' });
		expect(requests().slice(1).map((request) => request.url)).toEqual([
			`${IE1}/Calls/${sid('CA', 1)}.json`,
			`${IE1}/Calls/${sid('CA', 3)}.json`,
		]);
	});
});

describe('purgeCutoff', () => {
	it('counts whole days back from now', () => {
		expect(purgeCutoff(1, NOW.getTime()).toISOString()).toBe('2026-12-12T12:00:00.000Z');
	});
});

describe('sender list (node version 1.1)', () => {
	it('reads the sender from a resource locator', async () => {
		const { result, requests } = run(
			{
				resource: 'sms',
				operation: 'send',
				from: { __rl: true, mode: 'list', value: '+353861234567' },
				to: '+4915112345678',
				message: 'Hallo',
			},
			() => ({ sid: sid('SM', 9) }),
			1.1,
		);

		await result;
		expect(body(requests()[0]).get('From')).toBe('+353861234567');
	});

	it('still reads the text field of version 1', async () => {
		const { result, requests } = run(
			{ resource: 'call', operation: 'make', from: ' +353861234567 ', to: '+4915112345678', content: 'say', sayText: 'Hallo' },
			() => ({ sid: sid('CA', 9) }),
		);

		await result;
		expect(body(requests()[0]).get('From')).toBe('+353861234567');
	});

	it('lists the numbers that can send SMS or make calls', async () => {
		const numbers = {
			incoming_phone_numbers: [
				{ sid: 'PN1', phone_number: '+353861234567', friendly_name: 'Support', capabilities: { sms: true, voice: true } },
				{ sid: 'PN2', phone_number: '+353869999999', friendly_name: '+353869999999', capabilities: { sms: false, voice: true } },
			],
		};
		const httpRequestWithAuthentication = vi.fn(async () => numbers);
		const context = {
			getCredentials: async () => ({ authType: 'apiKey', accountSid: ACCOUNT_SID, region: 'ie1' }),
			getNode: () => ({ name: 'Twilio Regional' }),
			helpers: { httpRequestWithAuthentication },
		} as unknown as ILoadOptionsFunctions;
		const { listSearch } = new TwilioRegional().methods;

		expect(await listSearch.getSmsNumbers.call(context)).toEqual({
			results: [{ name: '+353861234567 (Support)', value: '+353861234567' }],
		});
		expect((await listSearch.getVoiceNumbers.call(context)).results).toHaveLength(2);
		expect((await listSearch.getVoiceNumbers.call(context, 'support')).results).toEqual([
			{ name: '+353861234567 (Support)', value: '+353861234567' },
		]);
	});
});
