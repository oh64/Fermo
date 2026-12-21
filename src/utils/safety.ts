/**
 * Authors: oh64
 * Helpers for handling data we do not control
 */

/** Schemes a link is allowed to point at. */
const LINK_SCHEMES = new Set(["http:", "https:", "mailto:"]);
/** Schemes that may be loaded as a subresource or put in an href. */
const HTTP_SCHEMES = new Set(["http:", "https:"]);
/** Schemes used for WebSocket gateway connections. */
const WS_SCHEMES = new Set(["ws:", "wss:"]);

function parseWithScheme(url: string, schemes: Set<string>): URL | null {
	if (!url || !URL.canParse(url)) return null;
	const parsed = new URL(url);
	return schemes.has(parsed.protocol) ? parsed : null;
}

/**
 * Parse a url that is about to become a link or be passed to window.open
 */
export function parseLinkUrl(url: string | undefined): URL | null {
	if (!url) return null;
	return parseWithScheme(url, LINK_SCHEMES);
}

/**
 * Parse a url that is about to be loaded by the browser or set as an href
 */
export function parseHttpUrl(url: string | undefined): URL | null {
	if (!url) return null;
	return parseWithScheme(url, HTTP_SCHEMES);
}

/** Parse a WebSocket gateway url (ws: or wss:) */
export function parseWsUrl(url: string | undefined): URL | null {
	if (!url) return null;
	return parseWithScheme(url, WS_SCHEMES);
}

/** True if the url is a well formed http(s) url */
export function isHttpUrl(url: string | undefined): boolean {
	return parseHttpUrl(url) !== null;
}

/**
 * True if the url may be put in an href for viewing or downloading
 */
export function isViewableUrl(url: string | undefined): boolean {
	if (!url) return false;
	return parseHttpUrl(url) !== null || url.startsWith("blob:");
}

/** True if url's origin matches the origin of any of the given base urls */
export function originMatches(url: URL, bases: (string | undefined)[]): boolean {
	for (const base of bases) {
		if (!base) continue;
		try {
			if (new URL(base).origin === url.origin) return true;
		} catch {
			// malformed base, skip it
		}
	}
	return false;
}

const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);
export function isUnsafeJsonKey(key: string): boolean {
	return UNSAFE_KEYS.has(key);
}

const TEMPLATE_CODE = /^[A-Za-z0-9_-]{1,128}$/;
export function isValidTemplateCode(code: string | undefined | null): boolean {
	if (!code) return false;
	const bare = code.startsWith("discord:") ? code.slice("discord:".length) : code;
	return TEMPLATE_CODE.test(bare);
}

export function isAssignableJsonKey(target: object, key: string): boolean {
	let proto: object | null = Object.getPrototypeOf(target);
	while (proto && proto !== Object.prototype) {
		if (Object.prototype.hasOwnProperty.call(proto, key)) return false;
		proto = Object.getPrototypeOf(proto);
	}
	return true;
}

export function clampHeartbeatInterval(value: unknown, fallback = 30000): number {
	const ms = Number(value);
	if (!Number.isFinite(ms)) return fallback;
	return Math.min(120000, Math.max(5000, ms));
}

export function hasOwnKey(obj: object, key: string | number | symbol): boolean {
	return Object.prototype.hasOwnProperty.call(obj, key);
}

export function ownGet(obj: object, key: string | number | symbol): any {
	if (!hasOwnKey(obj, key)) return undefined;
	return (obj as {[key: string | symbol]: unknown})[key as any];
}

export function ownSet(obj: object, key: string | number | symbol, value: unknown): boolean {
	if (typeof key === "string" && isUnsafeJsonKey(key)) return false;
	(obj as {[key: string | symbol]: unknown})[key as any] = value;
	return true;
}

export function ownSlot(obj: object, key: string | number | symbol): any {
	if (!hasOwnKey(obj, key)) {
		if (!ownSet(obj, key, {})) return {};
	}
	return ownGet(obj, key);
}

/** A random base32 string */
export function randomBase32(length: number): string {
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
	const bytes = crypto.getRandomValues(new Uint8Array(length));
	let out = "";
	for (const byte of bytes) {
		out += alphabet[byte % 32];
	}
	return out;
}
