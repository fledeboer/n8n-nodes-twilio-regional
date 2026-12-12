/** Builders for the TwiML documents the nodes send to Twilio. */

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>';

export const EMPTY_TWIML = `${XML_HEADER}<Response></Response>`;

export function escapeXml(text: string): string {
	return text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&apos;');
}

function attributes(values: Record<string, string | undefined>): string {
	return Object.entries(values)
		.filter(([, value]) => value !== undefined && value.trim() !== '')
		.map(([name, value]) => ` ${name}="${escapeXml((value as string).trim())}"`)
		.join('');
}

/** Answers an incoming SMS with `text`. */
export function replyTwiml(text: string): string {
	return `${XML_HEADER}<Response><Message>${escapeXml(text)}</Message></Response>`;
}

/** Reads `text` aloud, then hangs up. */
export function sayTwiml(text: string, language?: string, voice?: string): string {
	return `${XML_HEADER}<Response><Say${attributes({ language, voice })}>${escapeXml(text)}</Say></Response>`;
}

/** Connects the caller to `number`. */
export function dialTwiml(number: string, timeout?: number, callerId?: string): string {
	return `${XML_HEADER}<Response><Dial${attributes({
		timeout: timeout !== undefined ? String(timeout) : undefined,
		callerId,
	})}>${escapeXml(number.trim())}</Dial></Response>`;
}

/** Rejects a call without answering it. */
export function rejectTwiml(reason: 'busy' | 'rejected' = 'rejected'): string {
	return `${XML_HEADER}<Response><Reject reason="${reason}"/></Response>`;
}

export interface SipOptions {
	username?: string;
	password?: string;
	/** Custom SIP headers. Twilio only passes on names that start with X-. */
	headers?: Array<{ name: string; value: string }>;
}

/** Twilio's limit for the custom headers appended to a SIP URI. */
const MAX_SIP_HEADER_LENGTH = 1024;

function sipHeaderQuery(headers: SipOptions['headers'] = []): string {
	return headers
		.filter(({ name }) => name.trim() !== '')
		.map(({ name, value }) => `${encodeURIComponent(name.trim())}=${encodeURIComponent(value)}`)
		.join('&');
}

/**
 * Checks what Twilio needs for <Sip>: a sip: URI and custom headers named X-…
 * Returns a message for the first problem, or undefined.
 */
export function checkSipTarget(uri: string, options: SipOptions = {}): string | undefined {
	const target = uri.trim();
	if (!/^sips?:[^\s]+$/i.test(target)) {
		return `"${target}" is not a SIP URI. It starts with sip:, e.g. sip:+4930123456@sip.rtc.elevenlabs.io:5061;transport=tls`;
	}
	if (target.includes('?') && (options.headers ?? []).length > 0) {
		return 'The SIP URI already has headers after "?". Add all headers either to the URI or under "SIP Headers".';
	}
	for (const { name } of options.headers ?? []) {
		if (name.trim() !== '' && !/^X-[A-Za-z0-9-]+$/i.test(name.trim())) {
			return `The SIP header "${name}" is not passed on by Twilio. Custom header names start with X-, e.g. X-Customer-ID.`;
		}
	}
	if (sipHeaderQuery(options.headers).length > MAX_SIP_HEADER_LENGTH) {
		return `The SIP headers are longer than Twilio's limit of ${MAX_SIP_HEADER_LENGTH} characters.`;
	}
	return undefined;
}

/** Connects the caller to a SIP endpoint, e.g. a voice agent. */
export function sipTwiml(uri: string, options: SipOptions = {}): string {
	const query = sipHeaderQuery(options.headers);
	const target = query ? `${uri.trim()}?${query}` : uri.trim();
	return `${XML_HEADER}<Response><Dial><Sip${attributes({
		username: options.username,
		password: options.password,
	})}>${escapeXml(target)}</Sip></Dial></Response>`;
}

/** Checks that custom TwiML is one <Response> document. Returns a message, or undefined. */
export function checkCustomTwiml(twiml: string): string | undefined {
	const text = twiml.trim().replace(/^<\?xml[^>]*\?>\s*/i, '');
	if (!/^<Response(\s[^>]*)?>[\s\S]*<\/Response>$|^<Response(\s[^>]*)?\/>$/.test(text)) {
		return 'The TwiML must be a single <Response> element, e.g. <Response><Say>Hallo</Say></Response>.';
	}
	return undefined;
}
