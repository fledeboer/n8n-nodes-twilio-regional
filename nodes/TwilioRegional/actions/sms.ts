import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';

import { simplifyMessage, twilioApiRequest } from '../GenericFunctions';
import { purge } from './purge';
import type { Operation } from './utils';
import { getDateRange, getSender, getSid, listResources, readDateRange } from './utils';

const MESSAGING_SERVICE_SID = /^MG[0-9a-fA-F]{32}$/;
const MESSAGE_SID = /^(SM|MM)[0-9a-fA-F]{32}$/;

const getMessageSid = (context: IExecuteFunctions, i: number) =>
	getSid(context, i, 'messageSid', 'Message SID', MESSAGE_SID, 'SM or MM');

async function send(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const from = getSender(this, i);
	const to = (this.getNodeParameter('to', i) as string).trim();
	const message = this.getNodeParameter('message', i) as string;
	const options = this.getNodeParameter('options', i, {}) as IDataObject;

	const body: IDataObject = {
		To: to,
		Body: message,
	};
	if (MESSAGING_SERVICE_SID.test(from)) {
		body.MessagingServiceSid = from;
	} else {
		body.From = from;
	}
	if (options.statusCallback) {
		body.StatusCallback = options.statusCallback;
	}
	if (options.validityPeriod !== undefined) {
		body.ValidityPeriod = options.validityPeriod;
	}

	return await twilioApiRequest.call(this, 'POST', '/Messages.json', body);
}

async function get(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getMessageSid(this, i);
	const message = await twilioApiRequest.call(this, 'GET', `/Messages/${sid}.json`);
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	return simplify ? simplifyMessage(message, this.getTimezone()) : message;
}

async function getAll(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
	const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	const timeZone = this.getTimezone();

	const range = readDateRange(this, i, () =>
		getDateRange(filters.sentAfter, filters.sentBefore, filters.sentOn, timeZone),
	);

	const qs: IDataObject = {};
	if (filters.to) qs.To = String(filters.to).trim();
	if (filters.from) qs.From = String(filters.from).trim();

	// Twilio cannot filter messages by status or direction.
	const statuses = (filters.status as string[] | undefined) ?? [];
	const directions = (filters.direction as string[] | undefined) ?? [];
	const keep =
		statuses.length > 0 || directions.length > 0
			? (message: IDataObject) =>
					(statuses.length === 0 || statuses.includes(String(message.status))) &&
					(directions.length === 0 || directions.includes(String(message.direction)))
			: undefined;

	const messages = await listResources.call(this, {
		propertyName: 'messages',
		endpoint: '/Messages.json',
		qs,
		limit,
		dateParameter: 'DateSent',
		dateField: 'date_sent',
		range,
		keep,
	});
	return simplify ? messages.map((message) => simplifyMessage(message, timeZone)) : messages;
}

async function remove(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getMessageSid(this, i);
	await twilioApiRequest.call(this, 'DELETE', `/Messages/${sid}.json`);
	return { sid, deleted: true };
}

/** Clears the text of a message. Twilio keeps the rest of the record. */
async function redact(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getMessageSid(this, i);
	return await twilioApiRequest.call(this, 'POST', `/Messages/${sid}.json`, { Body: '' });
}

/** Statuses a message no longer leaves. Twilio refuses to change messages still on their way. */
const FINAL_MESSAGE_STATUSES = [
	'canceled',
	'delivered',
	'failed',
	'partially_delivered',
	'read',
	'received',
	'sent',
	'undelivered',
];

async function purgeMessages(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const action = this.getNodeParameter('purgeAction', i, 'redact') as 'delete' | 'redact';
	const filters = this.getNodeParameter('purgeFilters', i, {}) as IDataObject;

	const qs: IDataObject = {};
	if (filters.to) qs.To = String(filters.to).trim();
	if (filters.from) qs.From = String(filters.from).trim();
	const directions = (filters.direction as string[] | undefined) ?? [];

	return await purge.call(this, i, {
		propertyName: 'messages',
		endpoint: '/Messages.json',
		qs,
		dateParameter: 'DateSent',
		dateField: 'date_sent',
		keep: (message) =>
			FINAL_MESSAGE_STATUSES.includes(String(message.status)) &&
			(directions.length === 0 || directions.includes(String(message.direction))) &&
			// Already redacted messages are left alone.
			(action === 'delete' || String(message.body ?? '') !== ''),
		summaryKeys: ['sid', 'date_sent', 'direction', 'from', 'to', 'status'],
		apply: async (message) => {
			const path = `/Messages/${String(message.sid)}.json`;
			if (action === 'delete') await twilioApiRequest.call(this, 'DELETE', path);
			else await twilioApiRequest.call(this, 'POST', path, { Body: '' });
		},
		result: action === 'delete' ? 'deleted' : 'redacted',
	});
}

export const smsOperations: Record<string, Operation> = {
	send,
	get,
	getAll,
	delete: remove,
	redact,
	purge: purgeMessages,
};
