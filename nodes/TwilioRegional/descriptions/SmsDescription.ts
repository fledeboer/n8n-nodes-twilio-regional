import type { INodeProperties } from 'n8n-workflow';

import { purgeFields, senderFields } from './SharedDescription';

const showFor = (operation: string[]) => ({
	show: {
		resource: ['sms'],
		operation,
	},
});

export const smsOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['sms'],
			},
		},
		options: [
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete an SMS from the message log',
				action: 'Delete an SMS',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get an SMS',
				action: 'Get an SMS',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many SMS from the message log',
				action: 'Get many SMS',
			},
			{
				name: 'Purge',
				value: 'purge',
				description: 'Delete or redact all SMS older than a given number of days',
				action: 'Purge old SMS',
			},
			{
				name: 'Redact',
				value: 'redact',
				description: 'Remove the text of an SMS and keep the rest of the record',
				action: 'Redact an SMS',
			},
			{
				name: 'Send',
				value: 'send',
				description: 'Send an SMS',
				action: 'Send an SMS',
			},
		],
		default: 'send',
	},
];

const sendFields: INodeProperties[] = [
	...senderFields({
		resource: 'sms',
		operation: 'send',
		searchListMethod: 'getSmsNumbers',
		placeholder: '+4915112345678',
		description:
			'The sender: a Twilio phone number in E.164 format, an alphanumeric sender ID, or a Messaging Service SID (starts with MG)',
		manualLabel: 'Number, Sender ID or Service SID',
	}),
	{
		displayName: 'To',
		name: 'to',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+4915112345678',
		displayOptions: showFor(['send']),
		description: 'The recipient phone number in E.164 format',
	},
	{
		displayName: 'Message',
		name: 'message',
		type: 'string',
		typeOptions: {
			rows: 3,
		},
		required: true,
		default: '',
		displayOptions: showFor(['send']),
		description: 'The text of the message, up to 1,600 characters',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: showFor(['send']),
		options: [
			{
				displayName: 'Status Callback URL',
				name: 'statusCallback',
				type: 'string',
				default: '',
				placeholder: 'https://example.com/twilio/status',
				description: 'URL that Twilio calls whenever the delivery status of the message changes',
			},
			{
				displayName: 'Validity Period (Seconds)',
				name: 'validityPeriod',
				type: 'number',
				typeOptions: {
					minValue: 1,
					maxValue: 36000,
				},
				default: 36000,
				description:
					'How long Twilio keeps trying to deliver the message. Messages still queued after this time fail. Twilio recommends more than 5 seconds.',
			},
		],
	},
];

const messageSidField = (operation: string[]): INodeProperties => ({
	displayName: 'Message SID',
	name: 'messageSid',
	type: 'string',
	required: true,
	default: '',
	placeholder: 'SM00000000000000000000000000000000',
	displayOptions: showFor(operation),
	description: 'The SID of the message, starting with SM or MM',
});

const deleteFields: INodeProperties[] = [
	{
		displayName:
			'Deleting removes the message from the Twilio message log for good. It cannot be undone.',
		name: 'deleteNotice',
		type: 'notice',
		default: '',
		displayOptions: showFor(['delete']),
	},
	messageSidField(['delete']),
];

const redactFields: INodeProperties[] = [
	{
		displayName:
			'Redacting removes the text of the message at Twilio for good. Numbers, dates and price stay in the message log.',
		name: 'redactNotice',
		type: 'notice',
		default: '',
		displayOptions: showFor(['redact']),
	},
	messageSidField(['redact']),
];

const smsPurgeFields = purgeFields({
	resource: 'sms',
	noun: 'SMS',
	dateLabel: 'sent',
	extra: [
		{
			displayName: 'Action',
			name: 'purgeAction',
			type: 'options',
			noDataExpression: true,
			options: [
				{
					name: 'Delete',
					value: 'delete',
					description: 'Remove the messages from the message log entirely',
				},
				{
					name: 'Redact',
					value: 'redact',
					description: 'Remove only the text, keep numbers, dates and price',
				},
			],
			default: 'redact',
			displayOptions: showFor(['purge']),
			description: 'What happens to each old message. Messages still on their way are skipped.',
		},
	],
	filters: [
		{
			displayName: 'Direction',
			name: 'direction',
			type: 'multiOptions',
			options: [
				{ name: 'Inbound', value: 'inbound' },
				{ name: 'Outbound (API)', value: 'outbound-api' },
				{ name: 'Outbound (Call)', value: 'outbound-call' },
				{ name: 'Outbound (Reply)', value: 'outbound-reply' },
			],
			default: [],
			description: 'Only messages in these directions',
		},
		{
			displayName: 'From',
			name: 'from',
			type: 'string',
			default: '',
			placeholder: '+4915112345678',
			description: 'Only messages sent from this number, sender ID or short code',
		},
		{
			displayName: 'To',
			name: 'to',
			type: 'string',
			default: '',
			placeholder: '+4915112345678',
			description: 'Only messages sent to this number',
		},
	],
});

const simplifyField: INodeProperties = {
	displayName: 'Simplify',
	name: 'simplify',
	type: 'boolean',
	default: true,
	displayOptions: showFor(['get', 'getAll']),
	description:
		"Whether to return a simplified version of the response instead of the raw data. The simplified dates are ISO 8601 in the workflow's time zone, e.g. 2026-12-12T14:56:15+01:00.",
};

const getAllFields: INodeProperties[] = [
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: showFor(['getAll']),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: {
			minValue: 1,
		},
		default: 50,
		displayOptions: {
			show: {
				resource: ['sms'],
				operation: ['getAll'],
				returnAll: [false],
			},
		},
		description: 'Max number of results to return',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add filter',
		default: {},
		displayOptions: showFor(['getAll']),
		options: [
			{
				displayName: 'Direction',
				name: 'direction',
				type: 'multiOptions',
				options: [
					{ name: 'Inbound', value: 'inbound' },
					{ name: 'Outbound (API)', value: 'outbound-api' },
					{ name: 'Outbound (Call)', value: 'outbound-call' },
					{ name: 'Outbound (Reply)', value: 'outbound-reply' },
				],
				default: [],
				description:
					'Only messages in these directions. Twilio cannot filter by direction, so the node reads the log and filters it itself.',
			},
			{
				displayName: 'From',
				name: 'from',
				type: 'string',
				default: '',
				placeholder: '+4915112345678',
				description: 'Only messages sent from this number, sender ID or short code',
			},
			{
				displayName: 'Sent After',
				name: 'sentAfter',
				type: 'dateTime',
				default: '',
				description:
					"Only messages sent at or after this time. The time is read in the workflow's time zone (workflow settings); Twilio reports times in UTC.",
			},
			{
				displayName: 'Sent Before',
				name: 'sentBefore',
				type: 'dateTime',
				default: '',
				description:
					"Only messages sent at or before this time. The time is read in the workflow's time zone (workflow settings); Twilio reports times in UTC.",
			},
			{
				displayName: 'Sent On',
				name: 'sentOn',
				type: 'dateTime',
				default: '',
				description:
					"Only messages sent on this day, from 00:00 to 23:59:59 in the workflow's time zone. The time of day is ignored.",
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'multiOptions',
				options: [
					{ name: 'Accepted', value: 'accepted' },
					{ name: 'Canceled', value: 'canceled' },
					{ name: 'Delivered', value: 'delivered' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'Partially Delivered', value: 'partially_delivered' },
					{ name: 'Queued', value: 'queued' },
					{ name: 'Read', value: 'read' },
					{ name: 'Received', value: 'received' },
					{ name: 'Receiving', value: 'receiving' },
					{ name: 'Scheduled', value: 'scheduled' },
					{ name: 'Sending', value: 'sending' },
					{ name: 'Sent', value: 'sent' },
					{ name: 'Undelivered', value: 'undelivered' },
				],
				default: [],
				description:
					'Only messages with one of these statuses. Twilio cannot filter by status, so the node reads the log and filters it itself.',
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'string',
				default: '',
				placeholder: '+4915112345678',
				description: 'Only messages sent to this number',
			},
		],
	},
];

export const smsFields: INodeProperties[] = [
	...sendFields,
	messageSidField(['get']),
	...deleteFields,
	...redactFields,
	...smsPurgeFields,
	...getAllFields,
	simplifyField,
];
