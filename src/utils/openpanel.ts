import {OpenPanel} from "@openpanel/sdk";

import {getLocalSettings, OpenPanelAnalyticsMode} from "./storage/localSettings";

type OpenPanelInstance = InstanceType<typeof OpenPanel>;

type OpenPanelIdentity = {
	profileId: string;
	firstName?: string;
	avatar?: string;
	properties?: Record<string, unknown>;
};

type OpenPanelTrackProps = Record<string, unknown>;

const clientId = import.meta.env.VITE_OP_CLIENT_ID as string | undefined;
const apiUrl = import.meta.env.VITE_OP_API_URL?.replace(/\/+$/, "");
const replaySampleRate = Number(import.meta.env.VITE_OP_REPLAY_SAMPLE_RATE ?? "0");

type OpenpanelApiClient = {
	maxRetries: number;
	initialRetryDelay: number;
	resolveHeaders(): Promise<Record<string, string>>;
};

function parseOpenpanelResponse(text: string): Record<string, unknown> | null {
	try {
		return JSON.parse(text) as Record<string, unknown>;
	} catch {
		return null;
	}
}

function hardenOpenpanelClient(inst: OpenPanelInstance): void {
	const api = inst.api as unknown as OpenpanelApiClient & {
		post(
			url: string,
			body: unknown,
			opts: RequestInit,
			retry: number,
		): Promise<Record<string, unknown> | null>;
	};

	api.post = async (url, body, opts, retry) => {
		try {
			const response = await fetch(url, {
				method: "POST",
				headers: await api.resolveHeaders(),
				body: body ? JSON.stringify(body ?? {}) : undefined,
				keepalive: true,
				...opts,
			});
			if (response.status === 401) return null;
			if (response.status !== 200 && response.status !== 202) {
				throw new Error(`HTTP error! status: ${response.status}`);
			}
			const text = await response.text();
			if (!text) return null;
			return parseOpenpanelResponse(text);
		} catch {
			if (retry < api.maxRetries) {
				const delay = api.initialRetryDelay * 2 ** retry;
				await new Promise((resolve) => setTimeout(resolve, delay));
				return api.post(url, body, opts, retry + 1);
			}
			return null;
		}
	};
}

function safeOpenpanelCall(promise: Promise<unknown> | undefined | void): void {
	void Promise.resolve(promise).catch(() => {});
}

let op: OpenPanelInstance | null = null;
let replaySampled = false;
let sessionOpenTracked = false;
let unloadTrackingInstalled = false;
let lastIdentitySignature: string | null = null;
const fermoVersion = __FERMO_RELEASE__;

function canInitOpenpanel(): boolean {
	return Boolean(clientId && apiUrl);
}

function getTrackingMode() {
	const settings = getLocalSettings();
	if (settings.openpanelEnabled === false) return undefined;
	if (settings.openpanelAnalyticsMode === OpenPanelAnalyticsMode.Disabled) return undefined;
	return settings.openpanelAnalyticsMode;
}

function canTrackFeatureEvents() {
	return getTrackingMode() === OpenPanelAnalyticsMode.Default;
}

function canTrackSessionEvents() {
	return getTrackingMode() !== undefined;
}

export function isOpenpanelConfigured(): boolean {
	return canInitOpenpanel();
}

export function getOpenpanelReplaySampleRate(): number {
	return replaySampleRate;
}

export function initOpenpanel(force = false): OpenPanelInstance | null {
	const settings = getLocalSettings();
	if (
		!canInitOpenpanel() ||
		settings.openpanelEnabled === false ||
		settings.openpanelAnalyticsMode === undefined
	) {
		return null;
	}
	if (op && !force) {
		return op;
	}
	lastIdentitySignature = null;
	replaySampled = Math.random() < replaySampleRate;
	const options = {
		clientId,
		apiUrl,
		replaySampleRate,
		replaySampled,
	} as Record<string, unknown>;
	op = new OpenPanel(options as unknown as ConstructorParameters<typeof OpenPanel>[0]);
	hardenOpenpanelClient(op);
	if (op.setGlobalProperties) {
		op.setGlobalProperties({
			app_origin: window.location.origin,
			replay_sampled: replaySampled,
			analytics_mode: settings.openpanelAnalyticsMode,
			fermo_version: fermoVersion,
		});
	}
	if (!sessionOpenTracked && canTrackSessionEvents()) {
		sessionOpenTracked = true;
		safeOpenpanelCall(
			op.track("session_open", {
				mode: settings.openpanelAnalyticsMode,
			}),
		);
	}
	if (!unloadTrackingInstalled) {
		unloadTrackingInstalled = true;
		window.addEventListener("pagehide", () => {
			if (!op || !canTrackSessionEvents() || !sessionOpenTracked) return;
			sessionOpenTracked = false;
			safeOpenpanelCall(
				op.track("session_close", {
					mode: getTrackingMode(),
				}),
			);
		});
	}
	return op;
}

export function sendOpenpanelAnalytics(event: string, props: OpenPanelTrackProps = {}): void {
	if (!canTrackFeatureEvents()) return;
	const inst = initOpenpanel();
	if (!inst) return;
	safeOpenpanelCall(inst.track(event, props));
}

export function sendOpenpanelSession(event: string, props: OpenPanelTrackProps = {}): void {
	if (!canTrackSessionEvents()) return;
	const inst = initOpenpanel();
	if (!inst) return;
	safeOpenpanelCall(inst.track(event, props));
}

export function sendOpenpanelAnalyticsModeChange(
	from: OpenPanelAnalyticsMode | undefined,
	to: OpenPanelAnalyticsMode,
): void {
	sendOpenpanelSession("analytics_mode_changed", {
		from,
		to,
	});
}

function identitySignature(identity: OpenPanelIdentity): string {
	return JSON.stringify([
		identity.profileId,
		identity.firstName ?? "",
		identity.avatar ?? "",
		identity.properties ?? {},
	]);
}

export function identifyOpenpanel(identity: OpenPanelIdentity): void {
	if (!canTrackFeatureEvents()) return;
	const inst = initOpenpanel();
	if (!inst) return;
	const signature = identitySignature(identity);
	if (signature === lastIdentitySignature) return;
	lastIdentitySignature = signature;
	safeOpenpanelCall(inst.identify(identity));
}

export function isOpenpanelUrl(input: RequestInfo | URL): boolean {
	if (!apiUrl) return false;
	try {
		const target =
			input instanceof URL
				? input
				: new URL(input instanceof Request ? input.url : input, window.location.href);
		const base = new URL(apiUrl, window.location.href);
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

export function clearOpenpanel(): void {
	if (op && canTrackSessionEvents() && sessionOpenTracked) {
		sessionOpenTracked = false;
		safeOpenpanelCall(
			op.track("session_close", {
				mode: getTrackingMode(),
			}),
		);
	}
	sessionOpenTracked = false;
	lastIdentitySignature = null;
	op?.clear?.();
	op = null;
}
