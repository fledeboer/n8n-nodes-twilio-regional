import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	assertMessagingRegion,
	CREDENTIAL_NAME,
	getTwilioErrorHint,
	simplifyMessage,
	twilioApiRequest,
	twilioApiRequestAllItems,
} from './GenericFunctions';
import { dayInTimeZone, parseInTimeZone, parseTwilioDate, utcDay } from './DateFunctions';
import { smsFields, smsOperations } from './descriptions/SmsDescription';

const MESSAGING_SERVICE_SID = /^MG[0-9a-fA-F]{32}$/;
const MESSAGE_SID = /^(SM|MM)[0-9a-fA-F]{32}$/;

function getMessageSid(context: IExecuteFunctions, itemIndex: number): string {
	const sid = (context.getNodeParameter('messageSid', itemIndex) as string).trim();
	if (!MESSAGE_SID.test(sid)) {
		throw new NodeOperationError(context.getNode(), `"${sid}" is not a valid Message SID`, {
			description: 'A Message SID starts with SM or MM followed by 32 hexadecimal characters.',
			itemIndex,
		});
	}
	return sid;
}

async function sendSms(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const from = (this.getNodeParameter('from', i) as string).trim();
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

async function getSms(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getMessageSid(this, i);
	const message = await twilioApiRequest.call(this, 'GET', `/Messages/${sid}.json`);
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	return simplify ? simplifyMessage(message, this.getTimezone()) : message;
}

interface DateRange {
	from?: Date;
	to?: Date;
}

/** The time range of the date filters, read in the workflow's time zone. */
function getDateRange(filters: IDataObject, timeZone: string): DateRange {
	const range: DateRange = {};
	if (filters.sentAfter) range.from = parseInTimeZone(String(filters.sentAfter), timeZone);
	if (filters.sentBefore) range.to = parseInTimeZone(String(filters.sentBefore), timeZone);
	if (filters.sentOn) {
		const day = dayInTimeZone(String(filters.sentOn), timeZone);
		range.from = range.from && range.from > day.start ? range.from : day.start;
		range.to = range.to && range.to < day.end ? range.to : day.end;
	}
	return range;
}

async function getManySms(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', i, 50) as number);
	const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
	const simplify = this.getNodeParameter('simplify', i, true) as boolean;
	const timeZone = this.getTimezone();

	let range: DateRange;
	try {
		range = getDateRange(filters, timeZone);
	} catch (error) {
		throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex: i });
	}

	const qs: IDataObject = {};
	if (filters.to) qs.To = String(filters.to).trim();
	if (filters.from) qs.From = String(filters.from).trim();
	// Twilio compares DateSent by UTC day. It narrows the log to the days that
	// matter; the exact times are checked below.
	if (range.from) qs['DateSent>'] = utcDay(range.from);
	if (range.to) qs['DateSent<'] = utcDay(range.to);

	const statuses = (filters.status as string[] | undefined) ?? [];
	const directions = (filters.direction as string[] | undefined) ?? [];
	const hasDateRange = range.from !== undefined || range.to !== undefined;
	const needsCheck = hasDateRange || statuses.length > 0 || directions.length > 0;

	const keep = (message: IDataObject): boolean => {
		if (statuses.length > 0 && !statuses.includes(String(message.status))) return false;
		if (directions.length > 0 && !directions.includes(String(message.direction))) return false;
		if (hasDateRange) {
			const sent = parseTwilioDate(message.date_sent);
			if (!sent) return false;
			if (range.from && sent < range.from) return false;
			if (range.to && sent > range.to) return false;
		}
		return true;
	};

	const messages = await twilioApiRequestAllItems.call(
		this,
		'messages',
		'/Messages.json',
		qs,
		limit,
		needsCheck ? keep : undefined,
	);
	return simplify ? messages.map((message) => simplifyMessage(message, timeZone)) : messages;
}

async function deleteSms(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const sid = getMessageSid(this, i);
	await twilioApiRequest.call(this, 'DELETE', `/Messages/${sid}.json`);
	return { sid, deleted: true };
}

const SMS_OPERATIONS: Record<
	string,
	(this: IExecuteFunctions, itemIndex: number) => Promise<IDataObject | IDataObject[]>
> = {
	send: sendSms,
	get: getSms,
	getAll: getManySms,
	delete: deleteSms,
};

export class TwilioRegional implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Twilio Regional',
		name: 'twilioRegional',
		icon: { light: 'file:twilioRegional.svg', dark: 'file:twilioRegional.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send and look up SMS through Twilio in the Region of your choice (US1, IE1)',
		defaults: {
			name: 'Twilio Regional',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'SMS',
						value: 'sms',
					},
				],
				default: 'sms',
			},
			...smsOperations,
			...smsFields,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			const run = resource === 'sms' ? SMS_OPERATIONS[operation] : undefined;

			if (!run) {
				throw new NodeOperationError(
					this.getNode(),
					`The operation "${operation}" is not supported for resource "${resource}"`,
					{ itemIndex: i },
				);
			}

			try {
				await assertMessagingRegion.call(this, i);
				const result = await run.call(this, i);
				const results = Array.isArray(result) ? result : [result];
				returnData.push(...results.map((json) => ({ json, pairedItem: { item: i } })));
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				if (error instanceof NodeOperationError) {
					throw new NodeOperationError(this.getNode(), error, { itemIndex: i });
				}
				const apiError = new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
				// Added afterwards: NodeApiError replaces a description given up front with
				// Twilio's own message, and hands back an error the request helper already wrapped.
				const hint = getTwilioErrorHint(error);
				if (hint) {
					apiError.description = apiError.description ? `${apiError.description}. ${hint}` : hint;
				}
				throw apiError;
			}
		}

		return [returnData];
	}
}
