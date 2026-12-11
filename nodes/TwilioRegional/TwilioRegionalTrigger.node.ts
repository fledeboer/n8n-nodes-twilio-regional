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
	CREDENTIAL_NAME,
	getSigningToken,
	isValidTwilioSignature,
	twilioApiRequest,
} from './GenericFunctions';
import type { TwilioRegionalCredentials } from './GenericFunctions';

const EMPTY_TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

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

export class TwilioRegionalTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Twilio Regional Trigger',
		name: 'twilioRegionalTrigger',
		icon: { light: 'file:twilioRegional.svg', dark: 'file:twilioRegional.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: 'On new SMS',
		description:
			'Starts the workflow when an SMS arrives at a Twilio phone number, in the Region of your choice (US1, IE1, AU1)',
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
				displayName:
					'While this workflow is active, the node sets the messaging webhook of the selected phone number to this workflow and restores the previous webhook when the workflow is deactivated. The phone number must be routed to the same Region as the credential.',
				name: 'notice',
				type: 'notice',
				default: '',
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
				description:
					'The Twilio phone number to receive SMS on. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Validate Twilio Signature',
				name: 'validateSignature',
				type: 'boolean',
				default: true,
				description:
					'Whether to reject requests that do not carry a valid X-Twilio-Signature header. Requires the Auth Token of the Region in the credential.',
			},
		],
	};

	methods = {
		loadOptions: {
			async getPhoneNumbers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = await twilioApiRequest.call(
					this,
					'GET',
					'/IncomingPhoneNumbers.json',
					{},
					{ PageSize: 1000 },
				);
				const numbers = (response.incoming_phone_numbers as IDataObject[] | undefined) ?? [];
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
				const phoneNumberSid =
					(staticData.phoneNumberSid as string | undefined) ??
					(this.getNodeParameter('phoneNumber') as string);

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

		// Twilio expects TwiML. An empty response means "no reply message".
		response.status(200).type('text/xml').send(EMPTY_TWIML);

		return {
			noWebhookResponse: true,
			workflowData: [this.helpers.returnJsonArray(body)],
		};
	}
}
