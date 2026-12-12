import type { INodeProperties } from 'n8n-workflow';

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
	{
		displayName: 'From',
		name: 'from',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+4915112345678',
		displayOptions: showFor(['send']),
		description:
			'The sender: a Twilio phone number in E.164 format, an alphanumeric sender ID, or a Messaging Service SID (starts with MG)',
	},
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

const simplifyField: INodeProperties = {
	displayName: 'Simplify',
	name: 'simplify',
	type: 'boolean',
	default: true,
	displayOptions: showFor(['get', 'getAll']),
	description: 'Whether to return a simplified version of the response instead of the raw data',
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
				description: 'Only messages sent on or after this date',
			},
			{
				displayName: 'Sent Before',
				name: 'sentBefore',
				type: 'dateTime',
				default: '',
				description: 'Only messages sent on or before this date',
			},
			{
				displayName: 'Sent On',
				name: 'sentOn',
				type: 'dateTime',
				default: '',
				description: 'Only messages sent on this day',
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
	...getAllFields,
	simplifyField,
];
