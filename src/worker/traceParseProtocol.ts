export type traceObj = {
	micros: number;
	calls?: (string | traceObj)[];
};
export type trace = [string, traceObj];

export type NodeDesc = {
	name: string;
	micros: number;
	selfMicros: number;
	index: number;
	hasCalls: boolean;
};

export type TraceStats = {
	bytes: number;
	entries: number;
	totalMicros: number;
	nodeCount: number;
	maxDepth: number;
};

export type Hotspot = {
	name: string;
	micros: number;
	selfMicros: number;
	depth: number;
	path: number[];
	chain: string[];
};

export type FlatNode = {
	path: number[];
	name: string;
	micros: number;
	selfMicros: number;
	depth: number;
	index: number;
	hasCalls: boolean;
};

export type ToWorker =
	| {type: "loadFile"; id: number; file: File}
	| {type: "loadText"; id: number; text: string; bytes?: number}
	| {type: "children"; id: number; path: number[]; offset: number; limit: number}
	| {type: "subtreeJson"; id: number; path: number[]; maxChars?: number}
	| {type: "hotspots"; id: number; offset: number; limit: number}
	| {type: "find"; id: number; query: string; after?: number[]}
	| {type: "subtree"; id: number; path: number[]; maxNodes: number};

export type FromWorker =
	| {type: "progress"; id: number; loaded: number; total: number}
	| {type: "loaded"; id: number; stats: TraceStats; roots: NodeDesc[]}
	| {type: "children"; id: number; path: number[]; offset: number; nodes: NodeDesc[]; total: number}
	| {type: "subtreeJson"; id: number; text: string; truncated: boolean}
	| {type: "hotspots"; id: number; items: Hotspot[]; total: number}
	| {
			type: "find";
			id: number;
			match: {name: string; path: number[]} | null;
			seen: number;
			total: number;
	  }
	| {type: "subtree"; id: number; nodes: FlatNode[]; truncated: boolean}
	| {type: "error"; id: number; message: string};

export type ExtractResult = {ok: true; entries: trace[]} | {ok: false; error: string};

const MICRO_KEYS = [
	"micros",
	"microseconds",
	"durationMicros",
	"duration_us",
	"durationUs",
	"elapsed_us",
	"elapsedUs",
	"us",
];
const MILLI_KEYS = ["ms", "durationMs", "duration_ms", "elapsedMs", "elapsed_ms", "timeMs"];
const GENERIC_TIME_KEYS = ["duration", "elapsed", "time", "elapsedTime", "total"];
const NAME_KEYS = [
	"name",
	"label",
	"title",
	"spanName",
	"span_name",
	"span",
	"op",
	"event",
	"description",
];
const CHILD_KEYS = [
	"calls",
	"children",
	"spans",
	"subtasks",
	"subSpans",
	"items",
	"tasks",
	"frames",
	"nested",
];
const ENVELOPE_KEYS = ["_trace", "traces", "entries", "roots", "spans"];

function isPlainObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function findNumber(obj: Record<string, unknown>, keys: string[]): number | undefined {
	for (const key of keys) {
		const value = obj[key];
		if (typeof value === "number" && Number.isFinite(value)) return value;
	}
	return undefined;
}

function findString(obj: Record<string, unknown>, keys: string[]): string | undefined {
	for (const key of keys) {
		const value = obj[key];
		if (typeof value === "string") return value;
	}
	return undefined;
}

function findArray(obj: Record<string, unknown>, keys: string[]): unknown[] | undefined {
	for (const key of keys) {
		const value = obj[key];
		if (Array.isArray(value)) return value;
	}
	return undefined;
}

function timingOf(obj: Record<string, unknown>): number | undefined {
	const micros = findNumber(obj, MICRO_KEYS);
	if (micros !== undefined) return micros;
	const millis = findNumber(obj, MILLI_KEYS);
	if (millis !== undefined) return millis * 1000;
	return findNumber(obj, GENERIC_TIME_KEYS);
}

function isTuple(value: unknown): value is [string, Record<string, unknown>] {
	return Array.isArray(value) && typeof value[0] === "string" && isPlainObject(value[1]);
}

function isCanonicalNode(value: unknown): value is traceObj {
	if (!isPlainObject(value)) return false;
	if (typeof value.micros !== "number") return false;
	for (const key of Object.keys(value)) {
		if (key !== "micros" && key !== "calls") return false;
	}
	if (value.calls === undefined) return true;
	if (!Array.isArray(value.calls)) return false;
	for (const call of value.calls) {
		if (typeof call === "string") continue;
		if (!isCanonicalNode(call)) return false;
	}
	return true;
}

function normalizeObj(obj: Record<string, unknown>): traceObj | undefined {
	if (isCanonicalNode(obj)) return obj;
	const micros = timingOf(obj);
	if (micros === undefined) return undefined;
	const out: traceObj = {micros};
	const children = findArray(obj, CHILD_KEYS);
	if (children?.length) {
		const calls: (string | traceObj)[] = [];
		for (const child of children) {
			if (typeof child === "string") {
				calls.push(child);
				continue;
			}
			const normalized = normalizeValue(child);
			if (!normalized) continue;
			if (isPlainObject(child) && findString(child, NAME_KEYS)) {
				calls.push(normalized[0], normalized[1]);
			} else {
				calls.push(normalized[1]);
			}
		}
		if (calls.length) out.calls = calls;
	}
	return out;
}

function normalizeValue(value: unknown): trace | undefined {
	if (isTuple(value)) {
		const obj = normalizeObj(value[1]);
		return obj ? [value[0], obj] : undefined;
	}
	if (isPlainObject(value)) {
		const obj = normalizeObj(value);
		return obj ? [findString(value, NAME_KEYS) ?? "unnamed", obj] : undefined;
	}
	return undefined;
}

function findNodeList(json: unknown): unknown[] | undefined {
	if (Array.isArray(json)) {
		if (isTuple(json)) return undefined;
		return json;
	}
	if (isPlainObject(json)) {
		return (
			findArray(json, ENVELOPE_KEYS) ??
			(isPlainObject(json.d) ? findArray(json.d, ENVELOPE_KEYS) : undefined)
		);
	}
	return undefined;
}

export function extractTraceArray(json: unknown): ExtractResult {
	let candidates: unknown[];
	if (isTuple(json)) {
		candidates = [json];
	} else if (isPlainObject(json) && timingOf(json) !== undefined) {
		candidates = [json];
	} else {
		const list = findNodeList(json);
		if (!list) {
			return {
				ok: false,
				error:
					"no trace nodes found (expected a node, an array of nodes, or a container with a trace list)",
			};
		}
		candidates = list;
	}

	const entries: trace[] = [];
	for (const candidate of candidates) {
		const normalized = normalizeValue(candidate);
		if (normalized) entries.push(normalized);
	}
	if (!entries.length) {
		return {ok: false, error: "no recognizable trace nodes in the payload"};
	}
	return {ok: true, entries};
}

function isTimingObj(value: unknown): value is traceObj {
	return (
		typeof value === "object" && value !== null && typeof (value as traceObj).micros === "number"
	);
}

export function pairCalls(calls: readonly (string | traceObj)[] | undefined): {
	name: string;
	val: traceObj;
}[] {
	const pairs: {name: string; val: traceObj}[] = [];
	if (!calls) return pairs;
	let pending: string | undefined;
	for (const call of calls) {
		if (typeof call === "string") {
			pending = call;
			continue;
		}
		if (isTimingObj(call)) {
			pairs.push({name: pending ?? "?", val: call});
			pending = undefined;
		}
	}
	return pairs;
}

export function navigate(entries: trace[], path: readonly number[]): trace | undefined {
	if (path.length === 0) return undefined;
	let node = entries[path[0]];
	if (!node) return undefined;
	for (let i = 1; i < path.length; i++) {
		const pairs = pairCalls(node[1].calls);
		const next = pairs[path[i]];
		if (!next) return undefined;
		node = [next.name, next.val];
	}
	return node;
}

export function computeStats(entries: trace[], bytes: number): TraceStats {
	let totalMicros = 0;
	let nodeCount = 0;
	let maxDepth = 0;
	const visit = (node: traceObj, depth: number) => {
		nodeCount++;
		if (depth > maxDepth) maxDepth = depth;
		for (const child of pairCalls(node.calls)) visit(child.val, depth + 1);
	};
	for (const entry of entries) {
		totalMicros += entry[1].micros;
		visit(entry[1], 1);
	}
	return {bytes, entries: entries.length, totalMicros, nodeCount, maxDepth};
}

export function selfMicrosOf(node: traceObj): number {
	let children = 0;
	for (const child of pairCalls(node.calls)) children += child.val.micros;
	return Math.max(0, node.micros - children);
}

export function toNodeDesc(name: string, val: traceObj, index: number): NodeDesc {
	return {
		name,
		micros: val.micros,
		selfMicros: selfMicrosOf(val),
		index,
		hasCalls: !!(val.calls && val.calls.length > 0),
	};
}

export function computeHotspots(entries: trace[], limit: number): Hotspot[] {
	const top: Hotspot[] = [];
	let min = 0;
	const stack: string[] = [];
	const pathStack: number[] = [];
	const consider = (name: string, node: traceObj, depth: number) => {
		const self = selfMicrosOf(node);
		if (top.length < limit) {
			top.push({
				name,
				micros: node.micros,
				selfMicros: self,
				depth,
				path: [...pathStack],
				chain: [...stack, name],
			});
			if (top.length === limit) min = Math.min(...top.map((h) => h.selfMicros));
			return;
		}
		if (self <= min) return;
		let worst = 0;
		for (let i = 1; i < top.length; i++) {
			if (top[i].selfMicros < top[worst].selfMicros) worst = i;
		}
		top[worst] = {
			name,
			micros: node.micros,
			selfMicros: self,
			depth,
			path: [...pathStack],
			chain: [...stack, name],
		};
		min = Infinity;
		for (const hotspot of top) {
			if (hotspot.selfMicros < min) min = hotspot.selfMicros;
		}
	};
	const visit = (name: string, node: traceObj, depth: number) => {
		consider(name, node, depth);
		stack.push(name);
		const pairs = pairCalls(node.calls);
		for (let i = 0; i < pairs.length; i++) {
			pathStack.push(i);
			visit(pairs[i].name, pairs[i].val, depth + 1);
			pathStack.pop();
		}
		stack.pop();
	};
	for (let i = 0; i < entries.length; i++) {
		pathStack.push(i);
		visit(entries[i][0], entries[i][1], 1);
		pathStack.pop();
	}
	top.sort((a, b) => b.selfMicros - a.selfMicros);
	return top;
}

function isPrefix(prefix: readonly number[], path: readonly number[]): boolean {
	if (prefix.length > path.length) return false;
	for (let i = 0; i < prefix.length; i++) {
		if (prefix[i] !== path[i]) return false;
	}
	return true;
}

export type FindResult = {
	match: {name: string; path: number[]} | null;
	seen: number;
	total: number;
};

export function findInTrace(entries: trace[], query: string, after?: number[]): FindResult {
	const needle = query.toLowerCase();
	let total = 0;
	let first: {name: string; path: number[]} | null = null;
	let afterMatch: {name: string; path: number[]} | null = null;
	let seenForAfter = 0;
	const hasAfter = !!after && entries.length > 0 && !!navigate(entries, after);
	let afterDone = !hasAfter;
	const visit = (name: string, node: traceObj, path: number[]) => {
		if (name.toLowerCase().includes(needle)) {
			total++;
			if (!first) first = {name, path};
			if (afterDone && !afterMatch) {
				afterMatch = {name, path};
				seenForAfter = total;
			}
		}
		const pairs = pairCalls(node.calls);
		for (let i = 0; i < pairs.length; i++) {
			visit(pairs[i].name, pairs[i].val, [...path, i]);
		}
		if (hasAfter && after && isPrefix(path, after) && path.length === after.length) {
			afterDone = true;
		}
	};
	for (let i = 0; i < entries.length; i++) visit(entries[i][0], entries[i][1], [i]);
	if (afterMatch) return {match: afterMatch, seen: seenForAfter, total};
	if (total > 0 && first) return {match: first, seen: 1, total};
	return {match: null, seen: 0, total};
}

export function flattenSubtree(
	entries: trace[],
	startPath: readonly number[],
	maxNodes: number,
): {nodes: FlatNode[]; truncated: boolean} {
	const start = navigate(entries, startPath);
	if (!start) return {nodes: [], truncated: false};
	const nodes: FlatNode[] = [];
	type Item = {path: number[]; name: string; node: traceObj; depth: number};
	const queue: Item[] = [{path: [...startPath], name: start[0], node: start[1], depth: 0}];
	let head = 0;
	let truncated = false;
	while (head < queue.length) {
		if (nodes.length >= maxNodes) {
			truncated = true;
			break;
		}
		const item = queue[head++];
		const index = item.path.length > 0 ? item.path[item.path.length - 1] : 0;
		nodes.push({
			path: item.path,
			name: item.name,
			micros: item.node.micros,
			selfMicros: selfMicrosOf(item.node),
			depth: item.depth,
			index,
			hasCalls: !!(item.node.calls && item.node.calls.length > 0),
		});
		const pairs = pairCalls(item.node.calls);
		for (let i = 0; i < pairs.length; i++) {
			queue.push({
				path: [...item.path, i],
				name: pairs[i].name,
				node: pairs[i].val,
				depth: item.depth + 1,
			});
		}
	}
	if (head < queue.length) truncated = true;
	return {nodes, truncated};
}
