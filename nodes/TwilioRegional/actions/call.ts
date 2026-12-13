import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { simplifyCall, twilioApiRequest } from '../GenericFunctions';
import { sayTwiml } from '../TwiML';
import { purge } from './purge';
import type { Operation } from './utils';
import { getDateRange, getSender, getSid, listResources, readDateRange } from './utils';

const CALL_SID = /^CA[0-9a-fA-F]{32}$/;

const getCallSid = (context: IExecuteFunctions, i: number) =>
	getSid(context, i, 'callSid', 'Call SID', CALL_SID, 'CA');

/** What the call does once it is answered: TwiML or a URL that returns TwiML. */
function getCallInstructions(context: IExecuteFunctions, i: number): IDataObject {
	const content = context.getNodeParameter('content', i) as 'say' | 'twiml' | 'url';

	if (content === 'say') {
		const text = context.getNodeParameter('sayText', i) as string;
		const language = context.getNodeParameter('sayLanguage', i, 'de-DE') as string;
		const voice = context.getNodeParameter('sayVoice', i, '') as string;
		return { Twiml: sayTwiml(text, language, voice) };
	}

	if (content === 'twiml') {
		const twiml = (context.getNodeParameter('twiml', i) as string).trim();
		if (!twiml.includes('<Response')) {
			throw new NodeOperationError(context.getNode(), 'The TwiML has no <Response> element', {
				description: 'TwiML is wrapped in <Response>…</Response>, e.g. <Response><Say>Hallo</Say></Response>.',
				itemIndex: i,
			});
		}
		return { Twiml: twiml };
	}

	return {
		Url: (context.getNodeParameter('url', i) as string).trim(),
		Method: context.getNodeParameter('method', i, 'POST') as string,
	};
}

async function make(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const options = this.getNodeParameter('callOptions', i, {}) as IDataObject;

	const body: IDataObject = {
		From: getSender(this, i),
		To: (this.getNodeParameter('to', i) as string).trim(),
		...getCallInstructions(this, i),
	};
	if (options.statusCallback) {
		body.StatusCallback = options.statusCallback;
		const events = (options.statusCallbackEvent as string[] | undefined) ?? [];
		if (events.length > 0) body.StatusCallbackEvent = events;
	}
	if (options.timeout !== undefined) body.Timeout = options.timeout;
	if (options.timeLimit !== undefined) body.TimeLimit = options.timeLimit;
	if (options.machineDetection && options.machineDetection !== 'none') {
		body.MachineDetection = options.machineDetection;
	}
	if (options.record === true) body.Record = true;

	return await twilioApiRequest.call(this, 'POST', '/Calls.json', body);
}

async function get(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getCallSid(this, i);
	const call = await twilioApiRequest.call(this, 'GET', `/Calls/${sid}.json`);
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	return simplify ? simplifyCall(call, this.getTimezone()) : call;
}

async function getAll(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
	const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	const timeZone = this.getTimezone();

	const range = readDateRange(this, i, () =>
		getDateRange(filters.startedAfter, filters.startedBefore, filters.startedOn, timeZone),
	);

	const qs: IDataObject = {};
	if (filters.to) qs.To = String(filters.to).trim();
	if (filters.from) qs.From = String(filters.from).trim();

	// Twilio filters calls by one status; several are checked here.
	const statuses = (filters.status as string[] | undefined) ?? [];
	if (statuses.length === 1) qs.Status = statuses[0];
	const keep =
		statuses.length > 1
			? (call: IDataObject) => statuses.includes(String(call.status))
			: undefined;

	const calls = await listResources.call(this, {
		propertyName: 'calls',
		endpoint: '/Calls.json',
		qs,
		limit,
		dateParameter: 'StartTime',
		dateField: 'start_time',
		range,
		keep,
	});
	return simplify ? calls.map((call) => simplifyCall(call, timeZone)) : calls;
}

async function hangUp(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getCallSid(this, i);
	// "completed" ends a call in any state; "canceled" would leave answered calls running.
	return await twilioApiRequest.call(this, 'POST', `/Calls/${sid}.json`, {
		Status: 'completed',
	});
}

async function remove(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getCallSid(this, i);
	await twilioApiRequest.call(this, 'DELETE', `/Calls/${sid}.json`);
	return { sid, deleted: true };
}

/** Statuses of calls that have ended. Twilio only deletes those. */
const ENDED_CALL_STATUSES = ['busy', 'canceled', 'completed', 'failed', 'no-answer'];

async function purgeCalls(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const filters = this.getNodeParameter('purgeFilters', i, {}) as IDataObject;
	const qs: IDataObject = {};
	if (filters.to) qs.To = String(filters.to).trim();
	if (filters.from) qs.From = String(filters.from).trim();

	return await purge.call(this, i, {
		propertyName: 'calls',
		endpoint: '/Calls.json',
		qs,
		dateParameter: 'StartTime',
		dateField: 'start_time',
		keep: (call) => ENDED_CALL_STATUSES.includes(String(call.status)),
		summaryKeys: ['sid', 'start_time', 'direction', 'from', 'to', 'status'],
		apply: async (call) => {
			await twilioApiRequest.call(this, 'DELETE', `/Calls/${String(call.sid)}.json`);
		},
		result: 'deleted',
	});
}

export const callOperations: Record<string, Operation> = {
	make,
	get,
	getAll,
	hangUp,
	delete: remove,
	purge: purgeCalls,
};
