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

export function getApiBaseUrl(region: string | undefined): string {
	const host = API_HOSTS[(region ?? 'us1') as TwilioRegion] ?? API_HOSTS.us1;
	return `https://${host}/2010-04-01`;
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

	const options: IHttpRequestOptions = {
		method,
		url: `${getApiBaseUrl(credentials.region)}/Accounts/${credentials.accountSid}${endpoint}`,
		qs,
		json: true,
	};

	if (method !== 'GET' && Object.keys(body).length > 0) {
		const form = new URLSearchParams();
		for (const [key, value] of Object.entries(body)) {
			if (value !== undefined && value !== null) form.append(key, String(value));
		}
		options.body = form.toString();
		options.headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
	}

	return (await this.helpers.httpRequestWithAuthentication.call(
		this,
		CREDENTIAL_NAME,
		options,
	)) as IDataObject;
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
