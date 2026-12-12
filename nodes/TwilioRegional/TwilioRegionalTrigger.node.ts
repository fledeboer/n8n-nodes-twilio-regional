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
	twilioApiRequest,
	twilioApiRequestAllItems,
} from './GenericFunctions';
import type { TwilioRegionalCredentials } from './GenericFunctions';

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

export type TriggerEvent = 'incomingMessage' | 'messageStatus';
export type ReplyMode = 'none' | 'text' | 'responseNode';

function escapeXml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

/** TwiML that answers an incoming SMS with `text`. */
export function replyTwiml(text: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(text)}</Message></Response>`;
}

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

const showForIncoming = { show: { event: ['incomingMessage'] } };
const showForStatus = { show: { event: ['messageStatus'] } };

export class TwilioRegionalTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Twilio Regional Trigger',
		name: 'twilioRegionalTrigger',
		icon: { light: 'file:twilioRegional.svg', dark: 'file:twilioRegional.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle:
			'={{$parameter["event"] === "messageStatus" ? "On message status" : "On new SMS"}}',
		description:
			'Starts the workflow when an SMS arrives at a Twilio phone number or the delivery status of a message changes, in the Region of your choice (US1, IE1)',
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
				responseMode:
					'={{$parameter["event"] !== "messageStatus" && $parameter["reply"] === "responseNode" ? "responseNode" : "onReceived"}}',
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
						name: 'Incoming SMS',
						value: 'incomingMessage',
						description: 'An SMS arrives at one of your Twilio phone numbers',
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
				displayName: 'Phone Number Name or ID',
				name: 'phoneNumber',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getPhoneNumbers',
				},
				required: true,
				default: '',
				displayOptions: showForIncoming,
				description:
					'The Twilio phone number to receive SMS on. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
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
					{
						name: "Using 'Respond to Webhook' Node",
						value: 'responseNode',
						description:
							'Build the reply in the workflow. The node must answer with TwiML within 15 seconds.',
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
					"The text sent back to the sender. Expressions cannot read the incoming SMS here; for a reply that depends on it, use the 'Respond to Webhook' option.",
			},
			{
				displayName:
					'Answer with TwiML, e.g. Respond With: Text, Response Body: &lt;Response&gt;&lt;Message&gt;Thanks!&lt;/Message&gt;&lt;/Response&gt; and the header Content-Type: text/xml. Twilio waits at most 15 seconds.',
				name: 'responseNodeNotice',
				type: 'notice',
				default: '',
				displayOptions: {
					show: {
						event: ['incomingMessage'],
						reply: ['responseNode'],
					},
				},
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
					.map((number) => {
						const phoneNumber = String(number.phone_number ?? '');
						const friendlyName = String(number.friendly_name ?? '');
						return {
							name:
								friendlyName && friendlyName !== phoneNumber
									? `${phoneNumber} (${friendlyName})`
									: phoneNumber,
							value: String(number.sid),
						};
					})
					.sort((a, b) => a.name.localeCompare(b.name));
			},
		},
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				// Status callbacks are set per message or Messaging Service by the user:
				// there is nothing to register.
				if (getEvent(this) === 'messageStatus') return true;

				const webhookUrl = this.getNodeWebhookUrl('default');
				const phoneNumberSid = this.getNodeParameter('phoneNumber') as string;

				const number = await twilioApiRequest.call(
					this,
					'GET',
					`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
				);

				return (
					number.sms_url === webhookUrl && String(number.sms_method ?? '').toUpperCase() === 'POST'
				);
			},

			async create(this: IHookFunctions): Promise<boolean> {
				await assertMessagingRegion.call(this);
				if (getEvent(this) === 'messageStatus') return true;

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
				if (number.sms_url !== webhookUrl) {
					staticData.previousSmsUrl = (number.sms_url as string | null) ?? '';
					staticData.previousSmsMethod = (number.sms_method as string | null) ?? 'POST';
				}

				await twilioApiRequest.call(this, 'POST', `/IncomingPhoneNumbers/${phoneNumberSid}.json`, {
					SmsUrl: webhookUrl,
					SmsMethod: 'POST',
				});

				staticData.phoneNumberSid = phoneNumberSid;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default');
				const staticData = this.getWorkflowStaticData('node');
				// A number set up earlier is restored even if the event was switched since.
				const phoneNumberSid =
					(staticData.phoneNumberSid as string | undefined) ??
					(getEvent(this) === 'incomingMessage'
						? (this.getNodeParameter('phoneNumber') as string)
						: undefined);
				if (!phoneNumberSid) return true;

				try {
					const number = await twilioApiRequest.call(
						this,
						'GET',
						`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
					);

					// Only touch the number if it still points at this workflow.
					if (number.sms_url === webhookUrl) {
						await twilioApiRequest.call(
							this,
							'POST',
							`/IncomingPhoneNumbers/${phoneNumberSid}.json`,
							{
								SmsUrl: (staticData.previousSmsUrl as string | undefined) ?? '',
								SmsMethod: (staticData.previousSmsMethod as string | undefined) ?? 'POST',
							},
						);
					}
				} catch (error) {
					this.logger.warn('Could not restore the messaging webhook of the Twilio phone number', {
						phoneNumberSid,
						error: (error as Error).message,
					});
					return false;
				}

				delete staticData.phoneNumberSid;
				delete staticData.previousSmsUrl;
				delete staticData.previousSmsMethod;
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

		if (getEvent(this) === 'messageStatus') {
			// Twilio only needs a 2xx answer to a status callback.
			response.status(200).type('text/xml').send(EMPTY_TWIML);

			const statusOptions = this.getNodeParameter('statusOptions', {}) as IDataObject;
			const statuses = (statusOptions.statuses as string[] | undefined) ?? [];
			const status = String((body as IDataObject).MessageStatus ?? '');
			if (statuses.length > 0 && !statuses.includes(status)) {
				return { noWebhookResponse: true };
			}
			return {
				noWebhookResponse: true,
				workflowData: [this.helpers.returnJsonArray(body)],
			};
		}

		const reply = this.getNodeParameter('reply', 'none') as ReplyMode;

		// The 'Respond to Webhook' node answers Twilio once the workflow has run.
		if (reply === 'responseNode') {
			return { workflowData: [this.helpers.returnJsonArray(body)] };
		}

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
