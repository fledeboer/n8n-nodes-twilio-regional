import type { IDataObject, IExecuteFunctions, IHttpRequestOptions } from 'n8n-workflow';
import { describe, expect, it, vi } from 'vitest';

import { TwilioRegional } from '../nodes/TwilioRegional/TwilioRegional.node';

const ACCOUNT_SID = 'AC00000000000000000000000000000000';
const CALL_SID = 'CA0123456789abcdef0123456789abcdef';

const call = {
	sid: CALL_SID,
	status: 'completed',
	direction: 'outbound-api',
	from: '+61212345678',
	to: '+4915112345678',
	duration: '42',
	price: '-0.05',
	price_unit: 'AUD',
	answered_by: null,
	parent_call_sid: null,
	date_created: 'Sat, 12 Dec 2026 09:59:58 +0000',
	start_time: 'Sat, 12 Dec 2026 10:00:00 +0000',
	end_time: 'Sat, 12 Dec 2026 10:00:42 +0000',
	account_sid: ACCOUNT_SID,
	uri: `/2010-04-01/Accounts/${ACCOUNT_SID}/Calls/${CALL_SID}.json`,
};

function run(params: IDataObject, responses: IDataObject[] = [], region = 'au1') {
	const httpRequestWithAuthentication = vi.fn(async () => responses.shift() ?? {});
	const context = {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name: string, _index: number, fallback?: unknown) =>
			name in params ? params[name] : fallback,
		getCredentials: async () => ({ authType: 'apiKey', accountSid: ACCOUNT_SID, region }),
		getNode: () => ({ name: 'Twilio Regional', type: 'twilioRegional', typeVersion: 1 }),
		continueOnFail: () => false,
		getTimezone: () => 'Australia/Sydney',
		helpers: { httpRequestWithAuthentication },
	} as unknown as IExecuteFunctions;
	const requestAt = (index: number) =>
		(httpRequestWithAuthentication.mock.calls[index] as unknown[])[1] as IHttpRequestOptions;
	return {
		result: new TwilioRegional().execute.call(context),
		httpRequestWithAuthentication,
		requestAt,
	};
}

const BASE = `https://api.sydney.au1.twilio.com/2010-04-01/Accounts/${ACCOUNT_SID}`;
const make = { resource: 'call', operation: 'make', from: '+61212345678', to: '+4915112345678' };

describe('Call → Make', () => {
	it('works in AU1 and reads a text aloud', async () => {
		const { result, requestAt } = run(
			{ ...make, content: 'say', sayText: 'Der Server <prod> ist down', sayLanguage: 'de-DE' },
			[call],
		);

		const [items] = await result;
		expect(items[0].json).toEqual(call);
		expect(requestAt(0).url).toBe(`${BASE}/Calls.json`);
		const body = new URLSearchParams(requestAt(0).body as string);
		expect(body.get('From')).toBe('+61212345678');
		expect(body.get('Twiml')).toBe(
			'<?xml version="1.0" encoding="UTF-8"?><Response><Say language="de-DE">Der Server &lt;prod&gt; ist down</Say></Response>',
		);
	});

	it('adds the voice when one is set', async () => {
		const { result, requestAt } = run(
			{ ...make, content: 'say', sayText: 'Hallo', sayLanguage: 'de-DE', sayVoice: 'Polly.Vicki-Neural' },
			[call],
		);

		await result;
		expect(new URLSearchParams(requestAt(0).body as string).get('Twiml')).toContain(
			'<Say language="de-DE" voice="Polly.Vicki-Neural">Hallo</Say>',
		);
	});

	it('sends own TwiML and rejects TwiML without <Response>', async () => {
		const ok = run({ ...make, content: 'twiml', twiml: '<Response><Hangup/></Response>' }, [call]);
		await ok.result;
		expect(new URLSearchParams(ok.requestAt(0).body as string).get('Twiml')).toBe(
			'<Response><Hangup/></Response>',
		);

		const bad = run({ ...make, content: 'twiml', twiml: '<Say>Hallo</Say>' });
		await expect(bad.result).rejects.toThrow('The TwiML has no <Response> element');
		expect(bad.httpRequestWithAuthentication).not.toHaveBeenCalled();
	});

	it('sends a URL with its method and all options', async () => {
		const { result, requestAt } = run(
			{
				...make,
				content: 'url',
				url: 'https://example.com/twiml',
				method: 'GET',
				callOptions: {
					statusCallback: 'https://example.com/status',
					statusCallbackEvent: ['answered', 'completed'],
					timeout: 20,
					timeLimit: 300,
					machineDetection: 'Enable',
					record: true,
				},
			},
			[call],
		);

		await result;
		const body = new URLSearchParams(requestAt(0).body as string);
		expect(body.get('Url')).toBe('https://example.com/twiml');
		expect(body.get('Method')).toBe('GET');
		expect(body.getAll('StatusCallbackEvent')).toEqual(['answered', 'completed']);
		expect(body.get('Timeout')).toBe('20');
		expect(body.get('TimeLimit')).toBe('300');
		expect(body.get('MachineDetection')).toBe('Enable');
		expect(body.get('Record')).toBe('true');
		expect(body.has('Twiml')).toBe(false);
	});

	it('leaves out machine detection when it is off', async () => {
		const { result, requestAt } = run(
			{ ...make, content: 'url', url: 'https://example.com/twiml', callOptions: { machineDetection: 'none' } },
			[call],
		);

		await result;
		expect(new URLSearchParams(requestAt(0).body as string).has('MachineDetection')).toBe(false);
	});
});

describe('Call → Get, Get Many, Hang Up', () => {
	it('gets a simplified call with local times', async () => {
		const { result, requestAt } = run({ resource: 'call', operation: 'get', callSid: CALL_SID }, [call]);

		const [items] = await result;
		expect(requestAt(0).url).toBe(`${BASE}/Calls/${CALL_SID}.json`);
		expect(items[0].json).not.toHaveProperty('uri');
		expect(items[0].json.start_time).toBe('2026-12-12T21:00:00+11:00');
	});

	it('rejects an invalid Call SID', async () => {
		const { result } = run({ resource: 'call', operation: 'get', callSid: 'SM123' });
		await expect(result).rejects.toThrow('is not a valid Call SID');
	});

	it('passes a single status to Twilio and checks several itself', async () => {
		const single = run(
			{ resource: 'call', operation: 'getAll', returnAll: true, filters: { status: ['busy'] } },
			[{ calls: [call], next_page_uri: null }],
		);
		await single.result;
		expect(single.requestAt(0).qs).toEqual({ Status: 'busy', PageSize: 1000 });

		const several = run(
			{
				resource: 'call',
				operation: 'getAll',
				returnAll: true,
				filters: { status: ['busy', 'no-answer'], startedOn: '2026-12-12' },
			},
			[
				{
					calls: [
						{ ...call, sid: 'CA1', status: 'busy' },
						{ ...call, sid: 'CA2', status: 'completed' },
						{ ...call, sid: 'CA3', status: 'no-answer', start_time: 'Sat, 12 Dec 2026 14:00:00 +0000' },
					],
					next_page_uri: null,
				},
			],
		);
		const [items] = await several.result;
		// 12 Dec in Sydney runs from 11 Dec 13:00 to 12 Dec 12:59:59 UTC: CA3 started after it.
		expect(items.map((item) => item.json.sid)).toEqual(['CA1']);
		expect(several.requestAt(0).qs).toEqual({
			'StartTime>': '2026-12-11',
			'StartTime<': '2026-12-12',
			PageSize: 1000,
		});
	});

	it('hangs up with status completed', async () => {
		const { result, requestAt } = run({ resource: 'call', operation: 'hangUp', callSid: CALL_SID }, [call]);

		const [items] = await result;
		expect(requestAt(0).method).toBe('POST');
		expect(requestAt(0).url).toBe(`${BASE}/Calls/${CALL_SID}.json`);
		expect(requestAt(0).body).toBe('Status=completed');
		expect(items[0].json).toEqual(call);
	});
});
