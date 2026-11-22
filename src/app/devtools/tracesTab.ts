import {I18n} from "../../i18n.js";
import {PopUp} from "../settings.js";
import {copyText} from "../../utils/clipboard.js";
import type {Localuser} from "../localuser.js";
import {attachDelegatedHover, hideTip, showTipAt} from "./hoverTip.js";
import type {
	FlatNode,
	FromWorker,
	Hotspot,
	NodeDesc,
	ToWorker,
	TraceStats,
} from "../../worker/traceParseProtocol.js";

const CHILD_FETCH = 10000;
const FLAME_MAX = 50000;
const FLAME_CACHE_MAX = 12;
const BAR_COLORS = ["red", "orange", "yellow", "lime", "blue", "indigo", "violet"];
const FLAME_HUES = [210, 25, 150, 275, 330, 45, 185, 300];
const ROW_H = 17;

type Pending = {
	resolve: (msg: FromWorker) => void;
	onProgress?: (loaded: number, total: number) => void;
};

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type RequestMsg = DistributiveOmit<ToWorker, "id">;

type View = "tree" | "flame" | "hotspots";
type SortMode = "natural" | "duration";

type SharedTraceState = {
	worker: Worker | undefined;
	nextId: number;
	pending: Map<number, Pending>;
	stats: TraceStats | undefined;
	roots: NodeDesc[];
	source: "live" | "file";
	loaded: boolean;
};

const shared: SharedTraceState = {
	worker: undefined,
	nextId: 1,
	pending: new Map(),
	stats: undefined,
	roots: [],
	source: "file",
	loaded: false,
};

function resetWorker(): Worker {
	shared.worker?.terminate();
	shared.pending = new Map();
	const worker = new Worker(new URL("../../worker/traceParse.worker.ts", import.meta.url), {
		type: "module",
	});
	worker.onmessage = (event: MessageEvent<FromWorker>) => {
		const msg = event.data;
		const waiter = shared.pending.get(msg.id);
		if (!waiter) return;
		if (msg.type === "progress") {
			waiter.onProgress?.(msg.loaded, msg.total);
			return;
		}
		shared.pending.delete(msg.id);
		waiter.resolve(msg);
	};
	shared.worker = worker;
	return worker;
}

function request(
	msg: RequestMsg,
	onProgress?: (loaded: number, total: number) => void,
): Promise<FromWorker> {
	const worker = shared.worker ?? resetWorker();
	const id = shared.nextId++;
	const full = {...msg, id} as ToWorker;
	return new Promise((resolve) => {
		shared.pending.set(id, {resolve, onProgress});
		worker.postMessage(full);
	});
}

function fmtTime(micros: number): string {
	if (micros < 1000) return `${Math.round(micros)}µs`;
	if (micros < 1_000_000) return `${(micros / 1000).toFixed(micros < 10_000 ? 2 : 1)}ms`;
	if (micros < 60_000_000) return `${(micros / 1_000_000).toFixed(2)}s`;
	return `${(micros / 60_000_000).toFixed(1)}min`;
}

function pctOf(part: number, whole: number): string {
	if (whole <= 0) return "0";
	const value = (part / whole) * 100;
	return value >= 100 ? "100" : value.toFixed(1);
}

function fmtBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function el(tag: string, className?: string, text?: string): HTMLElement {
	const div = document.createElement(tag);
	if (className) div.className = className;
	if (text !== undefined) div.textContent = text;
	return div;
}

function tipify(elm: HTMLElement, text: string): void {
	elm.dataset.hover = text;
}

export function renderTracesTab(localuser: Localuser | undefined): {
	element: HTMLElement;
	destroy: () => void;
} {
	let view: View = "tree";
	let sort: SortMode = "natural";
	let threshold = 0;
	let rootIndex = 0;
	let currentMatch: number[] | undefined;
	const expandedPaths = new Set<string>();
	const expanders = new Map<string, () => Promise<void>>();
	let zoomPath: number[] = [];
	let zoomNames: string[] = [];
	const flameCache = new Map<string, {nodes: FlatNode[]; truncated: boolean}>();
	let hotspotsCache: Hotspot[] | undefined;
	let hotspotsTotal = 0;
	let lastLiveCount = -1;
	let liveTimer = 0;
	let unbindHover: (() => void) | undefined;
	let resizeObserver: ResizeObserver | undefined;
	let flameLayout:
		| {levels: {x: number; w: number; rec: FlatNode}[][]; maxDepth: number}
		| undefined;
	let resizeRaf = 0;

	const root = el("div", "devTraceRoot");

	const toolbar = el("div", "devTraceToolbar");
	toolbar.append(el("span", "devTraceSourceLabel", I18n.devTools.source()));
	const sources = el("div", "devTraceSources");
	const btnFile = el("button", "devTraceSourceBtn", I18n.devTools.fileSource());
	const btnLive = localuser
		? el("button", "devTraceSourceBtn", I18n.devTools.liveSource())
		: undefined;
	tipify(btnFile, I18n.devTools.tipSourceFile());
	if (btnLive) tipify(btnLive, I18n.devTools.tipSourceLive());
	sources.append(btnFile, ...(btnLive ? [btnLive] : []));

	const importButton = el("button", "devTraceImport", I18n.devTools.loadFile());
	tipify(importButton, I18n.devTools.tipImport());
	const fileInput = document.createElement("input");
	fileInput.type = "file";
	fileInput.accept = ".json,application/json";
	fileInput.hidden = true;
	fileInput.onchange = () => {
		const file = fileInput.files?.[0];
		if (file) loadFile(file);
		fileInput.value = "";
	};
	importButton.onclick = () => fileInput.click();

	const rootSelect = document.createElement("select");
	rootSelect.hidden = true;
	rootSelect.onchange = () => {
		rootIndex = rootSelect.selectedIndex;
		resetTraceState();
		rerenderView();
	};

	const copyButton = el("button", "devTraceCopy", I18n.devTools.copyJson()) as HTMLButtonElement;
	tipify(copyButton, I18n.devTools.tipCopy());
	copyButton.onclick = () => {
		void request({type: "subtreeJson", path: [rootIndex]}).then((msg) => {
			if (msg.type !== "subtreeJson") return;
			void copyText(msg.text).then(() => {
				copyButton.textContent = I18n.devTools.copied();
				window.setTimeout(() => (copyButton.textContent = I18n.devTools.copyJson()), 1500);
			});
		});
	};

	toolbar.append(sources, importButton, rootSelect, copyButton);

	const viewbar = el("div", "devTraceViewbar");
	const viewButtons = new Map<View, HTMLElement>();
	for (const [which, label, tip] of [
		["tree", I18n.devTools.viewTree(), I18n.devTools.tipViewTree()],
		["flame", I18n.devTools.viewFlame(), I18n.devTools.tipViewFlame()],
		["hotspots", I18n.devTools.viewHotspots(), I18n.devTools.tipViewHotspots()],
	] as [View, string, string][]) {
		const button = el("button", "devTraceViewBtn", label);
		tipify(button, tip);
		button.onclick = () => setView(which);
		viewbar.append(button);
		viewButtons.set(which, button);
	}

	const controls = el("div", "devTraceControls");

	const treeControls = el("div", "devTraceControlGroup");
	const sortLabel = el("span", "devTraceControlLabel", I18n.devTools.sortLabel());
	tipify(sortLabel, I18n.devTools.tipSort());
	const sortSelect = document.createElement("select");
	for (const [value, label] of [
		["natural", I18n.devTools.sortNatural()],
		["duration", I18n.devTools.sortDuration()],
	] as [SortMode, string][]) {
		const option = document.createElement("option");
		option.value = value;
		option.textContent = label;
		sortSelect.append(option);
	}
	sortSelect.onchange = () => {
		sort = sortSelect.value as SortMode;
		rerenderTree();
	};

	const thresholdLabel = el("span", "devTraceControlLabel", I18n.devTools.threshold());
	tipify(thresholdLabel, I18n.devTools.tipThreshold());
	const thresholdInput = document.createElement("input");
	thresholdInput.type = "number";
	thresholdInput.min = "0";
	thresholdInput.max = "99";
	thresholdInput.step = "1";
	thresholdInput.value = "0";
	thresholdInput.classList.add("devTraceThreshold");
	thresholdInput.oninput = () => {
		const value = Number(thresholdInput.value);
		threshold = Number.isFinite(value) ? Math.min(99, Math.max(0, value)) : 0;
		rerenderTree();
	};

	const searchInput = document.createElement("input");
	searchInput.type = "search";
	searchInput.placeholder = I18n.devTools.search();
	searchInput.classList.add("devTraceSearch");
	tipify(searchInput, I18n.devTools.tipSearch());
	const findButton = el("button", "devTraceFind", I18n.devTools.find());
	const matchLabel = el("span", "devTraceMatches");
	const doFind = () => {
		const query = searchInput.value.trim();
		if (!query) return;
		void request({type: "find", query, after: currentMatch}).then((msg) => {
			if (msg.type === "error") {
				handleError(msg.message);
				return;
			}
			if (msg.type !== "find") return;
			if (!msg.match) {
				currentMatch = undefined;
				matchLabel.textContent = I18n.devTools.searchNone();
				return;
			}
			currentMatch = msg.match.path;
			matchLabel.textContent = I18n.devTools.matches(msg.seen + "", msg.total + "");
			void revealPath(msg.match.path);
		});
	};
	findButton.onclick = doFind;
	searchInput.onkeydown = (event) => {
		if (event.key === "Enter") doFind();
	};

	treeControls.append(
		sortLabel,
		sortSelect,
		thresholdLabel,
		thresholdInput,
		searchInput,
		findButton,
		matchLabel,
	);

	const flameControls = el("div", "devTraceControlGroup");
	const zoomOutButton = el(
		"button",
		"devTraceBtn",
		I18n.devTools.zoomOut(),
	) as HTMLButtonElement;
	tipify(zoomOutButton, I18n.devTools.tipZoomOut());
	zoomOutButton.disabled = true;
	zoomOutButton.onclick = () => {
		if (zoomPath.length > 1) {
			zoomPath = zoomPath.slice(0, -1);
			zoomNames.pop();
			void renderFlame();
		}
	};
	const resetZoomButton = el(
		"button",
		"devTraceBtn",
		I18n.devTools.zoomRoot(),
	) as HTMLButtonElement;
	tipify(resetZoomButton, I18n.devTools.tipZoomRoot());
	resetZoomButton.disabled = true;
	resetZoomButton.onclick = () => {
		zoomPath = [];
		zoomNames = [];
		void renderFlame();
	};
	const crumb = el("span", "devTraceCrumb");
	flameControls.append(zoomOutButton, resetZoomButton, crumb);

	const hotControls = el("div", "devTraceControlGroup");
	const hotCount = el("span", "devTraceMatches");
	hotControls.append(hotCount);

	controls.append(treeControls, flameControls, hotControls);

	const statsBar = el("div", "devTraceStats");
	const dropZone = el("div", "devTraceDrop", I18n.devTools.dropTrace());
	tipify(dropZone, I18n.devTools.tipImport());
	dropZone.onclick = () => fileInput.click();
	const progress = el("div", "devTraceProgress");
	progress.hidden = true;

	const treeWrap = el("div", "devTreeWrap");
	const flameWrap = el("div", "devFlameWrap");
	const canvas = document.createElement("canvas");
	flameWrap.append(canvas);
	const flameNote = el("div", "devFlameNote");
	flameNote.hidden = true;
	const hotspotsWrap = el("div", "devHotspotsWrap");

	root.append(
		toolbar,
		viewbar,
		controls,
		statsBar,
		dropZone,
		progress,
		treeWrap,
		flameWrap,
		flameNote,
		hotspotsWrap,
		fileInput,
	);

	function showLoading(show: boolean, text?: string): void {
		progress.hidden = !show;
		if (text !== undefined) progress.textContent = text;
	}

	function handleError(message: string): void {
		showLoading(false);
		new PopUp(I18n.devTools.importFailed(message)).show();
	}

	function applyStats(parseMs?: number): void {
		statsBar.innerHTML = "";
		const stats = shared.stats;
		if (!stats) return;
		const chips: [string, string][] = [
			[fmtBytes(stats.bytes), I18n.devTools.tipStatsBytes()],
			[I18n.devTools.entries(stats.entries + ""), I18n.devTools.tipStatsEntries()],
			[I18n.devTools.totalMs(fmtTime(stats.totalMicros)), I18n.devTools.tipStatsTotal()],
			[I18n.devTools.nodes(stats.nodeCount + ""), I18n.devTools.tipStatsNodes()],
			[I18n.devTools.depth(stats.maxDepth + ""), I18n.devTools.tipStatsDepth()],
		];
		if (parseMs !== undefined) {
			chips.push([I18n.devTools.parseMs(parseMs + ""), I18n.devTools.tipStatsParse()]);
		}
		for (const [text, tip] of chips) {
			const chip = el("span", undefined, text);
			tipify(chip, tip);
			statsBar.append(chip);
		}
	}

	function populateRootSelect(): void {
		rootSelect.hidden = shared.roots.length <= 1;
		rootSelect.innerHTML = "";
		for (const r of shared.roots) {
			const option = document.createElement("option");
			option.textContent = `${r.name} — ${fmtTime(r.micros)}`;
			rootSelect.append(option);
		}
		if (shared.roots.length > 1) rootSelect.selectedIndex = rootIndex;
	}

	function resetTraceState(): void {
		expandedPaths.clear();
		expanders.clear();
		currentMatch = undefined;
		matchLabel.textContent = "";
		zoomPath = [];
		zoomNames = [];
		flameCache.clear();
		flameLayout = undefined;
		hotspotsCache = undefined;
		hotspotsTotal = 0;
		hotCount.textContent = "";
	}

	function onLoaded(msg: FromWorker, parseMs: number): void {
		if (msg.type === "error") {
			handleError(msg.message);
			return;
		}
		if (msg.type !== "loaded") return;
		showLoading(false);
		shared.stats = msg.stats;
		shared.roots = msg.roots;
		shared.loaded = true;
		rootIndex = 0;
		resetTraceState();
		applyStats(parseMs);
		populateRootSelect();
		dropZone.hidden = true;
		copyButton.disabled = false;
		rerenderView();
	}

	function setActiveSource(which: "live" | "file"): void {
		shared.source = which;
		btnFile.classList.toggle("active", which === "file");
		btnLive?.classList.toggle("active", which === "live");
	}

	function clearPane(): void {
		shared.stats = undefined;
		shared.roots = [];
		shared.loaded = false;
		statsBar.innerHTML = "";
		treeWrap.innerHTML = "";
		hotspotsWrap.innerHTML = "";
	}

	function loadFile(file: File): void {
		resetWorker();
		setActiveSource("file");
		const started = performance.now();
		showLoading(true, I18n.devTools.traceLoading(fmtBytes(0)));
		clearPane();
		void request(
			{type: "loadFile", file},
			(loaded) => showLoading(true, I18n.devTools.traceLoading(fmtBytes(loaded))),
		).then((msg) => onLoaded(msg, Math.round(performance.now() - started)));
	}

	function loadLive(): void {
		if (!localuser) return;
		lastLiveCount = localuser.trace.length;
		const collected = localuser.trace.map((_) => _.trace);
		if (!collected.length) {
			clearPane();
			dropZone.textContent = I18n.devTools.noLiveTraces();
			dropZone.hidden = false;
			return;
		}
		resetWorker();
		setActiveSource("live");
		const text = JSON.stringify(collected);
		const started = performance.now();
		showLoading(true, I18n.devTools.traceLoading(fmtBytes(text.length)));
		void request({type: "loadText", text, bytes: text.length}).then((msg) =>
			onLoaded(msg, Math.round(performance.now() - started)),
		);
	}

	btnFile.onclick = () => {
		setActiveSource("file");
		dropZone.textContent = I18n.devTools.dropTrace();
		clearPane();
		resetTraceState();
		dropZone.hidden = false;
		copyButton.disabled = true;
	};

	if (btnLive) {
		btnLive.onclick = () => loadLive();
	}

	root.addEventListener("dragover", (event) => {
		event.preventDefault();
		root.classList.add("devTraceDropActive");
	});
	root.addEventListener("dragleave", (event) => {
		if (event.target === root) root.classList.remove("devTraceDropActive");
	});
	root.addEventListener("drop", (event) => {
		event.preventDefault();
		root.classList.remove("devTraceDropActive");
		const file = event.dataTransfer?.files?.[0];
		if (file) loadFile(file);
	});

	function applyViewVisibility(): void {
		treeWrap.hidden = view !== "tree";
		flameWrap.hidden = view !== "flame";
		flameNote.hidden = view !== "flame" || !flameNote.textContent;
		hotspotsWrap.hidden = view !== "hotspots";
		treeControls.hidden = view !== "tree";
		flameControls.hidden = view !== "flame";
		hotControls.hidden = view !== "hotspots";
		for (const [name, button] of viewButtons) {
			button.classList.toggle("active", name === view);
		}
	}

	function rerenderTree(): void {
		if (view === "tree") renderTree();
	}

	function rerenderView(): void {
		if (view === "tree") renderTree();
		else if (view === "flame") void renderFlame();
		else void renderHotspots();
	}

	function setView(which: View): void {
		if (view === which) return;
		view = which;
		hideTip();
		applyViewVisibility();
		rerenderView();
	}

	function viewKids(kids: NodeDesc[], parentMicros: number): NodeDesc[] {
		let out = sort === "duration" ? [...kids].sort((a, b) => b.micros - a.micros) : kids;
		if (threshold > 0 && parentMicros > 0) {
			out = out.filter((k) => (k.micros / parentMicros) * 100 >= threshold);
		}
		return out;
	}

	function fetchChildren(
		path: number[],
		offset: number,
		limit: number,
	): Promise<Extract<FromWorker, {type: "children"}> | {type: "error"; message: string}> {
		return request({type: "children", path, offset, limit}).then((msg) => {
			if (msg.type === "children") return msg;
			return {type: "error", message: msg.type === "error" ? msg.message : "unexpected reply"};
		});
	}

	function buildNode(
		desc: NodeDesc,
		path: number[],
		indent: number,
		parentMicros: number,
	): HTMLElement {
		const key = path.join(",");
		const div = el("div", "traceDiv");
		div.classList.add("flexttb", "dropDownTrace");
		div.dataset.path = key;

		const head = el("div", "traceHead");
		const title = document.createElement("h3");
		title.textContent = `${desc.name} — ${fmtTime(desc.micros)}`;
		const indents = el("span", "visually-hidden", "  ".repeat(indent));
		title.prepend(indents);
		head.append(title);
		tipify(
			head,
			I18n.devTools.nodeHover(
				fmtTime(desc.micros),
				fmtTime(desc.selfMicros),
				pctOf(desc.micros, parentMicros),
			),
		);
		div.append(head);

		if (!desc.hasCalls) return div;

		const body = el("div", "devTreeBody");
		body.hidden = true;
		div.append(body);

		let kids: NodeDesc[] | undefined;
		let kidsTotal = 0;
		let rendered = false;
		let expandPromise: Promise<void> | undefined;

		const drawBars = () => {
			if (!kids) return;
			head.querySelector(".traceBars")?.remove();
			const bars = el("div", "flexltr");
			bars.classList.add("traceBars");
			let i = 0;
			for (const kid of viewKids(kids, desc.micros)) {
				const bar = el("div");
				const grow =
					desc.micros > 0 ? Math.max(1, Math.ceil((kid.micros / desc.micros) * 1000)) : 1;
				bar.style.setProperty("flex-grow", grow + "");
				bar.style.setProperty("background", BAR_COLORS[i % BAR_COLORS.length]);
				tipify(
					bar,
					I18n.devTools.barHover(
						kid.name,
						fmtTime(kid.micros),
						fmtTime(kid.selfMicros),
						pctOf(kid.micros, desc.micros),
					),
				);
				bars.append(bar);
				i++;
			}
			head.append(bars);
		};

		const renderBody = () => {
			body.innerHTML = "";
			if (!kids) return;
			const shown = viewKids(kids, desc.micros);
			for (const kid of shown) {
				body.append(buildNode(kid, [...path, kid.index], indent + 1, desc.micros));
			}
			if (kids.length < kidsTotal) {
				const button = el(
					"button",
					"devTraceMore",
					I18n.devTools.showingXofY(kids.length + "", kidsTotal + ""),
				);
				tipify(button, I18n.devTools.showMore());
				button.onclick = async () => {
					const msg = await fetchChildren(path, kids!.length, CHILD_FETCH);
					if (msg.type !== "children") return;
					kids = [...kids!, ...msg.nodes];
					renderBody();
					drawBars();
				};
				body.append(button);
			}
		};

		const ensureKids = async () => {
			if (kids) return;
			const msg = await fetchChildren(path, 0, CHILD_FETCH);
			kids = msg.type === "children" ? msg.nodes : [];
			kidsTotal = msg.type === "children" ? msg.total : kids.length;
			drawBars();
		};

		const expand = (): Promise<void> => {
			body.hidden = false;
			expandedPaths.add(key);
			expandPromise ??= (async () => {
				await ensureKids();
				if (!rendered) {
					rendered = true;
					renderBody();
				}
			})();
			return expandPromise;
		};
		expanders.set(key, expand);

		head.onclick = () => {
			if (!body.hidden) {
				body.hidden = true;
				expandedPaths.delete(key);
				expandPromise = undefined;
			} else {
				void expand();
			}
		};

		void ensureKids();

		if (expandedPaths.has(key)) void expand();

		return div;
	}

	function renderTree(): void {
		expanders.clear();
		treeWrap.innerHTML = "";
		if (!shared.roots.length) return;
		const target = shared.roots[rootIndex];
		if (!target) return;
		const parentTotal = shared.stats?.totalMicros ?? target.micros;
		treeWrap.append(buildNode(target, [rootIndex], 0, parentTotal));
	}

	async function revealPath(path: number[]): Promise<void> {
		if (!shared.roots.length) return;
		const rootChanged = path[0] !== rootIndex;
		rootIndex = path[0];
		if (!rootSelect.hidden) rootSelect.selectedIndex = rootIndex;
		if (view !== "tree") {
			setView("tree");
		} else if (rootChanged) {
			renderTree();
		}
		const flash = (elm: HTMLElement) => {
			elm.classList.add("devTraceFlash");
			elm.scrollIntoView({block: "center"});
			window.setTimeout(() => elm.classList.remove("devTraceFlash"), 2500);
		};
		if (path.length === 1) {
			const rootNode = treeWrap.querySelector<HTMLElement>(`[data-path="${path[0]}"]`);
			if (rootNode) flash(rootNode);
			return;
		}
		for (let i = 1; i < path.length; i++) {
			const expand = expanders.get(path.slice(0, i).join(","));
			if (!expand) break;
			await expand();
			const elm = treeWrap.querySelector<HTMLElement>(
				`[data-path="${path.slice(0, i + 1).join(",")}"]`,
			);
			if (!elm) break;
			if (i === path.length - 1) flash(elm);
		}
	}

	type LaidNode = {x: number; w: number; rec: FlatNode};

	function layoutFlame(nodes: FlatNode[], width: number): {
		levels: LaidNode[][];
		maxDepth: number;
	} {
		const childrenOf = new Map<string, FlatNode[]>();
		for (let i = 1; i < nodes.length; i++) {
			const rec = nodes[i];
			const parentKey = rec.path.slice(0, -1).join(",");
			const list = childrenOf.get(parentKey);
			if (list) list.push(rec);
			else childrenOf.set(parentKey, [rec]);
		}
		const levels: LaidNode[][] = [];
		let maxDepth = 0;
		const place = (rec: FlatNode, x: number, w: number) => {
			const depth = rec.depth;
			if (depth > maxDepth) maxDepth = depth;
			(levels[depth] ??= []).push({x, w, rec});
			const kids = childrenOf.get(rec.path.join(","));
			if (!kids?.length || w <= 0) return;
			const sumMicros = kids.reduce((total, kid) => total + kid.micros, 0) || 1;
			const selfWidth = rec.micros > 0 ? Math.min(w, (rec.selfMicros / rec.micros) * w) : 0;
			let cursor = x + selfWidth;
			const avail = x + w - cursor;
			const pxPerMicro = Math.min(w / (rec.micros || 1), avail / sumMicros);
			for (const kid of kids) {
				if (cursor >= x + w) break;
				const kw = Math.max(0.5, Math.min(kid.micros * pxPerMicro, x + w - cursor));
				place(kid, cursor, kw);
				cursor += kw;
			}
		};
		place(nodes[0], 0, width);
		return {levels, maxDepth};
	}

	function drawFlame(layout: {levels: LaidNode[][]; maxDepth: number}, width: number): void {
		const dpr = window.devicePixelRatio || 1;
		const height = (layout.maxDepth + 1) * ROW_H + 8;
		canvas.width = Math.max(1, Math.floor(width * dpr));
		canvas.height = Math.max(1, Math.floor(height * dpr));
		canvas.style.width = width + "px";
		canvas.style.height = height + "px";
		const ctx = canvas.getContext("2d");
		if (!ctx) return;
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		ctx.clearRect(0, 0, width, height);
		ctx.font = "11px monospace";
		ctx.textBaseline = "middle";
		const zoomDepth = zoomPath.length;
		for (const level of layout.levels) {
			if (!level) continue;
			for (const node of level) {
				const hue = FLAME_HUES[(node.rec.path[zoomDepth] ?? 0) % FLAME_HUES.length];
				const light = Math.max(32, 64 - node.rec.depth * 3);
				ctx.fillStyle = `hsl(${hue} 70% ${light}%)`;
				const y = node.rec.depth * ROW_H + 4;
				ctx.fillRect(node.x, y, Math.max(1, node.w - 0.5), ROW_H - 2);
				if (node.w > 44) {
					ctx.fillStyle = "#000000cc";
					ctx.save();
					ctx.beginPath();
					ctx.rect(node.x, y, node.w - 0.5, ROW_H - 2);
					ctx.clip();
					ctx.fillText(node.rec.name, node.x + 4, y + (ROW_H - 2) / 2);
					ctx.restore();
				}
			}
		}
	}

	function hitTest(x: number, y: number): FlatNode | undefined {
		if (!flameLayout) return undefined;
		const depth = Math.floor((y - 4) / ROW_H);
		const level = flameLayout.levels[depth];
		if (!level?.length) return undefined;
		let low = 0;
		let high = level.length - 1;
		while (low <= high) {
			const mid = (low + high) >> 1;
			const node = level[mid];
			if (x < node.x) high = mid - 1;
			else if (x >= node.x + node.w) low = mid + 1;
			else return node.rec;
		}
		return undefined;
	}

	async function renderFlame(): Promise<void> {
		if (!shared.roots.length) return;
		if (!zoomPath.length) {
			zoomPath = [rootIndex];
			zoomNames = [shared.roots[rootIndex]?.name ?? "?"];
		}
		const atRoot = zoomPath.length <= 1;
		zoomOutButton.disabled = atRoot;
		resetZoomButton.disabled = atRoot;
		crumb.textContent = zoomNames.join(" › ");
		tipify(crumb, crumb.textContent ?? "");
		const key = zoomPath.join(",");
		let flat = flameCache.get(key);
		if (!flat) {
			const msg = await request({type: "subtree", path: zoomPath, maxNodes: FLAME_MAX});
			if (msg.type !== "subtree") {
				if (msg.type === "error") handleError(msg.message);
				return;
			}
			flat = {nodes: msg.nodes, truncated: msg.truncated};
			if (flameCache.size >= FLAME_CACHE_MAX) {
				const oldest = flameCache.keys().next().value;
				if (oldest !== undefined) flameCache.delete(oldest);
			}
			flameCache.set(key, flat);
		}
		if (!flat.nodes.length) return;
		const width = Math.max(200, flameWrap.clientWidth || root.clientWidth - 24);
		flameLayout = layoutFlame(flat.nodes, width);
		drawFlame(flameLayout, width);
		flameNote.textContent = flat.truncated
			? I18n.devTools.flameTruncated(flat.nodes.length + "")
			: "";
		applyViewVisibility();
	}

	let flameHoverTimer = 0;
	const onFlameMove = (event: MouseEvent) => {
		const rect = canvas.getBoundingClientRect();
		const rec = hitTest(event.clientX - rect.left, event.clientY - rect.top);
		clearTimeout(flameHoverTimer);
		if (!rec) {
			hideTip();
			return;
		}
		const x = event.clientX;
		const y = event.clientY;
		flameHoverTimer = window.setTimeout(() => {
			const total = shared.stats?.totalMicros ?? 1;
			showTipAt(
				x,
				y,
				`${rec.name} — ${fmtTime(rec.micros)} · self ${fmtTime(rec.selfMicros)} · ${pctOf(rec.micros, total)}% of trace`,
			);
		}, 200);
	};
	const onFlameLeave = () => {
		clearTimeout(flameHoverTimer);
		hideTip();
	};
	const onFlameClick = (event: MouseEvent) => {
		const rect = canvas.getBoundingClientRect();
		const rec = hitTest(event.clientX - rect.left, event.clientY - rect.top);
		if (!rec || rec.path.length <= zoomPath.length) return;
		const relative = rec.path.length - zoomPath.length;
		zoomNames = [...zoomNames.slice(0, relative), rec.name];
		zoomPath = rec.path;
		hideTip();
		void renderFlame();
	};
	canvas.addEventListener("mousemove", onFlameMove);
	canvas.addEventListener("mouseleave", onFlameLeave);
	canvas.addEventListener("click", onFlameClick);

	function drawHotspots(): void {
		hotspotsWrap.innerHTML = "";
		if (!hotspotsCache?.length) {
			hotspotsWrap.append(el("div", "devNetEmpty", I18n.devTools.searchNone()));
			return;
		}
		const total = shared.stats?.totalMicros ?? 1;
		const head = el("div", "devHotRow devHotHead");
		head.append(
			el("span", undefined, "#"),
			el("span", undefined, I18n.devTools.hotName()),
			el("span", undefined, I18n.devTools.hotSelf()),
			el("span", undefined, I18n.devTools.hotTotal()),
			el("span", undefined, I18n.devTools.hotShare()),
			el("span", undefined, I18n.devTools.hotDepth()),
		);
		hotspotsWrap.append(head);
		hotspotsCache.forEach((item, i) => {
			const row = el("div", "devHotRow");
			row.append(
				el("span", "devHotRank", i + 1 + ""),
				el("span", "devHotName", item.name),
				el("span", "devHotSelf", fmtTime(item.selfMicros)),
				el("span", undefined, fmtTime(item.micros)),
				el("span", undefined, pctOf(item.selfMicros, total) + "%"),
				el("span", undefined, item.depth + ""),
			);
			tipify(
				row,
				`${item.chain.join(" › ")} · self ${fmtTime(item.selfMicros)} · total ${fmtTime(item.micros)} · ${pctOf(item.selfMicros, total)}% of trace`,
			);
			row.onclick = () => void revealPath(item.path);
			hotspotsWrap.append(row);
		});
	}

	async function renderHotspots(): Promise<void> {
		if (!shared.loaded) return;
		if (hotspotsCache) {
			drawHotspots();
			return;
		}
		const msg = await request({type: "hotspots", offset: 0, limit: 500});
		if (msg.type !== "hotspots") return;
		hotspotsCache = msg.items;
		hotspotsTotal = msg.total;
		hotCount.textContent = I18n.devTools.entries(hotspotsTotal + "");
		drawHotspots();
	}

	applyViewVisibility();
	setActiveSource(shared.source);
	unbindHover = attachDelegatedHover(root);
	copyButton.disabled = !shared.loaded;

	if (shared.loaded) {
		applyStats();
		populateRootSelect();
		dropZone.hidden = true;
		rerenderView();
	}

	liveTimer = window.setInterval(() => {
		if (!localuser || shared.source !== "live" || !shared.loaded) return;
		if (localuser.trace.length !== lastLiveCount) loadLive();
	}, 3000);

	resizeObserver = new ResizeObserver(() => {
		if (view !== "flame" || resizeRaf) return;
		resizeRaf = requestAnimationFrame(() => {
			resizeRaf = 0;
			void renderFlame();
		});
	});
	resizeObserver.observe(root);

	return {
		element: root,
		destroy: () => {
			clearTimeout(flameHoverTimer);
			clearInterval(liveTimer);
			if (resizeRaf) cancelAnimationFrame(resizeRaf);
			resizeObserver?.disconnect();
			unbindHover?.();
			canvas.removeEventListener("mousemove", onFlameMove);
			canvas.removeEventListener("mouseleave", onFlameLeave);
			canvas.removeEventListener("click", onFlameClick);
			hideTip();
		},
	};
}
