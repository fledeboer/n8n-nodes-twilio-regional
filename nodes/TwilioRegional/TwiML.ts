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
