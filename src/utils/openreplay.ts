import Tracker, {type Options} from "@openreplay/tracker";

import {getLocalSettings, OpenPanelAnalyticsMode} from "./storage/localSettings";

export type OpenReplayIdentity = {
	userId: string;
	username?: string;
	metadata?: Record<string, string>;
};

const projectKey = import.meta.env.VITE_OPENREPLAY_PROJECT_KEY?.trim() || undefined;
const ingestPoint =
	import.meta.env.VITE_OPENREPLAY_INGEST_POINT?.trim().replace(/\/+$/, "") || undefined;

function parseSampleRate(raw: string | undefined, fallback = 1): number {
	if (raw === undefined || raw.trim() === "") return fallback;
	const parsed = Number(raw);
	if (!Number.isFinite(parsed)) return 0;
	if (parsed < 0) return 0;
	if (parsed > 1) return 1;
	return parsed;
}

const sampleRate = parseSampleRate(import.meta.env.VITE_OPENREPLAY_SAMPLE_RATE, 1);

const SENSITIVE_HEADERS = new Set([
	"authorization",
	"proxy-authorization",
	"cookie",
	"set-cookie",
	"x-auth-token",
	"x-api-key",
	"x-super-properties",
]);

const SENSITIVE_QUERY_PARAMS = new Set([
	"token",
	"access_token",
	"refresh_token",
	"id_token",
	"code",
	"state",
	"key",
	"secret",
	"password",
	"invite",
]);

const AUTH_PATH_PATTERN = /(?:^|\/)(?:auth|login|register|reset|oauth2|mfa)(?:\/|$|\?)/i;

const fermoVersion = __FERMO_RELEASE__;

let tracker: Tracker | null = null;
let sampledOut = false;
let lastIdentitySignature: string | null = null;

function canInitOpenReplay(): boolean {
	return Boolean(projectKey && ingestPoint);
}

function isAllowedByConsent(): boolean {
	const settings = getLocalSettings();
	return (
		settings.openpanelEnabled !== false &&
		settings.openpanelAnalyticsMode === OpenPanelAnalyticsMode.Default
	);
}

function matchesBaseUrl(input: RequestInfo | URL, baseUrl: string | undefined): boolean {
	if (!baseUrl) return false;
	try {
		const target =
			input instanceof URL
				? input
				: new URL(input instanceof Request ? input.url : input, window.location.href);
		const base = new URL(baseUrl, window.location.href);
		const basePath = base.pathname.replace(/\/+$/, "");
		return (
			target.origin === base.origin &&
			(basePath === "" ||
				target.pathname === basePath ||
				target.pathname.startsWith(basePath + "/"))
		);
	} catch {
		return false;
	}
}

export function sanitizeOpenReplayUrl(url: string): string {
	try {
		const parsed = new URL(url, window.location.href);
		let changed = false;
		for (const key of [...parsed.searchParams.keys()]) {
			if (SENSITIVE_QUERY_PARAMS.has(key.toLowerCase())) {
				parsed.searchParams.set(key, "[REDACTED]");
				changed = true;
			}
		}
		if (!changed) return url;
		return url.startsWith("/") ? parsed.pathname + parsed.search + parsed.hash : parsed.href;
	} catch {
		return url;
	}
}

type NetworkRequestLike = {
	readonly status: number;
	readonly method: string;
	url: string;
	request: {headers: Record<string, string>; body: unknown};
	response: {headers: Record<string, string>; body: unknown};
};

function redactHeaders(headers: Record<string, string> | undefined): Record<string, string> {
	const out: Record<string, string> = {};
	if (!headers) return out;
	for (const [key, value] of Object.entries(headers)) {
		out[key] = SENSITIVE_HEADERS.has(key.toLowerCase()) ? "[REDACTED]" : value;
	}
	return out;
}

export function sanitizeOpenReplayNetworkRequest<T extends NetworkRequestLike>(
	data: T,
	configuredIngestPoint: string | undefined = ingestPoint,
): T | null {
	if (configuredIngestPoint && matchesBaseUrl(data.url, configuredIngestPoint)) {
		return null;
	}
	const sanitizedUrl = sanitizeOpenReplayUrl(data.url);
	let pathname = sanitizedUrl;
	try {
		pathname = new URL(sanitizedUrl, window.location.href).pathname;
	} catch {
		// keep raw string for regex fallback
	}
	const isAuthRequest = AUTH_PATH_PATTERN.test(pathname);
	return {
		...data,
		url: sanitizedUrl,
		request: {
			...data.request,
			headers: redactHeaders(data.request?.headers),
			body: isAuthRequest ? "[REDACTED]" : data.request?.body,
		},
		response: {
			...data.response,
			headers: redactHeaders(data.response?.headers),
			body: isAuthRequest ? "[REDACTED]" : data.response?.body,
		},
	};
}

export function isOpenReplayConfigured(): boolean {
	return canInitOpenReplay();
}

export function getOpenReplaySampleRate(): number {
	return sampleRate;
}

export function isOpenReplayUrl(input: RequestInfo | URL): boolean {
	return matchesBaseUrl(input, ingestPoint);
}

export function initOpenReplay(force = false): Tracker | null {
	if (!canInitOpenReplay() || !isAllowedByConsent()) {
		if (tracker) stopOpenReplay();
		return null;
	}
	if (sampleRate <= 0) {
		return null;
	}
	if (tracker && !force) {
		return tracker;
	}
	if (force && tracker) {
		stopOpenReplay();
	}
	if (!force && sampledOut) {
		return null;
	}
	if (sampleRate < 1 && Math.random() >= sampleRate) {
		sampledOut = true;
		return null;
	}
	sampledOut = false;
	lastIdentitySignature = null;

	const options: Partial<Options> = {
		projectKey: projectKey!,
		ingestPoint: ingestPoint!,
		privateMode: true,
		defaultInputMode: 1,
		obscureInputEmails: true,
		obscureInputNumbers: true,
		obscureTextEmails: true,
		__DISABLE_SECURE_MODE: import.meta.env.DEV,
		urls: {
			urlSanitizer: sanitizeOpenReplayUrl,
		},
		network: {
			capturePayload: false,
			ignoreHeaders: ["authorization", "cookie", "set-cookie", "x-auth-token"],
			sanitizer: (data) => sanitizeOpenReplayNetworkRequest(data),
		},
	};

	const instance = new Tracker(options);
	tracker = instance;

	const settings = getLocalSettings();
	const startMetadata: Record<string, string> = {
		fermo_version: fermoVersion,
		analytics_mode: String(settings.openpanelAnalyticsMode ?? OpenPanelAnalyticsMode.Default),
		app_origin: window.location.origin,
	};

	void instance
		.start({
			metadata: startMetadata,
		})
		.catch(() => {
			if (tracker === instance) {
				tracker = null;
			}
		});

	return instance;
}

function identitySignature(identity: OpenReplayIdentity): string {
	return JSON.stringify([identity.userId, identity.username ?? "", identity.metadata ?? {}]);
}

export function identifyOpenReplay(identity: OpenReplayIdentity): void {
	if (!isAllowedByConsent()) return;
	const instance = initOpenReplay();
	if (!instance) return;
	const signature = identitySignature(identity);
	if (signature === lastIdentitySignature) return;
	lastIdentitySignature = signature;

	instance.setUserID(identity.userId);
	if (identity.username) {
		instance.setMetadata("username", identity.username);
	}
	if (identity.metadata) {
		for (const [key, value] of Object.entries(identity.metadata)) {
			instance.setMetadata(key, value);
		}
	}
}

export function trackOpenReplayEvent(name: string, payload?: Record<string, unknown>): void {
	if (!tracker || !isAllowedByConsent()) return;
	tracker.event(name, payload);
}

export function captureOpenReplayError(error: unknown, metadata?: Record<string, unknown>): void {
	if (!tracker || !isAllowedByConsent()) return;
	if (error instanceof Error) {
		tracker.handleError(error, metadata);
		return;
	}
	tracker.handleError(new Error(String(error)), metadata);
}

export function getOpenReplaySessionUrl(options?: {withCurrentTime?: boolean}): string | undefined {
	if (!tracker) return undefined;
	return tracker.getSessionURL(options);
}

export function stopOpenReplay(): void {
	lastIdentitySignature = null;
	if (!tracker) return;
	try {
		tracker.stop();
	} catch {
		// ignore stop failures during teardown
	}
	tracker = null;
}
