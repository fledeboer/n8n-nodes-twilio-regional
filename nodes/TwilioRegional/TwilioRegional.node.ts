import type {
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { callOperations as callActions } from './actions/call';
import { smsOperations as smsActions } from './actions/sms';
import type { Operation } from './actions/utils';
import { callFields, callOperations } from './descriptions/CallDescription';
import { smsFields, smsOperations } from './descriptions/SmsDescription';
import { SENDER_LIST_VERSION } from './descriptions/SharedDescription';
import {
	assertMessagingRegion,
	CREDENTIAL_NAME,
	getTwilioErrorHint,
	searchPhoneNumbers,
} from './GenericFunctions';

const OPERATIONS: Record<string, Record<string, Operation>> = {
	sms: smsActions,
	call: callActions,
};

export class TwilioRegional implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Twilio Regional',
		name: 'twilioRegional',
		icon: { light: 'file:twilioRegional.svg', dark: 'file:twilioRegional.dark.svg' },
		group: ['output'],
		version: [1, SENDER_LIST_VERSION],
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Send SMS and make calls through Twilio in the Region of your choice (US1, IE1, AU1 for calls)',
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
						name: 'Call',
						value: 'call',
					},
					{
						name: 'SMS',
						value: 'sms',
					},
				],
				default: 'sms',
			},
			...smsOperations,
			...smsFields,
			...callOperations,
			...callFields,
		],
	};

	methods = {
		listSearch: {
			async getSmsNumbers(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return await searchPhoneNumbers.call(this, 'sms', filter);
			},
			async getVoiceNumbers(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				return await searchPhoneNumbers.call(this, 'voice', filter);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			const resource = this.getNodeParameter('resource', i) as string;
			const operation = this.getNodeParameter('operation', i) as string;
			const run = OPERATIONS[resource]?.[operation];

			if (!run) {
				throw new NodeOperationError(
					this.getNode(),
					`The operation "${operation}" is not supported for resource "${resource}"`,
					{ itemIndex: i },
				);
			}

			try {
				// Voice is offered in every Region, SMS is not.
				if (resource === 'sms') await assertMessagingRegion.call(this, i);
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
