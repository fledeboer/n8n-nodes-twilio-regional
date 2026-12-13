import type { IDataObject, IExecuteFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { dayInTimeZone, parseInTimeZone, parseTwilioDate, utcDay } from '../DateFunctions';
import { twilioApiRequestAllItems } from '../GenericFunctions';

export type Operation = (
	this: IExecuteFunctions,
	itemIndex: number,
) => Promise<IDataObject | IDataObject[]>;

/** Reads a SID parameter and checks its prefix and length before calling Twilio. */
export function getSid(
	context: IExecuteFunctions,
	itemIndex: number,
	parameter: string,
	label: string,
	pattern: RegExp,
	prefixes: string,
): string {
	const sid = (context.getNodeParameter(parameter, itemIndex) as string).trim();
	if (!pattern.test(sid)) {
		throw new NodeOperationError(context.getNode(), `"${sid}" is not a valid ${label}`, {
			description: `A ${label} starts with ${prefixes} followed by 32 hexadecimal characters.`,
			itemIndex,
		});
	}
	return sid;
}

/**
 * The sender ("From"). Node version 1 stores it as text, version 1.1 as a
 * resource locator ({ mode, value }).
 */
export function getSender(context: IExecuteFunctions, itemIndex: number): string {
	const from = context.getNodeParameter('from', itemIndex) as string | IDataObject;
	const value = typeof from === 'object' && from !== null ? from.value : from;
	return String(value ?? '').trim();
}

export interface DateRange {
	from?: Date;
	to?: Date;
}

/**
 * The time range of three date filters (after, before, on a day), read in the
 * workflow's time zone.
 */
export function getDateRange(
	after: unknown,
	before: unknown,
	onDay: unknown,
	timeZone: string,
): DateRange {
	const range: DateRange = {};
	if (after) range.from = parseInTimeZone(String(after), timeZone);
	if (before) range.to = parseInTimeZone(String(before), timeZone);
	if (onDay) {
		const day = dayInTimeZone(String(onDay), timeZone);
		range.from = range.from && range.from > day.start ? range.from : day.start;
		range.to = range.to && range.to < day.end ? range.to : day.end;
	}
	return range;
}

export interface ListOptions {
	propertyName: string;
	endpoint: string;
	qs: IDataObject;
	limit?: number;
	/** Twilio's date filter name, e.g. DateSent or StartTime. */
	dateParameter: string;
	/** The resource field the range applies to, e.g. date_sent or start_time. */
	dateField: string;
	range: DateRange;
	/** Further checks the API cannot do. */
	keep?: (item: IDataObject) => boolean;
}

/**
 * Lists a resource. Twilio compares its date filters by UTC day only, so the
 * request is narrowed to the matching days and the exact times are checked here.
 */
export async function listResources(
	this: IExecuteFunctions,
	options: ListOptions,
): Promise<IDataObject[]> {
	const { range, dateParameter, dateField, keep } = options;
	const qs = { ...options.qs };
	if (range.from) qs[`${dateParameter}>`] = utcDay(range.from);
	if (range.to) qs[`${dateParameter}<`] = utcDay(range.to);

	const hasRange = range.from !== undefined || range.to !== undefined;
	const check = (item: IDataObject): boolean => {
		if (keep && !keep(item)) return false;
		if (hasRange) {
			const at = parseTwilioDate(item[dateField]);
			if (!at) return false;
			if (range.from && at < range.from) return false;
			if (range.to && at > range.to) return false;
		}
		return true;
	};

	return await twilioApiRequestAllItems.call(
		this,
		options.propertyName,
		options.endpoint,
		qs,
		options.limit,
		hasRange || keep ? check : undefined,
	);
}

/** Wraps errors of the date filters, which come from user input. */
export function readDateRange(
	context: IExecuteFunctions,
	itemIndex: number,
	read: () => DateRange,
): DateRange {
	try {
		return read();
	} catch (error) {
		throw new NodeOperationError(context.getNode(), (error as Error).message, { itemIndex });
	}
}
