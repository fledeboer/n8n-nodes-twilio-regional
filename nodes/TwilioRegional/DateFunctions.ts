/**
 * Date helpers for the message log. n8n hands date parameters over as wall-clock
 * time without an offset (e.g. "2026-12-12T00:00:00"); they are meant in the
 * workflow's time zone. Twilio stores and filters in UTC.
 */

const EXPLICIT_OFFSET = /(Z|[+-]\d{2}:?\d{2})$/i;
const WALL_CLOCK =
	/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/;

function partsInTimeZone(date: Date, timeZone: string): Record<string, number> {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(date);
	const result: Record<string, number> = {};
	for (const part of parts) {
		if (part.type !== 'literal') result[part.type] = Number(part.value);
	}
	return result;
}

/** Milliseconds the time zone is ahead of UTC at the given moment. */
function offsetMs(date: Date, timeZone: string): number {
	const p = partsInTimeZone(date, timeZone);
	const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
	return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * Reads a date parameter. A value with an offset or "Z" is taken as is; a
 * wall-clock value is read in `timeZone`.
 */
export function parseInTimeZone(value: string, timeZone: string): Date {
	const text = value.trim();
	if (EXPLICIT_OFFSET.test(text)) {
		const date = new Date(text);
		if (!Number.isNaN(date.getTime())) return date;
	}

	const match = WALL_CLOCK.exec(text);
	if (!match) throw new Error(`"${value}" is not a valid date`);
	const [, y, mo, d, h = '0', mi = '0', s = '0', ms = '0'] = match;
	const wallAsUtc = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s, +ms.padEnd(3, '0'));
	if (Number.isNaN(wallAsUtc)) throw new Error(`"${value}" is not a valid date`);

	// Apply the offset, then check it again: it may differ across a DST change.
	let utc = wallAsUtc - offsetMs(new Date(wallAsUtc), timeZone);
	utc = wallAsUtc - offsetMs(new Date(utc), timeZone);
	return new Date(utc);
}

/** The whole day of a date parameter in `timeZone`, from 00:00:00.000 to 23:59:59.999. */
export function dayInTimeZone(value: string, timeZone: string): { start: Date; end: Date } {
	const day = /^\d{4}-\d{2}-\d{2}/.exec(value.trim())?.[0];
	if (!day) throw new Error(`"${value}" is not a valid date`);
	const start = parseInTimeZone(`${day}T00:00:00`, timeZone);
	const next = new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10) + 1));
	const end = new Date(
		parseInTimeZone(next.toISOString().slice(0, 10) + 'T00:00:00', timeZone).getTime() - 1,
	);
	return { start, end };
}

/** The UTC day of a moment, as Twilio's DateSent filters expect it (YYYY-MM-DD). */
export function utcDay(date: Date): string {
	return date.toISOString().slice(0, 10);
}

/** ISO 8601 in `timeZone` with its offset, e.g. 2026-12-12T14:56:15+01:00. */
export function formatInTimeZone(date: Date, timeZone: string): string {
	const p = partsInTimeZone(date, timeZone);
	const pad = (n: number, width = 2) => String(n).padStart(width, '0');
	const offsetMinutes = Math.round(offsetMs(date, timeZone) / 60000);
	const sign = offsetMinutes < 0 ? '-' : '+';
	const abs = Math.abs(offsetMinutes);
	return (
		`${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` +
		`${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
	);
}

/** Parses a Twilio date such as "Sat, 12 Dec 2026 13:56:15 +0000", or undefined if empty. */
export function parseTwilioDate(value: unknown): Date | undefined {
	if (typeof value !== 'string' || value === '') return undefined;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? undefined : date;
}
