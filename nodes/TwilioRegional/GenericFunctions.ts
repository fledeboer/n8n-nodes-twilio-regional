import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IWebhookFunctions,
} from 'n8n-workflow';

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
 * no more pages or `limit` entries have been collected.
 */
export async function twilioApiRequestAllItems(
	this: RequestContext,
	propertyName: string,
	endpoint: string,
	qs: IDataObject = {},
	limit?: number,
): Promise<IDataObject[]> {
	const credentials = await this.getCredentials<TwilioRegionalCredentials>(CREDENTIAL_NAME);
	const pageSize = limit !== undefined ? Math.min(Math.max(limit, 1), MAX_PAGE_SIZE) : MAX_PAGE_SIZE;
	const items: IDataObject[] = [];

	let response = await twilioApiRequest.call(this, 'GET', endpoint, {}, { ...qs, PageSize: pageSize });

	for (;;) {
		items.push(...((response[propertyName] as IDataObject[] | undefined) ?? []));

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
