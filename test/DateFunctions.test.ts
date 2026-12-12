import { describe, expect, it } from 'vitest';

import {
	dayInTimeZone,
	formatInTimeZone,
	parseInTimeZone,
	parseTwilioDate,
	utcDay,
} from '../nodes/TwilioRegional/DateFunctions';

describe('parseInTimeZone', () => {
	it('reads a wall-clock time in the given time zone', () => {
		expect(parseInTimeZone('2026-12-12T00:00:00', 'Europe/Berlin').toISOString()).toBe(
			'2026-12-11T23:00:00.000Z',
		);
		expect(parseInTimeZone('2026-07-01T00:00:00', 'Europe/Berlin').toISOString()).toBe(
			'2026-06-30T22:00:00.000Z',
		);
		expect(parseInTimeZone('2026-12-12 08:30', 'America/New_York').toISOString()).toBe(
			'2026-12-12T13:30:00.000Z',
		);
		expect(parseInTimeZone('2026-12-12', 'UTC').toISOString()).toBe('2026-12-12T00:00:00.000Z');
	});

	it('keeps an explicit offset', () => {
		expect(parseInTimeZone('2026-12-12T08:30:00.000Z', 'Europe/Berlin').toISOString()).toBe(
			'2026-12-12T08:30:00.000Z',
		);
		expect(parseInTimeZone('2026-12-12T08:30:00+02:00', 'Europe/Berlin').toISOString()).toBe(
			'2026-12-12T06:30:00.000Z',
		);
	});

	it('handles the day of a DST change', () => {
		// 2026-03-29: Berlin moves from +01:00 to +02:00 at 02:00.
		expect(parseInTimeZone('2026-03-29T03:00:00', 'Europe/Berlin').toISOString()).toBe(
			'2026-03-29T01:00:00.000Z',
		);
		expect(parseInTimeZone('2026-03-29T01:00:00', 'Europe/Berlin').toISOString()).toBe(
			'2026-03-29T00:00:00.000Z',
		);
	});

	it('rejects text that is no date', () => {
		expect(() => parseInTimeZone('gestern', 'Europe/Berlin')).toThrow('is not a valid date');
	});
});

describe('dayInTimeZone', () => {
	it('covers the whole local day', () => {
		const { start, end } = dayInTimeZone('2026-12-12T15:00:00', 'Europe/Berlin');
		expect(start.toISOString()).toBe('2026-12-11T23:00:00.000Z');
		expect(end.toISOString()).toBe('2026-12-12T22:59:59.999Z');
	});

	it('handles a 23-hour day', () => {
		const { start, end } = dayInTimeZone('2026-03-29', 'Europe/Berlin');
		expect(start.toISOString()).toBe('2026-03-28T23:00:00.000Z');
		expect(end.toISOString()).toBe('2026-03-29T21:59:59.999Z');
	});
});

describe('formatting', () => {
	it('formats in the time zone with its offset', () => {
		const date = new Date('2026-12-12T13:56:15Z');
		expect(formatInTimeZone(date, 'Europe/Berlin')).toBe('2026-12-12T14:56:15+01:00');
		expect(formatInTimeZone(date, 'UTC')).toBe('2026-12-12T13:56:15+00:00');
		expect(formatInTimeZone(date, 'America/New_York')).toBe('2026-12-12T08:56:15-05:00');
		expect(formatInTimeZone(date, 'Asia/Kolkata')).toBe('2026-12-12T19:26:15+05:30');
	});

	it('gives the UTC day and parses Twilio dates', () => {
		expect(utcDay(new Date('2026-12-11T23:00:00Z'))).toBe('2026-12-11');
		expect(parseTwilioDate('Sat, 12 Dec 2026 13:56:15 +0000')?.toISOString()).toBe(
			'2026-12-12T13:56:15.000Z',
		);
		expect(parseTwilioDate(null)).toBeUndefined();
		expect(parseTwilioDate('')).toBeUndefined();
	});
});
