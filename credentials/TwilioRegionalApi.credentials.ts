import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

/**
 * Twilio credentials are bound to the Twilio Region they were created in.
 * The Region chosen here decides which API host every request is sent to.
 */
export class TwilioRegionalApi implements ICredentialType {
	name = 'twilioRegionalApi';

	displayName = 'Twilio Regional API';

	icon: Icon = {
		light: 'file:../nodes/TwilioRegional/twilioRegional.svg',
		dark: 'file:../nodes/TwilioRegional/twilioRegional.dark.svg',
	};

	documentationUrl = 'https://github.com/fledeboer/n8n-nodes-twilio-regional#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Region',
			name: 'region',
			type: 'options',
			options: [
				{
					name: 'Australia (AU1)',
					value: 'au1',
					description:
						'Requests go to api.sydney.au1.twilio.com. Twilio offers calls but no SMS in AU1, so the SMS operations and SMS trigger events stop with an error.',
				},
				{
					name: 'Ireland (IE1)',
					value: 'ie1',
					description: 'Requests go to api.dublin.ie1.twilio.com',
				},
				{
					name: 'United States (US1)',
					value: 'us1',
					description: 'Requests go to api.twilio.com',
				},
			],
			default: 'us1',
			description:
				'The Twilio Region the credentials below were created in. Credentials of one Region are rejected by every other Region.',
		},
		{
			displayName: 'Auth Type',
			name: 'authType',
			type: 'options',
			options: [
				{
					name: 'API Key',
					value: 'apiKey',
				},
				{
					name: 'Auth Token',
					value: 'authToken',
				},
			],
			default: 'apiKey',
		},
		{
			displayName: 'Account SID',
			name: 'accountSid',
			type: 'string',
			required: true,
			default: '',
			placeholder: 'ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
		},
		{
			displayName: 'Auth Token',
			name: 'authToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			displayOptions: {
				show: {
					authType: ['authToken'],
				},
			},
			description: 'The Auth Token of the selected Region',
		},
		{
			displayName: 'API Key SID',
			name: 'apiKeySid',
			type: 'string',
			required: true,
			default: '',
			placeholder: 'SKxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx',
			displayOptions: {
				show: {
					authType: ['apiKey'],
				},
			},
		},
		{
			displayName: 'API Key Secret',
			name: 'apiKeySecret',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			displayOptions: {
				show: {
					authType: ['apiKey'],
				},
			},
		},
		{
			displayName: 'Auth Token for Webhook Validation',
			name: 'webhookAuthToken',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			displayOptions: {
				show: {
					authType: ['apiKey'],
				},
			},
			description:
				'Optional. The Auth Token of the selected Region. Twilio signs incoming webhooks with it, so the trigger node needs it to validate requests. It is never sent to Twilio.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			auth: {
				username:
					'={{$credentials.authType === "apiKey" ? $credentials.apiKeySid : $credentials.accountSid}}',
				password:
					'={{$credentials.authType === "apiKey" ? $credentials.apiKeySecret : $credentials.authToken}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL:
				'={{$credentials.region === "ie1" ? "https://api.dublin.ie1.twilio.com" : $credentials.region === "au1" ? "https://api.sydney.au1.twilio.com" : "https://api.twilio.com"}}',
			url: '=/2010-04-01/Accounts/{{$credentials.accountSid}}/IncomingPhoneNumbers.json',
			qs: {
				PageSize: 1,
			},
		},
	};
}
