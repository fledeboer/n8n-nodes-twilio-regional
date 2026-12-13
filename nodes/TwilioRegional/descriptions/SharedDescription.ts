import type { INodeProperties } from 'n8n-workflow';

/** Node version 1.1 replaced the text field "From" with a list of the account's numbers. */
export const SENDER_LIST_VERSION = 1.1;

/**
 * The sender field. Version 1 keeps the plain text field, so existing
 * workflows stay unchanged; from version 1.1 it is a resource locator.
 */
export function senderFields(options: {
	resource: string;
	operation: string;
	searchListMethod: string;
	placeholder: string;
	description: string;
	manualLabel: string;
}): INodeProperties[] {
	const show = { resource: [options.resource], operation: [options.operation] };
	return [
		{
			displayName: 'From',
			name: 'from',
			type: 'string',
			required: true,
			default: '',
			placeholder: options.placeholder,
			displayOptions: { show: { ...show, '@version': [1] } },
			description: options.description,
		},
		{
			displayName: 'From',
			name: 'from',
			type: 'resourceLocator',
			required: true,
			default: { mode: 'list', value: '' },
			displayOptions: { show: { ...show, '@version': [SENDER_LIST_VERSION] } },
			description: options.description,
			modes: [
				{
					displayName: 'From List',
					name: 'list',
					type: 'list',
					typeOptions: {
						searchListMethod: options.searchListMethod,
						searchable: true,
					},
				},
				{
					displayName: options.manualLabel,
					name: 'number',
					type: 'string',
					placeholder: options.placeholder,
				},
			],
		},
	];
}

/** The fields shared by the Purge operations of SMS and calls. */
export function purgeFields(options: {
	resource: string;
	noun: string;
	dateLabel: string;
	extra?: INodeProperties[];
	filters: INodeProperties[];
}): INodeProperties[] {
	const displayOptions = { show: { resource: [options.resource], operation: ['purge'] } };
	return [
		{
			displayName: `Purge goes through every ${options.noun} older than the given number of days and changes it for good. Run it with "Dry Run" first: the node then only lists what it would change.`,
			name: 'purgeNotice',
			type: 'notice',
			default: '',
			displayOptions,
		},
		...(options.extra ?? []),
		{
			displayName: 'Older Than (Days)',
			name: 'olderThanDays',
			type: 'number',
			typeOptions: {
				minValue: 1,
			},
			required: true,
			default: 90,
			displayOptions,
			description: `Only ${options.noun}s ${options.dateLabel} more than this many days ago`,
		},
		{
			displayName: 'Dry Run',
			name: 'dryRun',
			type: 'boolean',
			default: true,
			displayOptions,
			description:
				'Whether to only list what would be changed, without changing anything. Turn it off to purge.',
		},
		{
			displayName: 'Filters',
			name: 'purgeFilters',
			type: 'collection',
			placeholder: 'Add filter',
			default: {},
			displayOptions,
			options: options.filters,
		},
	];
}
