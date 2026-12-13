import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { getTwilioErrorCode, pickFields } from '../GenericFunctions';
import { listResources } from './utils';

const DAY_MS = 24 * 60 * 60 * 1000;

export type PurgeResult = 'deleted' | 'redacted' | 'dryRun' | 'failed';

export interface PurgeOptions {
	propertyName: string;
	endpoint: string;
	qs: IDataObject;
	/** Twilio's date filter name, e.g. DateSent or StartTime. */
	dateParameter: string;
	/** The resource field the age is measured by, e.g. date_sent or start_time. */
	dateField: string;
	/** Further checks, e.g. only resources in a final state. */
	keep: (item: IDataObject) => boolean;
	/** The fields listed in the output for every resource. */
	summaryKeys: readonly string[];
	/** What is done to one resource, and the result reported for it. */
	apply: (item: IDataObject) => Promise<void>;
	result: Exclude<PurgeResult, 'dryRun' | 'failed'>;
}

/** The moment before which resources are purged. */
export function purgeCutoff(olderThanDays: number, now = Date.now()): Date {
	return new Date(now - olderThanDays * DAY_MS);
}

/**
 * Deletes or redacts every resource older than the given number of days, one
 * after the other. A failure is reported for that resource and does not stop
 * the others. With "Dry Run" nothing is changed, only listed.
 */
export async function purge(
	this: IExecuteFunctions,
	itemIndex: number,
	options: PurgeOptions,
): Promise<IDataObject[]> {
	const olderThanDays = this.getNodeParameter('olderThanDays', itemIndex) as number;
	const dryRun = this.getNodeParameter('dryRun', itemIndex, true) as boolean;
	if (!Number.isFinite(olderThanDays) || olderThanDays < 1) {
		throw new NodeOperationError(this.getNode(), '"Older Than (Days)" must be at least 1', {
			itemIndex,
		});
	}

	const timeZone = this.getTimezone();
	const items = await listResources.call(this, {
		propertyName: options.propertyName,
		endpoint: options.endpoint,
		qs: options.qs,
		dateParameter: options.dateParameter,
		dateField: options.dateField,
		range: { to: purgeCutoff(olderThanDays) },
		keep: options.keep,
	});

	const report: IDataObject[] = [];
	for (const item of items) {
		const summary = pickFields(item, options.summaryKeys, [options.dateField], timeZone);
		if (dryRun) {
			report.push({ ...summary, result: 'dryRun' });
			continue;
		}
		try {
			await options.apply(item);
			report.push({ ...summary, result: options.result });
		} catch (error) {
			const code = getTwilioErrorCode(error);
			report.push({
				...summary,
				result: 'failed',
				error: (error as Error).message,
				...(code !== undefined ? { errorCode: code } : {}),
			});
		}
	}
	return report;
}
