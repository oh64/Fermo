import {Sentry} from "./sentry.js";

/**
 * client performance reporting
 */

type Agg = {count: number; total_ms: number; max_ms: number};

export interface PerfSnapshot {
	startup?: {ready_ms?: number; gateway_ms?: number};
	navigation?: Record<string, number>;
	web_vitals: Record<string, number>;
	long_tasks: Agg;
	message_render: Agg;
	channel_load: Agg;
	gateway: {heartbeat_rtt_ms?: number; disconnects: number};
	memory?: {used_mb: number; limit_mb: number};
	updated_at?: number;
}

const snapshot: PerfSnapshot = {
	web_vitals: {},
	long_tasks: emptyAgg(),
	message_render: emptyAgg(),
	channel_load: emptyAgg(),
	gateway: {disconnects: 0},
};

function emptyAgg(): Agg {
	return {count: 0, total_ms: 0, max_ms: 0};
}

function addSample(agg: Agg, ms: number): void {
	agg.count++;
	agg.total_ms += ms;
	if (ms > agg.max_ms) agg.max_ms = ms;
}

function round(value: number): number {
	return Math.round(value * 100) / 100;
}

let initialized = false;
let lastPush = 0;
let pushQueued = false;

/** Register the performance observers. */
export function initPerfReporting(): void {
	if (initialized) return;
	initialized = true;

	observe("paint", (entry: PerformanceEntry) => {
		const paint = entry as PerformancePaintTiming;
		if (paint.name === "first-contentful-paint") {
			snapshot.web_vitals.fcp_ms = round(paint.startTime);
			pushContext();
		} else {
			snapshot.web_vitals.fp_ms = round(paint.startTime);
		}
	});

	observe("largest-contentful-paint", (entry: PerformanceEntry) => {
		snapshot.web_vitals.lcp_ms = round((entry as PerformanceEntry & {size: number}).startTime);
	});

	observe("layout-shift", (entry: PerformanceEntry) => {
		const shift = entry as PerformanceEntry & {value: number; hadRecentInput: boolean};
		if (shift.hadRecentInput) return;
		snapshot.web_vitals.cls = round((snapshot.web_vitals.cls ?? 0) + shift.value);
	});

	observe(
		"event",
		(entry: PerformanceEntry) => {
			const duration = (entry as PerformanceEventTiming).duration;
			if (duration > (snapshot.web_vitals.inp_ms ?? 0)) {
				snapshot.web_vitals.inp_ms = round(duration);
			}
		},
		{durationThreshold: 40} as PerformanceObserverInit,
	);

	observe("longtask", (entry: PerformanceEntry) => {
		addSample(snapshot.long_tasks, entry.duration);
		Sentry.addBreadcrumb({
			category: "performance.longtask",
			level: "warning",
			message: `Long task: ${Math.round(entry.duration)}ms`,
			data: {duration_ms: round(entry.duration), start_ms: round(entry.startTime)},
		});
		pushContext();
	});

	observe("navigation", (entry: PerformanceEntry) => {
		const nav = entry as PerformanceNavigationTiming;
		snapshot.navigation = {
			ttfb_ms: round(nav.responseStart),
			dom_interactive_ms: round(nav.domInteractive),
			dom_complete_ms: round(nav.domComplete),
			load_ms: round(nav.loadEventEnd),
			transfer_size_kb: round((nav.transferSize ?? 0) / 1024),
		};
	});

	document.addEventListener(
		"visibilitychange",
		() => {
			if (document.visibilityState === "hidden") {
				snapshot.web_vitals.lcp_frozen_ms = snapshot.web_vitals.lcp_ms ?? 0;
				sampleMemory();
				forcePushContext();
			}
		},
		{passive: true},
	);
}

function observe(
	type: string,
	callback: (entry: PerformanceEntry) => void,
	options?: PerformanceObserverInit,
): void {
	if (typeof PerformanceObserver === "undefined") return;
	try {
		const observer = new PerformanceObserver((list) => {
			for (const entry of list.getEntries()) callback(entry);
		});
		observer.observe({type, buffered: true, ...options});
	} catch {
		// Entry type not supported by this browser
	}
}

function sampleMemory(): void {
	const memory = (
		performance as Performance & {memory?: {usedJSHeapSize: number; jsHeapSizeLimit: number}}
	).memory;
	if (!memory) return;
	snapshot.memory = {
		used_mb: round(memory.usedJSHeapSize / 1048576),
		limit_mb: round(memory.jsHeapSizeLimit / 1048576),
	};
}

function pushContext(): void {
	if (!initialized) return;
	const now = Date.now();
	if (now - lastPush < 5000) {
		if (pushQueued) return;
		pushQueued = true;
		setTimeout(
			() => {
				pushQueued = false;
				forcePushContext();
			},
			5000 - (now - lastPush),
		);
		return;
	}
	forcePushContext();
}

function forcePushContext(): void {
	lastPush = Date.now();
	sampleMemory();
	snapshot.updated_at = lastPush;
	Sentry.setContext("fermo_perf", JSON.parse(JSON.stringify(snapshot)));
}

export function getPerfSnapshot(): PerfSnapshot {
	return snapshot;
}

/** Report how long it took from startup until the client became usable. */
export function recordStartup(kind: "gateway" | "ready", ms: number): void {
	snapshot.startup ??= {};
	if (kind === "gateway") {
		snapshot.startup.gateway_ms = Math.round(ms);
	} else {
		snapshot.startup.ready_ms = Math.round(ms);
	}
	forcePushContext();
}

/** Report how long rendering a single message took. */
export function recordMessageRender(ms: number): void {
	addSample(snapshot.message_render, ms);
}

/** Report how long loading (the messages of) a channel took. */
export function recordChannelLoad(ms: number): void {
	addSample(snapshot.channel_load, ms);
	pushContext();
}

/** Report the gateway heartbeat round trip time. */
export function recordGatewayRtt(ms: number): void {
	snapshot.gateway.heartbeat_rtt_ms = Math.round(ms);
}

/** Report that the gateway connection dropped! */
export function recordGatewayDisconnect(): void {
	snapshot.gateway.disconnects++;
	pushContext();
}

export function traceSpan<T>(name: string, op: string, fn: () => T): T {
	return Sentry.startSpan({name, op}, fn);
}
