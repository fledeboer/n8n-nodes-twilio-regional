import { describe, expect, it } from 'vitest';

import { checkCustomTwiml, checkSipTarget, sipTwiml } from '../nodes/TwilioRegional/TwiML';

const HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const ELEVENLABS = 'sip:+4930123456@sip.rtc.elevenlabs.io:5061;transport=tls';

describe('sipTwiml', () => {
	it('dials the SIP URI', () => {
		expect(sipTwiml(` ${ELEVENLABS} `)).toBe(
			`${HEADER}<Response><Dial><Sip>${ELEVENLABS}</Sip></Dial></Response>`,
		);
	});

	it('adds credentials and URL-encoded headers, escaped for XML', () => {
		expect(
			sipTwiml(ELEVENLABS, {
				username: 'agent',
				password: 'p&ss"word',
				headers: [
					{ name: 'X-Customer-ID', value: '42' },
					{ name: 'X-Topic', value: 'Rückruf & Termin' },
					{ name: '', value: 'ignored' },
				],
			}),
		).toBe(
			`${HEADER}<Response><Dial><Sip username="agent" password="p&amp;ss&quot;word">` +
				`${ELEVENLABS}?X-Customer-ID=42&amp;X-Topic=R%C3%BCckruf%20%26%20Termin</Sip></Dial></Response>`,
		);
	});
});

describe('checkSipTarget', () => {
	it('accepts sip: and sips: URIs with X- headers', () => {
		expect(checkSipTarget(ELEVENLABS)).toBeUndefined();
		expect(checkSipTarget('sips:agent@example.com')).toBeUndefined();
		expect(
			checkSipTarget(ELEVENLABS, { headers: [{ name: 'X-Contact-ID', value: '7' }] }),
		).toBeUndefined();
	});

	it('explains what is wrong', () => {
		expect(checkSipTarget('+4930123456')).toContain('is not a SIP URI');
		expect(checkSipTarget('sip:a b@example.com')).toContain('is not a SIP URI');
		expect(checkSipTarget(ELEVENLABS, { headers: [{ name: 'Customer', value: '1' }] })).toContain(
			'start with X-',
		);
		expect(
			checkSipTarget(`${ELEVENLABS}?X-A=1`, { headers: [{ name: 'X-B', value: '2' }] }),
		).toContain('already has headers');
		expect(
			checkSipTarget(ELEVENLABS, { headers: [{ name: 'X-Long', value: 'a'.repeat(1100) }] }),
		).toContain('1024');
	});
});

describe('checkCustomTwiml', () => {
	it('accepts one Response element, with or without XML declaration', () => {
		expect(checkCustomTwiml('<Response><Say>Hallo</Say></Response>')).toBeUndefined();
		expect(checkCustomTwiml(`${HEADER}\n<Response>\n  <Hangup/>\n</Response>\n`)).toBeUndefined();
		expect(checkCustomTwiml('<Response/>')).toBeUndefined();
	});

	it('rejects anything else', () => {
		expect(checkCustomTwiml('<Say>Hallo</Say>')).toContain('single <Response>');
		expect(checkCustomTwiml('<Response><Say>Hallo</Say>')).toContain('single <Response>');
		expect(checkCustomTwiml('')).toContain('single <Response>');
	});
});
