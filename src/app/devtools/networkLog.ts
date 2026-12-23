import {getDeveloperSettings} from "../../utils/storage/devSettings.js";
import {isOpenpanelUrl} from "../../utils/openpanel.js";
import {isOpenReplayUrl} from "../../utils/openreplay.js";

const HTTP_BODY_CAP = 256 * 1024;
const GATEWAY_PAYLOAD_CAP = 64 * 1024;
const ENTRY_CAP = 1000;

export type BodyCapture = {text: string; truncated: boolean};

export type NetworkLogEntry = {
	id: number;
	kind: "http";
	startMs: number;
	durationMs?: number;
	method: string;
	url: string;
	host: string;
	path: string;
	status?: number;
	statusText?: string;
	ok?: boolean;
	error?: string;
	reqHeaders: [string, string][];
	reqBody?: BodyCapture;
	resHeaders: [string, string][];
	resBody?: BodyCapture;
};

export type GatewayLogEntry = {
	id: number;
	kind: "gateway";
	time: number;
	op: number;
	t?: string;
	s?: number;
	payload: BodyCapture;
};

export type LogEntry = NetworkLogEntry | GatewayLogEntry;

function capText(text: string, cap: number): BodyCapture {
	return text.length > cap ? {text: text.slice(0, cap), truncated: true} : {text, truncated: false};
}

class DevJournal {
	entries: LogEntry[] = [];
	private nextId = 1;
	private listeners = new Set<() => void>();

	subscribe(fn: () => void): () => void {
		this.listeners.add(fn);
		return () => this.listeners.delete(fn);
	}

	push(entry: LogEntry): void {
		this.entries.push(entry);
		if (this.entries.length > ENTRY_CAP) {
			this.entries.splice(0, this.entries.length - ENTRY_CAP);
		}
		this.notify();
	}

	clear(): void {
		this.entries = [];
		this.notify();
	}

	notify(): void {
		for (const fn of this.listeners) fn();
	}

	takeId(): number {
		return this.nextId++;
	}
}

export const journal = new DevJournal();

const TEXTUAL = /text|json|javascript|xml|x-www-form-urlencoded|event-stream/;

function headersOf(input: RequestInfo | URL, init?: RequestInit): [string, string][] {
	if (input instanceof Request && input.headers) {
		return [...input.headers.entries()];
	}
	if (init?.headers) {
		return [...new Headers(init.headers).entries()];
	}
	return [];
}

function requestBodyOf(init?: RequestInit): BodyCapture | undefined {
	if (typeof init?.body === "string") return capText(init.body, HTTP_BODY_CAP);
	if (init?.body instanceof URLSearchParams) return capText(init.body.toString(), HTTP_BODY_CAP);
	return undefined;
}

async function readBodyCapped(body: ReadableStream<Uint8Array>): Promise<BodyCapture> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let received = 0;
	let truncated = false;
	for (;;) {
		const {done, value} = await reader.read();
		if (done) break;
		received += value.byteLength;
		if (received <= HTTP_BODY_CAP) {
			text += decoder.decode(value, {stream: true});
		} else {
			truncated = true;
			void reader.cancel().catch(() => {});
			break;
		}
	}
	text += decoder.decode();
	return {text, truncated};
}

export function recordFetch(
	input: RequestInfo | URL,
	init: RequestInit | undefined,
	startMs: number,
	res?: Response,
	error?: unknown,
): void {
	const url = new URL(input instanceof Request ? input.url : input, window.location.href);
	if (isOpenpanelUrl(url) || isOpenReplayUrl(url)) return;
	const entry: NetworkLogEntry = {
		id: journal.takeId(),
		kind: "http",
		startMs,
		durationMs: Math.round(performance.now() - startMs),
		method: (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase(),
		url: url.href,
		host: url.host,
		path: url.pathname + url.search,
		reqHeaders: headersOf(input, init),
		reqBody: requestBodyOf(init),
		resHeaders: [],
	};
	if (res) {
		entry.status = res.status;
		entry.statusText = res.statusText;
		entry.ok = res.ok;
		entry.resHeaders = [...res.headers.entries()];
	} else if (error !== undefined) {
		entry.error = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
	}
	journal.push(entry);

	if (res) {
		const contentType = res.headers.get("content-type") ?? "";
		if (res.body && TEXTUAL.test(contentType)) {
			// clone so the app still gets an untouched body
			const body = res.clone().body;
			if (body) {
				void readBodyCapped(body).then((captured) => {
					entry.resBody = captured;
					journal.notify();
				});
			}
		}
	}
}

export function recordGatewayEvent(temp: {op: number; t?: string; s?: number; d?: unknown}): void {
	let raw: string;
	try {
		raw = JSON.stringify(temp.d ?? temp);
	} catch {
		raw = '"[unserializable gateway payload]"';
	}
	journal.push({
		id: journal.takeId(),
		kind: "gateway",
		time: Date.now(),
		op: temp.op,
		t: temp.t,
		s: temp.s,
		payload: capText(raw, GATEWAY_PAYLOAD_CAP),
	});
}

export function inspectorEnabled(): boolean {
	return getDeveloperSettings().apiInspector;
}
