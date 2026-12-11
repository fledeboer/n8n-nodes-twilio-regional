import type {
	IDataObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { CREDENTIAL_NAME, twilioApiRequest } from './GenericFunctions';

export class TwilioRegional implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Twilio Regional',
		name: 'twilioRegional',
		icon: { light: 'file:twilioRegional.svg', dark: 'file:twilioRegional.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send SMS through Twilio in the Region of your choice (US1, IE1, AU1)',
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
						name: 'Send',
						value: 'send',
						description: 'Send an SMS',
						action: 'Send an SMS',
					},
				],
				default: 'send',
			},
			{
				displayName: 'From',
				name: 'from',
				type: 'string',
				required: true,
				default: '',
				placeholder: '+4915112345678',
				displayOptions: {
					show: {
						resource: ['sms'],
						operation: ['send'],
					},
				},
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
				displayOptions: {
					show: {
						resource: ['sms'],
						operation: ['send'],
					},
				},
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
				displayOptions: {
					show: {
						resource: ['sms'],
						operation: ['send'],
					},
				},
				description: 'The text of the message',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: {
					show: {
						resource: ['sms'],
						operation: ['send'],
					},
				},
				options: [
					{
						displayName: 'Status Callback URL',
						name: 'statusCallback',
						type: 'string',
						default: '',
						placeholder: 'https://example.com/twilio/status',
						description:
							'URL that Twilio calls whenever the delivery status of the message changes',
					},
				],
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;

			if (resource !== 'sms' || operation !== 'send') {
				throw new NodeOperationError(
					this.getNode(),
					`The operation "${operation}" is not supported for resource "${resource}"`,
					{ itemIndex: i },
				);
			}

			try {
				const from = (this.getNodeParameter('from', i) as string).trim();
				const to = (this.getNodeParameter('to', i) as string).trim();
				const message = this.getNodeParameter('message', i) as string;
				const options = this.getNodeParameter('options', i, {}) as IDataObject;

				const body: IDataObject = {
					To: to,
					Body: message,
				};
				if (/^MG[0-9a-fA-F]{32}$/.test(from)) {
					body.MessagingServiceSid = from;
				} else {
					body.From = from;
				}
				if (options.statusCallback) {
					body.StatusCallback = options.statusCallback;
				}

				const response = await twilioApiRequest.call(this, 'POST', '/Messages.json', body);

				returnData.push({
					json: response,
					pairedItem: { item: i },
				});
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}
				throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
