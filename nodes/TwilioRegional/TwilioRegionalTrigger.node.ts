import type {
	IDataObject,
	IHookFunctions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	assertMessagingRegion,
	CREDENTIAL_NAME,
	getSigningToken,
	isValidTwilioSignature,
	phoneNumberLabel,
	twilioApiRequest,
	twilioApiRequestAllItems,
} from './GenericFunctions';
import type { TwilioRegionalCredentials } from './GenericFunctions';
import { SAY_LANGUAGES } from './descriptions/CallDescription';
import {
	checkCustomTwiml,
	checkSipTarget,
	dialTwiml,
	EMPTY_TWIML,
	rejectTwiml,
	replyTwiml,
	sayTwiml,
	sipTwiml,
} from './TwiML';
import type { SipOptions } from './TwiML';

export { replyTwiml };

export type TriggerEvent = 'incomingMessage' | 'messageStatus' | 'incomingCall' | 'callStatus';
export type ReplyMode = 'none' | 'text';
export type CallResponse = 'hangUp' | 'say' | 'dial' | 'reject' | 'sip' | 'twiml';

/** The phone number webhook a trigger event uses. */
const NUMBER_HOOKS = {
	sms: { urlField: 'sms_url', methodField: 'sms_method', urlParam: 'SmsUrl', methodParam: 'SmsMethod' },
	voice: {
		urlField: 'voice_url',
		methodField: 'voice_method',
		urlParam: 'VoiceUrl',
		methodParam: 'VoiceMethod',
	},
} as const;
type NumberHook = keyof typeof NUMBER_HOOKS;

/** Events of the voice product, which Twilio offers in every Region. */
const isVoiceEvent = (event: TriggerEvent): boolean =>
	event === 'incomingCall' || event === 'callStatus';

const hookFor = (event: TriggerEvent): NumberHook | undefined =>
	event === 'incomingMessage' ? 'sms' : event === 'incomingCall' ? 'voice' : undefined;

function getEvent(context: IHookFunctions | IWebhookFunctions): TriggerEvent {
	return context.getNodeParameter('event', 'incomingMessage') as TriggerEvent;
}

/**
 * Every URL Twilio may have signed for this request. A test run arrives on a
 * different path than the production webhook, so the path that was actually
 * called is tried as well, on the origin n8n is configured with.
 */
function candidateUrls(context: IWebhookFunctions): string[] {
	const urls = new Set<string>();

	const productionUrl = context.getNodeWebhookUrl('default');
	if (productionUrl) urls.add(productionUrl);

	const servedUrl =
		typeof context.getWebhookResourceUrl === 'function'
			? context.getWebhookResourceUrl('default')
			: undefined;
	if (servedUrl) urls.add(servedUrl);

	const requestPath = context.getRequestObject().originalUrl;
	if (productionUrl && requestPath) {
		try {
			urls.add(new URL(productionUrl).origin + requestPath);
		} catch {
			// The configured webhook URL is not parsable: keep the other candidates.
		}
	}

	return Array.from(urls);
}

function getSipOptions(context: IHookFunctions | IWebhookFunctions): SipOptions {
	const options = context.getNodeParameter('sipOptions', {}) as IDataObject;
	const headers = ((options.headers as IDataObject | undefined)?.header ?? []) as Array<{
		name: string;
		value: string;
	}>;
	return {
		username: options.username as string | undefined,
		password: options.password as string | undefined,
		headers,
	};
}

/** Checks the call response at activation, so a broken answer never reaches Twilio. */
function checkCallResponse(context: IHookFunctions): void {
	const callResponse = context.getNodeParameter('callResponse', 'say') as CallResponse;
	let problem: string | undefined;
	if (callResponse === 'sip') {
		problem = checkSipTarget(context.getNodeParameter('sipUri', '') as string, getSipOptions(context));
	} else if (callResponse === 'twiml') {
		problem = checkCustomTwiml(context.getNodeParameter('customTwiml', '') as string);
	}
	if (problem) throw new NodeOperationError(context.getNode(), problem);
}

/** The TwiML answer to an incoming call. */
function callResponseTwiml(context: IWebhookFunctions): string {
	const callResponse = context.getNodeParameter('callResponse', 'say') as CallResponse;
	if (callResponse === 'say') {
		const text = context.getNodeParameter('callSayText', '') as string;
		if (!text.trim()) return EMPTY_TWIML;
		return sayTwiml(
			text,
			context.getNodeParameter('callSayLanguage', 'de-DE') as string,
			String((context.getNodeParameter('callSayOptions', {}) as IDataObject).voice ?? ''),
		);
	}
	if (callResponse === 'dial') {
		const number = context.getNodeParameter('dialNumber', '') as string;
		return number.trim() ? dialTwiml(number) : EMPTY_TWIML;
	}
	if (callResponse === 'reject') return rejectTwiml();
	if (callResponse === 'sip') {
		const uri = context.getNodeParameter('sipUri', '') as string;
		const options = getSipOptions(context);
		return checkSipTarget(uri, options) ? EMPTY_TWIML : sipTwiml(uri, options);
	}
	if (callResponse === 'twiml') {
		const twiml = context.getNodeParameter('customTwiml', '') as string;
		return checkCustomTwiml(twiml) ? EMPTY_TWIML : twiml.trim();
	}
	// An empty response answers the call and hangs up.
	return EMPTY_TWIML;
}

const showForIncoming = { show: { event: ['incomingMessage'] } };
const showForStatus = { show: { event: ['messageStatus'] } };
const showForCall = { show: { event: ['incomingCall'] } };
const showForCallStatus = { show: { event: ['callStatus'] } };
const showForCallResponse = (response: CallResponse[]) => ({
	show: { event: ['incomingCall'], callResponse: response },
});

export class TwilioRegionalTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Twilio Regional Trigger',
		name: 'twilioRegionalTrigger',
		icon: { light: 'file:twilioRegional.svg', dark: 'file:twilioRegional.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle:
			'={{$parameter["event"] === "messageStatus" ? "On message status" : $parameter["event"] === "incomingCall" ? "On incoming call" : $parameter["event"] === "callStatus" ? "On call status" : "On new SMS"}}',
		description:
			'Starts the workflow when an SMS or a call arrives at a Twilio phone number, or the status of a message or call changes, in the Region of your choice',
		defaults: {
			name: 'Twilio Regional Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Trigger On',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Call Status',
						value: 'callStatus',
						description:
							'The status of a call changes (ringing, answered, completed, busy, no answer, …), also in AU1',
					},
					{
						name: 'Incoming SMS',
						value: 'incomingMessage',
						description: 'An SMS arrives at one of your Twilio phone numbers',
					},
					{
						name: 'Incoming Call',
						value: 'incomingCall',
						description: 'A call arrives at one of your Twilio phone numbers (also in AU1)',
					},
					{
						name: 'Message Status',
						value: 'messageStatus',
						description:
							'The delivery status of a message changes (queued, sent, delivered, failed, …)',
					},
				],
				default: 'incomingMessage',
			},
			{
				displayName:
					'While this workflow is active, the node sets the messaging webhook of the selected phone number to this workflow and restores the previous webhook when the workflow is deactivated. The phone number must be routed to the same Region as the credential.',
				name: 'notice',
				type: 'notice',
				default: '',
				displayOptions: showForIncoming,
			},
			{
				displayName:
					'Copy the Production URL of this trigger into "Status Callback URL" of the Twilio Regional node (Options), or into the status callback of a Messaging Service in the Twilio Console. Twilio then reports every status change of those messages here. Nothing is changed in your Twilio account.',
				name: 'statusNotice',
				type: 'notice',
				default: '',
				displayOptions: showForStatus,
			},
			{
				displayName:
					'Copy the Production URL of this trigger into "Status Callback URL" of the Twilio Regional node (Call → Make → Options), or into "Call status changes" of a phone number in the Twilio Console. Twilio then reports the status changes of those calls here. Nothing is changed in your Twilio account.',
				name: 'callStatusNotice',
				type: 'notice',
				default: '',
				displayOptions: showForCallStatus,
			},
			{
				displayName: 'Phone Number Name or ID',
				name: 'phoneNumber',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getPhoneNumbers',
				},
				required: true,
				default: '',
				displayOptions: { show: { event: ['incomingMessage', 'incomingCall'] } },
				description:
					'The Twilio phone number to receive SMS or calls on. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Reply',
				name: 'reply',
				type: 'options',
				noDataExpression: true,
				required: true,
				options: [
					{
						name: 'No Reply',
						value: 'none',
						description: 'Answer Twilio with empty TwiML, the sender gets nothing',
					},
					{
						name: 'Reply With Text',
						value: 'text',
						description: 'Send a fixed reply to the sender right away',
					},
				],
				default: 'none',
				displayOptions: showForIncoming,
			},
			{
				displayName: 'Reply Text',
				name: 'replyText',
				type: 'string',
				typeOptions: {
					rows: 2,
				},
				required: true,
				default: '',
				displayOptions: {
					show: {
						event: ['incomingMessage'],
						reply: ['text'],
					},
				},
				description:
					'The text sent back to the sender. Expressions cannot read the incoming SMS here, because the reply goes out before the workflow runs.',
			},
			{
				displayName:
					'For a reply that depends on the incoming SMS, add the Twilio Regional node (SMS → Send) to the workflow and set "To" to the From field of the incoming SMS (expression $json.From).',
				name: 'dynamicReplyNotice',
				type: 'notice',
				default: '',
				displayOptions: showForIncoming,
			},
			{
				displayName:
					'While this workflow is active, the node sets the voice webhook ("A call comes in") of the selected phone number to this workflow and restores the previous webhook when the workflow is deactivated.',
				name: 'callNotice',
				type: 'notice',
				default: '',
				displayOptions: showForCall,
			},
			{
				displayName: 'Response',
				name: 'callResponse',
				type: 'options',
				noDataExpression: true,
				required: true,
				options: [
					{
						name: 'Connect via SIP',
						value: 'sip',
						description: 'Connect the caller to a SIP endpoint, e.g. a voice agent such as ElevenLabs',
					},
					{
						name: 'Custom TwiML',
						value: 'twiml',
						description: 'Answer with your own TwiML instructions',
					},
					{
						name: 'Forward Call',
						value: 'dial',
						description: 'Connect the caller to another number',
					},
					{
						name: 'Hang Up',
						value: 'hangUp',
						description: 'Answer and end the call right away',
					},
					{
						name: 'Read Text Aloud',
						value: 'say',
						description: 'Read a text to the caller, then hang up',
					},
					{
						name: 'Reject',
						value: 'reject',
						description: 'Reject the call without answering it, so it is not charged',
					},
				],
				default: 'say',
				displayOptions: showForCall,
				description:
					'What the caller gets. Twilio needs the answer right away, so expressions here cannot read the incoming call.',
			},
			{
				displayName: 'Text',
				name: 'callSayText',
				type: 'string',
				typeOptions: {
					rows: 2,
				},
				required: true,
				default: '',
				displayOptions: showForCallResponse(['say']),
				description: 'The text read to the caller',
			},
			{
				displayName: 'Language',
				name: 'callSayLanguage',
				type: 'options',
				options: SAY_LANGUAGES,
				required: true,
				default: 'de-DE',
				displayOptions: showForCallResponse(['say']),
				description: 'The language the text is read in',
			},
			{
				displayName: 'Options',
				name: 'callSayOptions',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: showForCallResponse(['say']),
				options: [
					{
						displayName: 'Voice',
						name: 'voice',
						type: 'string',
						default: '',
						placeholder: 'Polly.Vicki-Neural',
						description:
							"A Twilio text-to-speech voice for the language. Without this option, Twilio's default voice is used.",
					},
				],
			},
			{
				displayName: 'Forward To',
				name: 'dialNumber',
				type: 'string',
				required: true,
				default: '',
				placeholder: '+4915112345678',
				displayOptions: showForCallResponse(['dial']),
				description: 'The number the call is connected to, in E.164 format',
			},
			{
				displayName: 'SIP URI',
				name: 'sipUri',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'sip:+4930123456@sip.rtc.elevenlabs.io:5061;transport=tls',
				displayOptions: showForCallResponse(['sip']),
				description:
					'The SIP address to connect the caller to. For an ElevenLabs agent, import the number in ElevenLabs as SIP trunk first and use it before the @.',
			},
			{
				displayName: 'SIP Options',
				name: 'sipOptions',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: showForCallResponse(['sip']),
				options: [
					{
						displayName: 'Password',
						name: 'password',
						type: 'string',
						typeOptions: {
							password: true,
						},
						default: '',
						description: 'Password for SIP digest authentication, if the endpoint requires it',
					},
					{
						displayName: 'SIP Headers',
						name: 'headers',
						type: 'fixedCollection',
						typeOptions: {
							multipleValues: true,
						},
						default: {},
						placeholder: 'Add header',
						description:
							'Custom headers sent with the call, e.g. for a voice agent. Names must start with X-. Twilio adds the Call SID by itself.',
						options: [
							{
								displayName: 'Header',
								name: 'header',
								values: [
									{
										displayName: 'Name',
										name: 'name',
										type: 'string',
										default: '',
										placeholder: 'X-Customer-ID',
									},
									{
										displayName: 'Value',
										name: 'value',
										type: 'string',
										default: '',
									},
								],
							},
						],
					},
					{
						displayName: 'Username',
						name: 'username',
						type: 'string',
						default: '',
						description: 'Username for SIP digest authentication, if the endpoint requires it',
					},
				],
			},
			{
				displayName: 'TwiML',
				name: 'customTwiml',
				type: 'string',
				typeOptions: {
					rows: 6,
				},
				required: true,
				default: '',
				placeholder: '<Response><Say language="de-DE">Hallo</Say></Response>',
				displayOptions: showForCallResponse(['twiml']),
				description:
					'The TwiML answer to the call, as one &lt;Response&gt; element. Expressions cannot read the incoming call here.',
			},
			{
				displayName: 'Options',
				name: 'statusOptions',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: showForStatus,
				options: [
					{
						displayName: 'Statuses',
						name: 'statuses',
						type: 'multiOptions',
						options: [
							{ name: 'Accepted', value: 'accepted' },
							{ name: 'Canceled', value: 'canceled' },
							{ name: 'Delivered', value: 'delivered' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Partially Delivered', value: 'partially_delivered' },
							{ name: 'Queued', value: 'queued' },
							{ name: 'Read', value: 'read' },
							{ name: 'Scheduled', value: 'scheduled' },
							{ name: 'Sending', value: 'sending' },
							{ name: 'Sent', value: 'sent' },
							{ name: 'Undelivered', value: 'undelivered' },
						],
						default: [],
						description:
							'Only start the workflow for these statuses. Without this option, every status change starts it.',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'callStatusOptions',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: showForCallStatus,
				options: [
					{
						displayName: 'Statuses',
						name: 'statuses',
						type: 'multiOptions',
						options: [
							{ name: 'Busy', value: 'busy' },
							{ name: 'Canceled', value: 'canceled' },
							{ name: 'Completed', value: 'completed' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'In Progress (Answered)', value: 'in-progress' },
							{ name: 'Initiated', value: 'initiated' },
							{ name: 'No Answer', value: 'no-answer' },
							{ name: 'Queued', value: 'queued' },
							{ name: 'Ringing', value: 'ringing' },
						],
						default: [],
						description:
							'Only start the workflow for these statuses. Without this option, every status change starts it. Which changes Twilio reports is set with "Status Callback Events" in Call → Make.',
					},
				],
			},
			{
				displayName: 'Validate Twilio Signature',
				name: 'validateSignature',
				type: 'boolean',
				required: true,
				default: true,
				description:
					'Whether to reject requests that do not carry a valid X-Twilio-Signature header. Requires the Auth Token of the Region in the credential.',
			},
		],
	};

	methods = {
		loadOptions: {
			async getPhoneNumbers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const numbers = await twilioApiRequestAllItems.call(
					this,
					'incoming_phone_numbers',
					'/IncomingPhoneNumbers.json',
				);
				return numbers
					.map((number) => ({ name: phoneNumberLabel(number), value: String(number.sid) }))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				// Status callbacks are set per message or Messaging Service by the user:
				// there is nothing to register.
				const hook = hookFor(getEvent(this));
				if (!hook) return true;
				const { urlField, methodField } = NUMBER_HOOKS[hook];

				const webhookUrl = this.getNodeWebhookUrl('default');
				const phoneNumberSid = this.getNodeParameter('phoneNumber') as string;

				const number = await twilioApiRequest.call(
					this,
					'GET',
					`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
				);

				return (
					number[urlField] === webhookUrl &&
					String(number[methodField] ?? '').toUpperCase() === 'POST'
				);
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const event = getEvent(this);
				// Voice is offered in every Region, SMS is not.
				if (!isVoiceEvent(event)) await assertMessagingRegion.call(this);
				if (event === 'incomingCall') checkCallResponse(this);
				const hook = hookFor(event);
				if (!hook) return true;
				const { urlField, methodField, urlParam, methodParam } = NUMBER_HOOKS[hook];

				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				const phoneNumberSid = this.getNodeParameter('phoneNumber') as string;
				const validateSignature = this.getNodeParameter('validateSignature', true) as boolean;

				if (validateSignature) {
					const credentials = await this.getCredentials<TwilioRegionalCredentials>(CREDENTIAL_NAME);
					if (!getSigningToken(credentials)) {
						throw new NodeOperationError(
							this.getNode(),
							'Signature validation needs an Auth Token',
							{
								description:
									'Add the Auth Token of your Twilio Region to the credential ("Auth Token for Webhook Validation"), or turn off "Validate Twilio Signature" in this node.',
							},
						);
					}
				}

				const number = await twilioApiRequest.call(
					this,
					'GET',
					`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
				);

				const staticData = this.getWorkflowStaticData('node');
				if (number[urlField] !== webhookUrl) {
					staticData.previousUrl = (number[urlField] as string | null) ?? '';
					staticData.previousMethod = (number[methodField] as string | null) ?? 'POST';
				}

				await twilioApiRequest.call(this, 'POST', `/IncomingPhoneNumbers/${phoneNumberSid}.json`, {
					[urlParam]: webhookUrl,
					[methodParam]: 'POST',
				});

				staticData.phoneNumberSid = phoneNumberSid;
				staticData.hook = hook;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default');
				const staticData = this.getWorkflowStaticData('node');
				// Restore what was set up at activation, even if the event was switched since.
				// Activations before 0.5.0 only stored previousSms* and always used the SMS hook.
				const hook =
					(staticData.hook as NumberHook | undefined) ??
					(staticData.phoneNumberSid ? 'sms' : hookFor(getEvent(this)));
				const phoneNumberSid =
					(staticData.phoneNumberSid as string | undefined) ??
					(hook ? (this.getNodeParameter('phoneNumber') as string) : undefined);
				if (!hook || !phoneNumberSid) return true;
				const { urlField, urlParam, methodParam } = NUMBER_HOOKS[hook];
				const previousUrl = (staticData.previousUrl ?? staticData.previousSmsUrl ?? '') as string;
				const previousMethod = (staticData.previousMethod ??
					staticData.previousSmsMethod ??
					'POST') as string;

				try {
					const number = await twilioApiRequest.call(
						this,
						'GET',
						`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
					);

					// Only touch the number if it still points at this workflow.
					if (number[urlField] === webhookUrl) {
						await twilioApiRequest.call(
							this,
							'POST',
							`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
							{
								[urlParam]: previousUrl,
								[methodParam]: previousMethod,
							},
						);
					}
				} catch (error) {
					this.logger.warn('Could not restore the webhook of the Twilio phone number', {
						phoneNumberSid,
						error: (error as Error).message,
					});
					return false;
				}

				for (const key of [
					'phoneNumberSid',
					'hook',
					'previousUrl',
					'previousMethod',
					'previousSmsUrl',
					'previousSmsMethod',
				]) {
					delete staticData[key];
				}
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const body = this.getBodyData();
		const response = this.getResponseObject();
		const validateSignature = this.getNodeParameter('validateSignature', true) as boolean;

		if (validateSignature) {
			const credentials = await this.getCredentials<TwilioRegionalCredentials>(CREDENTIAL_NAME);
			const authToken = getSigningToken(credentials);
			const header = this.getHeaderData()['x-twilio-signature'];
			const signature = Array.isArray(header) ? header[0] : header;

			const isValid = candidateUrls(this).some((url) =>
				isValidTwilioSignature(authToken, signature, url, body),
			);

			if (!isValid) {
				response.status(401).send('Unauthorized');
				return { noWebhookResponse: true };
			}
		}

		const event = getEvent(this);
		if (event === 'messageStatus' || event === 'callStatus') {
			// Twilio only needs a 2xx answer to a status callback.
			response.status(200).type('text/xml').send(EMPTY_TWIML);

			const isCall = event === 'callStatus';
			const statusOptions = this.getNodeParameter(
				isCall ? 'callStatusOptions' : 'statusOptions',
				{},
			) as IDataObject;
			const statuses = (statusOptions.statuses as string[] | undefined) ?? [];
			const status = String((body as IDataObject)[isCall ? 'CallStatus' : 'MessageStatus'] ?? '');
			if (statuses.length > 0 && !statuses.includes(status)) {
				return { noWebhookResponse: true };
			}
			return {
				noWebhookResponse: true,
				workflowData: [this.helpers.returnJsonArray(body)],
			};
		}

		// 0.4.0 offered 'responseNode', which n8n's Respond to Webhook node rejects
		// for community triggers. Any value other than 'text' sends no reply.
		if (event === 'incomingCall') {
			response.status(200).type('text/xml').send(callResponseTwiml(this));
			return {
				noWebhookResponse: true,
				workflowData: [this.helpers.returnJsonArray(body)],
			};
		}

		const reply = this.getNodeParameter('reply', 'none') as ReplyMode | string;

		// Twilio expects TwiML. An empty response means "no reply message".
		const replyText = reply === 'text' ? (this.getNodeParameter('replyText', '') as string) : '';
		response
			.status(200)
			.type('text/xml')
			.send(replyText.trim() ? replyTwiml(replyText) : EMPTY_TWIML);

		return {
			noWebhookResponse: true,
			workflowData: [this.helpers.returnJsonArray(body)],
		};
	}
}
