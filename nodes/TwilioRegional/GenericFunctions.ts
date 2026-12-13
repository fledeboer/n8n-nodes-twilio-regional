import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodeListSearchResult,
	IWebhookFunctions,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';

import { formatInTimeZone, parseTwilioDate } from './DateFunctions';

export const CREDENTIAL_NAME = 'twilioRegionalApi';

export type TwilioRegion = 'us1' | 'ie1' | 'au1';

export interface TwilioRegionalCredentials {
	region?: TwilioRegion;
	authType: 'apiKey' | 'authToken';
	accountSid: string;
	authToken?: string;
	apiKeySid?: string;
	apiKeySecret?: string;
	webhookAuthToken?: string;
}

/**
 * Twilio addresses a Region through the host name, in the form
 * {product}.{edge}.{region}.twilio.com. US1 keeps the plain host.
 */
const API_HOSTS: Record<TwilioRegion, string> = {
	us1: 'api.twilio.com',
	ie1: 'api.dublin.ie1.twilio.com',
	au1: 'api.sydney.au1.twilio.com',
};

export function getApiOrigin(region: string | undefined): string {
	const host = API_HOSTS[(region ?? 'us1') as TwilioRegion] ?? API_HOSTS.us1;
	return `https://${host}`;
}

export function getApiBaseUrl(region: string | undefined): string {
	return `${getApiOrigin(region)}/2010-04-01`;
}

/**
 * Encodes a request body the way Twilio expects it. An array becomes one
 * entry per element under the same name (e.g. several MediaUrl values);
 * undefined and null are left out.
 */
export function encodeFormBody(body: IDataObject): string {
	const form = new URLSearchParams();
	for (const [key, value] of Object.entries(body)) {
		const values = Array.isArray(value) ? value : [value];
		for (const entry of values) {
			if (entry !== undefined && entry !== null) form.append(key, String(entry));
		}
	}
	return form.toString();
}

/** The token Twilio signs webhooks with, or an empty string if the credential has none. */
export function getSigningToken(credentials: TwilioRegionalCredentials): string {
	const token =
		credentials.authType === 'authToken' ? credentials.authToken : credentials.webhookAuthToken;
	return (token ?? '').trim();
}

type RequestContext =
	| IExecuteFunctions
	| IHookFunctions
	| ILoadOptionsFunctions
	| IWebhookFunctions;

/**
 * Calls a resource below /2010-04-01/Accounts/{AccountSid} in the Region
 * of the credential. Twilio expects write requests form-encoded.
 */
export async function twilioApiRequest(
	this: RequestContext,
	method: IHttpRequestMethods,
	endpoint: string,
	body: IDataObject = {},
	qs: IDataObject = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials<TwilioRegionalCredentials>(CREDENTIAL_NAME);
	const url = `${getApiBaseUrl(credentials.region)}/Accounts/${credentials.accountSid}${endpoint}`;
	return await requestUrl.call(this, method, url, body, qs);
}

async function requestUrl(
	this: RequestContext,
	method: IHttpRequestMethods,
	url: string,
	body: IDataObject = {},
	qs: IDataObject = {},
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url,
		qs,
		json: true,
	};

	if (method !== 'GET' && Object.keys(body).length > 0) {
		options.body = encodeFormBody(body);
		options.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
	}

	return (await this.helpers.httpRequestWithAuthentication.call(
		this,
		CREDENTIAL_NAME,
		options,
	)) as IDataObject;
}

/** Twilio's largest page size for list resources. */
const MAX_PAGE_SIZE = 1000;

/**
 * Reads a list resource page by page and returns the entries found under
 * `propertyName` (e.g. "messages"). Follows `next_page_uri` until there are
 * no more pages or `limit` entries have been collected. `keep` drops entries
 * the API cannot filter itself; `limit` counts only the entries kept.
 */
export async function twilioApiRequestAllItems(
	this: RequestContext,
	propertyName: string,
	endpoint: string,
	qs: IDataObject = {},
	limit?: number,
	keep?: (item: IDataObject) => boolean,
): Promise<IDataObject[]> {
	const credentials = await this.getCredentials<TwilioRegionalCredentials>(CREDENTIAL_NAME);
	// With a filter applied here, a page of `limit` entries may hold fewer matches.
	const pageSize =
		limit !== undefined && !keep ? Math.min(Math.max(limit, 1), MAX_PAGE_SIZE) : MAX_PAGE_SIZE;
	const items: IDataObject[] = [];

	let response = await twilioApiRequest.call(this, 'GET', endpoint, {}, { ...qs, PageSize: pageSize });

	for (;;) {
		const page = (response[propertyName] as IDataObject[] | undefined) ?? [];
		items.push(...(keep ? page.filter(keep) : page));

		if (limit !== undefined && items.length >= limit) return items.slice(0, limit);

		const nextPageUri = response.next_page_uri as string | null | undefined;
		if (!nextPageUri) return items;

		// The next page URI already carries every query parameter.
		response = await requestUrl.call(
			this,
			'GET',
			`${getApiOrigin(credentials.region)}${nextPageUri}`,
		);
	}
}

/**
 * Builds the string Twilio signs for a form-encoded webhook: the full URL
 * followed by every parameter name and value, sorted by name.
 */
function buildSignaturePayload(url: string, params: IDataObject): string {
	return Object.keys(params)
		.sort()
		.reduce((payload, key) => {
			const value = params[key];
			if (Array.isArray(value)) {
				const unique = Array.from(new Set(value.map((entry) => String(entry)))).sort();
				return payload + unique.map((entry) => key + entry).join('');
			}
			return payload + key + String(value ?? '');
		}, url);
}

export function computeTwilioSignature(
	authToken: string,
	url: string,
	params: IDataObject,
): string {
	return createHmac('sha1', authToken)
		.update(Buffer.from(buildSignaturePayload(url, params), 'utf-8'))
		.digest('base64');
}

/**
 * Twilio may or may not include the default port in the URL it signs,
 * so the variants with and without it are all accepted.
 */
function urlVariants(url: string): string[] {
	const variants = new Set<string>([url]);
	// Split by hand: the URL class silently drops a default port.
	const match = /^(https?):\/\/([^/?#]+)(.*)$/i.exec(url);
	if (match) {
		const [, scheme, authority, rest] = match;
		const defaultPort = scheme.toLowerCase() === 'https' ? '443' : '80';
		const port = /:(\d+)$/.exec(authority)?.[1];
		if (port === undefined) {
			variants.add(`${scheme}://${authority}:${defaultPort}${rest}`);
		} else if (port === defaultPort) {
			variants.add(`${scheme}://${authority.slice(0, -(port.length + 1))}${rest}`);
		}
	}
	return Array.from(variants);
}

function safeEqual(a: string, b: string): boolean {
	const left = Buffer.from(a, 'utf-8');
	const right = Buffer.from(b, 'utf-8');
	return left.length === right.length && timingSafeEqual(left, right);
}

/** Checks the X-Twilio-Signature header of a form-encoded webhook request. */
export function isValidTwilioSignature(
	authToken: string,
	signature: string | undefined,
	url: string,
	params: IDataObject,
): boolean {
	if (!authToken || !signature) return false;
	return urlVariants(url).some((candidate) =>
		safeEqual(computeTwilioSignature(authToken, candidate, params), signature),
	);
}

/** Regions where Twilio offers Programmable Messaging (SMS). */
const MESSAGING_REGIONS: readonly TwilioRegion[] = ['us1', 'ie1'];

export function supportsMessaging(region: string | undefined): boolean {
	return MESSAGING_REGIONS.includes((region ?? 'us1') as TwilioRegion);
}

export const MESSAGING_REGION_ERROR = 'Twilio does not offer SMS in the Region of this credential';

export const MESSAGING_REGION_HINT =
	'Twilio lists Programmable Messaging only for US1 and IE1. AU1 offers Voice and SIP Trunking. Use a credential for US1 or IE1.';

/** Throws when the credential points at a Region without Programmable Messaging. */
export async function assertMessagingRegion(
	this: IExecuteFunctions | IHookFunctions,
	itemIndex?: number,
): Promise<void> {
	const credentials = await this.getCredentials<TwilioRegionalCredentials>(CREDENTIAL_NAME);
	if (!supportsMessaging(credentials.region)) {
		throw new NodeOperationError(this.getNode(), MESSAGING_REGION_ERROR, {
			description: MESSAGING_REGION_HINT,
			itemIndex,
		});
	}
}

/** Hints for Twilio error codes that users run into often. */
const ERROR_HINTS: Record<number, string> = {
	20003:
		'Twilio rejected the credentials. API keys and Auth Tokens only work in the Region they were created in: check the Region of the credential.',
	20404: 'Twilio found no resource with this SID in the Region of the credential.',
	21211: 'The "To" number is not a valid phone number. Use E.164 format, e.g. +4915112345678.',
	21212: 'The "From" value is not a valid phone number, alphanumeric sender ID or short code.',
	21408:
		'SMS to this country is not enabled. Allow it in the Twilio Console under Messaging → Settings → Geo permissions.',
	21606:
		'The "From" number cannot send SMS to this destination. Check that it is SMS-capable and belongs to this Region.',
	21610: 'The recipient has unsubscribed (replied STOP) and cannot receive messages from this sender.',
	21614: 'The "To" number is not a mobile number and cannot receive SMS.',
	21617: 'The message is longer than 1,600 characters.',
};

/** Reads the Twilio error code from the shapes in which n8n passes HTTP errors on. */
export function getTwilioErrorCode(error: unknown): number | undefined {
	if (typeof error !== 'object' || error === null) return undefined;
	const candidates: unknown[] = [];
	const record = error as Record<string, unknown>;
	const cause = record.cause as Record<string, unknown> | undefined;
	const response = record.response as Record<string, unknown> | undefined;
	const causeResponse = cause?.response as Record<string, unknown> | undefined;
	candidates.push(
		(record.description as Record<string, unknown> | undefined)?.code,
		(response?.data as Record<string, unknown> | undefined)?.code,
		(response?.body as Record<string, unknown> | undefined)?.code,
		(causeResponse?.data as Record<string, unknown> | undefined)?.code,
		(causeResponse?.body as Record<string, unknown> | undefined)?.code,
		(record.context as Record<string, unknown> | undefined)?.code,
	);
	for (const candidate of candidates) {
		const code = Number(candidate);
		if (Number.isInteger(code) && code >= 10000) return code;
	}
	return undefined;
}

export function getTwilioErrorHint(error: unknown): string | undefined {
	const code = getTwilioErrorCode(error);
	if (code === undefined) return undefined;
	const hint = ERROR_HINTS[code];
	const link = `https://www.twilio.com/docs/api/errors/${code}`;
	return hint ? `${hint} (Twilio error ${code}, ${link})` : `Twilio error ${code}: ${link}`;
}

/**
 * Keeps `keys` of a Twilio resource. With `timeZone`, the fields in `dateKeys`
 * are given as ISO 8601 in that time zone instead of Twilio's UTC format.
 */
export function pickFields(
	resource: IDataObject,
	keys: readonly string[],
	dateKeys: readonly string[],
	timeZone?: string,
): IDataObject {
	const simple: IDataObject = {};
	for (const key of keys) {
		if (!(key in resource)) continue;
		const date = timeZone && dateKeys.includes(key) ? parseTwilioDate(resource[key]) : undefined;
		simple[key] = date && timeZone ? formatInTimeZone(date, timeZone) : resource[key];
	}
	return simple;
}

const SIMPLE_MESSAGE_KEYS = [
	'sid',
	'status',
	'direction',
	'from',
	'to',
	'body',
	'num_segments',
	'price',
	'price_unit',
	'error_code',
	'error_message',
	'messaging_service_sid',
	'date_created',
	'date_sent',
];

/** The fields of a Message resource most workflows need. */
export function simplifyMessage(message: IDataObject, timeZone?: string): IDataObject {
	return pickFields(message, SIMPLE_MESSAGE_KEYS, ['date_created', 'date_sent'], timeZone);
}

const SIMPLE_CALL_KEYS = [
	'sid',
	'status',
	'direction',
	'from',
	'to',
	'duration',
	'price',
	'price_unit',
	'answered_by',
	'parent_call_sid',
	'date_created',
	'start_time',
	'end_time',
];

/** The fields of a Call resource most workflows need. */
export function simplifyCall(call: IDataObject, timeZone?: string): IDataObject {
	return pickFields(call, SIMPLE_CALL_KEYS, ['date_created', 'start_time', 'end_time'], timeZone);
}

/** "+353861234567 (Support)", or just the number when it has no other name. */
export function phoneNumberLabel(number: IDataObject): string {
	const phoneNumber = String(number.phone_number ?? '');
	const friendlyName = String(number.friendly_name ?? '');
	return friendlyName && friendlyName !== phoneNumber
		? `${phoneNumber} (${friendlyName})`
		: phoneNumber;
}

/**
 * The phone numbers of the account that can send SMS or make calls, for a
 * searchable list. The value is the number itself in E.164 format.
 */
export async function searchPhoneNumbers(
	this: ILoadOptionsFunctions,
	capability: 'sms' | 'voice',
	filter?: string,
): Promise<INodeListSearchResult> {
	const numbers = await twilioApiRequestAllItems.call(
		this,
		'incoming_phone_numbers',
		'/IncomingPhoneNumbers.json',
	);
	const query = (filter ?? '').trim().toLowerCase();
	const results = numbers
		.filter((number) => (number.capabilities as IDataObject | undefined)?.[capability] === true)
		.map((number) => ({ name: phoneNumberLabel(number), value: String(number.phone_number ?? '') }))
		.filter((entry) => !query || entry.name.toLowerCase().includes(query))
		.sort((a, b) => a.name.localeCompare(b.name));
	return { results };
}
