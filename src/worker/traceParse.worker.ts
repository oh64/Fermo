import {
	computeHotspots,
	computeStats,
	extractTraceArray,
	findInTrace,
	flattenSubtree,
	navigate,
	pairCalls,
	toNodeDesc,
	type FromWorker,
	type Hotspot,
	type ToWorker,
	type trace,
} from "./traceParseProtocol.js";

const SUBTREE_CAP = 8 * 1024 * 1024;
const HOTSPOT_LIMIT = 500;

let entries: trace[] | undefined;
let hotspots: Hotspot[] | undefined;

function post(message: FromWorker): void {
	self.postMessage(message);
}

async function readStream(file: File, id: number): Promise<string> {
	const total = file.size;
	let loaded = 0;
	let lastProgress = 0;
	const reader = file.stream().getReader();
	const decoder = new TextDecoder();
	let text = "";
	for (;;) {
		const {done, value} = await reader.read();
		if (done) break;
		loaded += value.byteLength;
		text += decoder.decode(value, {stream: true});
		if (loaded - lastProgress >= 1024 * 1024 || loaded === total) {
			lastProgress = loaded;
			post({type: "progress", id, loaded, total});
		}
	}
	text += decoder.decode();
	return text;
}

function loadParsed(text: string, bytes: number, id: number): void {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch (e) {
		post({type: "error", id, message: `invalid JSON: ${e instanceof Error ? e.message : e}`});
		return;
	}
	const result = extractTraceArray(json);
	if (!result.ok) {
		post({type: "error", id, message: `not a recognizable trace — ${result.error}`});
		return;
	}
	entries = result.entries;
	hotspots = computeHotspots(entries, HOTSPOT_LIMIT);
	const stats = computeStats(entries, bytes);
	post({
		type: "loaded",
		id,
		stats,
		roots: entries.map(([name, val], i) => toNodeDesc(name, val, i)),
	});
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
	const msg = event.data;
	try {
		switch (msg.type) {
			case "loadFile": {
				void readStream(msg.file, msg.id)
					.then((text) => loadParsed(text, msg.file.size, msg.id))
					.catch((e) => {
						post({
							type: "error",
							id: msg.id,
							message: `failed to read file: ${e instanceof Error ? e.message : e}`,
						});
					});
				break;
			}
			case "loadText": {
				loadParsed(msg.text, msg.bytes ?? msg.text.length, msg.id);
				break;
			}
			case "children": {
				const node = entries ? navigate(entries, msg.path) : undefined;
				if (!node) {
					post({type: "error", id: msg.id, message: "path not found"});
					break;
				}
				const pairs = pairCalls(node[1].calls);
				const slice = pairs.slice(msg.offset, msg.offset + msg.limit);
				post({
					type: "children",
					id: msg.id,
					path: msg.path,
					offset: msg.offset,
					nodes: slice.map((pair, i) => toNodeDesc(pair.name, pair.val, msg.offset + i)),
					total: pairs.length,
				});
				break;
			}
			case "hotspots": {
				const list = hotspots ?? [];
				post({
					type: "hotspots",
					id: msg.id,
					items: list.slice(msg.offset, msg.offset + msg.limit),
					total: list.length,
				});
				break;
			}
			case "find": {
				if (!entries) {
					post({type: "error", id: msg.id, message: "no trace loaded"});
					break;
				}
				const result = findInTrace(entries, msg.query, msg.after);
				post({type: "find", id: msg.id, ...result});
				break;
			}
			case "subtree": {
				if (!entries) {
					post({type: "error", id: msg.id, message: "no trace loaded"});
					break;
				}
				const flat = flattenSubtree(entries, msg.path, msg.maxNodes);
				post({type: "subtree", id: msg.id, ...flat});
				break;
			}
			case "subtreeJson": {
				const node = entries ? navigate(entries, msg.path) : undefined;
				if (!node) {
					post({type: "error", id: msg.id, message: "path not found"});
					break;
				}
				let text = JSON.stringify(node, null, 2) ?? "";
				let truncated = false;
				const cap = Math.min(msg.maxChars ?? SUBTREE_CAP, SUBTREE_CAP);
				if (text.length > cap) {
					text = text.slice(0, cap);
					truncated = true;
				}
				post({type: "subtreeJson", id: msg.id, text, truncated});
				break;
			}
		}
	} catch (e) {
		post({type: "error", id: msg.id, message: e instanceof Error ? e.message : String(e)});
	}
};
