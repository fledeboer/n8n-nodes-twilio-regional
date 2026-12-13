import type { INodeProperties } from 'n8n-workflow';

import { purgeFields, senderFields } from './SharedDescription';

const showFor = (operation: string[], extra: Record<string, unknown[]> = {}) => ({
	show: {
		resource: ['call'],
		operation,
		...extra,
	},
});

export const SAY_LANGUAGES = [
	{ name: 'Danish', value: 'da-DK' },
	{ name: 'Dutch', value: 'nl-NL' },
	{ name: 'English (Australia)', value: 'en-AU' },
	{ name: 'English (UK)', value: 'en-GB' },
	{ name: 'English (US)', value: 'en-US' },
	{ name: 'French', value: 'fr-FR' },
	{ name: 'German', value: 'de-DE' },
	{ name: 'Italian', value: 'it-IT' },
	{ name: 'Polish', value: 'pl-PL' },
	{ name: 'Portuguese (Portugal)', value: 'pt-PT' },
	{ name: 'Spanish (Spain)', value: 'es-ES' },
	{ name: 'Swedish', value: 'sv-SE' },
];

export const callOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['call'],
			},
		},
		options: [
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete an ended call from the call log',
				action: 'Delete a call',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a call',
				action: 'Get a call',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'Get many calls from the call log',
				action: 'Get many calls',
			},
			{
				name: 'Hang Up',
				value: 'hangUp',
				description: 'End a call that is queued, ringing or in progress',
				action: 'Hang up a call',
			},
			{
				name: 'Make',
				value: 'make',
				description: 'Start an outgoing call',
				action: 'Make a call',
			},
			{
				name: 'Purge',
				value: 'purge',
				description: 'Delete all ended calls older than a given number of days',
				action: 'Purge old calls',
			},
		],
		default: 'make',
	},
];

const makeFields: INodeProperties[] = [
	...senderFields({
		resource: 'call',
		operation: 'make',
		searchListMethod: 'getVoiceNumbers',
		placeholder: '+353861234567',
		description:
			'A voice-capable Twilio phone number of this Region in E.164 format. Verified caller IDs are not supported in IE1 and AU1.',
		manualLabel: 'Number',
	}),
	{
		displayName: 'To',
		name: 'to',
		type: 'string',
		required: true,
		default: '',
		placeholder: '+4915112345678',
		displayOptions: showFor(['make']),
		description: 'The number to call, in E.164 format',
	},
	{
		displayName: 'Content',
		name: 'content',
		type: 'options',
		noDataExpression: true,
		required: true,
		options: [
			{
				name: 'Read Text Aloud',
				value: 'say',
				description: 'Read a text to the person who answers, then hang up',
			},
			{
				name: 'TwiML',
				value: 'twiml',
				description: 'Run your own TwiML instructions',
			},
			{
				name: 'URL',
				value: 'url',
				description: 'Fetch the TwiML instructions from a URL when the call is answered',
			},
		],
		default: 'say',
		displayOptions: showFor(['make']),
	},
	{
		displayName: 'Text',
		name: 'sayText',
		type: 'string',
		typeOptions: {
			rows: 3,
		},
		required: true,
		default: '',
		displayOptions: showFor(['make'], { content: ['say'] }),
		description: 'The text read to the person who answers',
	},
	{
		displayName: 'Language',
		name: 'sayLanguage',
		type: 'options',
		options: SAY_LANGUAGES,
		required: true,
		default: 'de-DE',
		displayOptions: showFor(['make'], { content: ['say'] }),
		description: 'The language the text is read in',
	},
	{
		displayName: 'Voice',
		name: 'sayVoice',
		type: 'string',
		default: '',
		placeholder: 'Polly.Vicki-Neural',
		displayOptions: showFor(['make'], { content: ['say'] }),
		description:
			"Optional. A Twilio text-to-speech voice for the language, e.g. Polly.Vicki-Neural. Leave empty for Twilio's default voice.",
	},
	{
		displayName: 'TwiML',
		name: 'twiml',
		type: 'string',
		typeOptions: {
			rows: 5,
		},
		required: true,
		default: '',
		placeholder: '<Response><Say language="de-DE">Hallo</Say></Response>',
		displayOptions: showFor(['make'], { content: ['twiml'] }),
		description: 'The TwiML instructions for the call, up to 4,000 characters',
	},
	{
		displayName: 'URL',
		name: 'url',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://example.com/twiml',
		displayOptions: showFor(['make'], { content: ['url'] }),
		description: 'Twilio requests this URL when the call is answered and runs the TwiML it returns',
	},
	{
		displayName: 'Method',
		name: 'method',
		type: 'options',
		options: [
			{ name: 'GET', value: 'GET' },
			{ name: 'POST', value: 'POST' },
		],
		required: true,
		default: 'POST',
		displayOptions: showFor(['make'], { content: ['url'] }),
		description: 'The HTTP method Twilio uses to request the URL',
	},
	{
		displayName: 'Options',
		name: 'callOptions',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: showFor(['make']),
		options: [
			{
				displayName: 'Machine Detection',
				name: 'machineDetection',
				type: 'options',
				options: [
					{ name: 'Off', value: 'none' },
					{
						name: 'Detect Answering Machine',
						value: 'Enable',
						description: 'Twilio reports in "answered_by" whether a person or a machine answered',
					},
					{
						name: 'Wait for End of Greeting',
						value: 'DetectMessageEnd',
						description:
							'Like above, and the call instructions start after the greeting, e.g. to leave a voicemail',
					},
				],
				default: 'none',
				description: 'Whether Twilio detects answering machines. Twilio charges extra for it.',
			},
			{
				displayName: 'Record',
				name: 'record',
				type: 'boolean',
				default: false,
				description: 'Whether to record the call',
			},
			{
				displayName: 'Ring Timeout (Seconds)',
				name: 'timeout',
				type: 'number',
				typeOptions: {
					minValue: 5,
					maxValue: 600,
				},
				default: 60,
				description: 'How long the call rings before Twilio gives up with "no-answer"',
			},
			{
				displayName: 'Status Callback Events',
				name: 'statusCallbackEvent',
				type: 'multiOptions',
				options: [
					{ name: 'Answered', value: 'answered' },
					{ name: 'Completed', value: 'completed' },
					{ name: 'Initiated', value: 'initiated' },
					{ name: 'Ringing', value: 'ringing' },
				],
				default: [],
				description:
					'For which changes Twilio calls the Status Callback URL. Without this option, Twilio calls it when the call is completed.',
			},
			{
				displayName: 'Status Callback URL',
				name: 'statusCallback',
				type: 'string',
				default: '',
				placeholder: 'https://example.com/twilio/call-status',
				description: 'URL that Twilio calls when the status of the call changes',
			},
			{
				displayName: 'Time Limit (Seconds)',
				name: 'timeLimit',
				type: 'number',
				typeOptions: {
					minValue: 1,
				},
				default: 14400,
				description: 'The longest the call may last. Twilio ends it after this time.',
			},
		],
	},
];

const callSidField = (operation: string[]): INodeProperties => ({
	displayName: 'Call SID',
	name: 'callSid',
	type: 'string',
	required: true,
	default: '',
	placeholder: 'CA00000000000000000000000000000000',
	displayOptions: showFor(operation),
	description: 'The SID of the call, starting with CA',
});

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
		displayOptions: showFor(['getAll'], { returnAll: [false] }),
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
				placeholder: '+353861234567',
				description: 'Only calls from this number',
			},
			{
				displayName: 'Started After',
				name: 'startedAfter',
				type: 'dateTime',
				default: '',
				description:
					"Only calls that started at or after this time. The time is read in the workflow's time zone (workflow settings); Twilio reports times in UTC.",
			},
			{
				displayName: 'Started Before',
				name: 'startedBefore',
				type: 'dateTime',
				default: '',
				description:
					"Only calls that started at or before this time. The time is read in the workflow's time zone (workflow settings); Twilio reports times in UTC.",
			},
			{
				displayName: 'Started On',
				name: 'startedOn',
				type: 'dateTime',
				default: '',
				description:
					"Only calls that started on this day, from 00:00 to 23:59:59 in the workflow's time zone. The time of day is ignored.",
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'multiOptions',
				options: [
					{ name: 'Busy', value: 'busy' },
					{ name: 'Canceled', value: 'canceled' },
					{ name: 'Completed', value: 'completed' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'In Progress', value: 'in-progress' },
					{ name: 'No Answer', value: 'no-answer' },
					{ name: 'Queued', value: 'queued' },
					{ name: 'Ringing', value: 'ringing' },
				],
				default: [],
				description: 'Only calls with one of these statuses',
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'string',
				default: '',
				placeholder: '+4915112345678',
				description: 'Only calls to this number',
			},
		],
	},
	{
		displayName: 'Simplify',
		name: 'simplify',
		type: 'boolean',
		default: true,
		displayOptions: showFor(['get', 'getAll']),
		description:
			"Whether to return a simplified version of the response instead of the raw data. The simplified dates are ISO 8601 in the workflow's time zone.",
	},
];

const deleteFields: INodeProperties[] = [
	{
		displayName:
			'Deleting removes the call from the Twilio call log for good. It cannot be undone. Twilio only deletes calls that have ended.',
		name: 'deleteNotice',
		type: 'notice',
		default: '',
		displayOptions: showFor(['delete']),
	},
	callSidField(['delete']),
];

const callPurgeFields = purgeFields({
	resource: 'call',
	noun: 'call',
	dateLabel: 'started',
	filters: [
		{
			displayName: 'From',
			name: 'from',
			type: 'string',
			default: '',
			placeholder: '+353861234567',
			description: 'Only calls from this number',
		},
		{
			displayName: 'To',
			name: 'to',
			type: 'string',
			default: '',
			placeholder: '+4915112345678',
			description: 'Only calls to this number',
		},
	],
});

export const callFields: INodeProperties[] = [
	...makeFields,
	callSidField(['get', 'hangUp']),
	...deleteFields,
	...callPurgeFields,
	...getAllFields,
];
