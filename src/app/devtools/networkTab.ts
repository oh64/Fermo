import {I18n} from "../../i18n.js";
import {journal, type GatewayLogEntry, type LogEntry, type NetworkLogEntry} from "./networkLog.js";
import {copyText} from "../../utils/clipboard.js";
import {enhanceCodeBlocks} from "../../components/codeHighlight.js";
import {attachDelegatedHover} from "./hoverTip.js";

const PAGE = 500;

type Filters = {
	method: string;
	status: string;
	host: string;
	kind: string;
	search: string;
};

function pretty(text: string): string {
	try {
		return JSON.stringify(JSON.parse(text), null, 2);
	} catch {
		return text;
	}
}

function el(tag: string, className?: string, text?: string): HTMLElement {
	const div = document.createElement(tag);
	if (className) div.className = className;
	if (text !== undefined) div.textContent = text;
	return div;
}

function section(title: string, body: string, truncated?: boolean): HTMLElement {
	const wrap = el("div", "devNetSection");
	wrap.append(el("h4", "devNetSectionTitle", title));
	const pre = document.createElement("pre");
	pre.textContent = truncated ? body + "\n… (truncated)" : body;
	wrap.append(pre);
	return wrap;
}

function headersSection(title: string, headers: [string, string][]): HTMLElement {
	const wrap = el("div", "devNetSection");
	wrap.append(el("h4", "devNetSectionTitle", title));
	const pre = document.createElement("pre");
	pre.textContent = headers.length
		? headers.map(([k, v]) => `${k}: ${v}`).join("\n")
		: "(none)";
	wrap.append(pre);
	return wrap;
}

export function renderNetworkTab(): {element: HTMLElement; destroy: () => void} {
	const filters: Filters = {method: "", status: "", host: "", kind: "", search: ""};
	let selectedId: number | undefined;
	let displayCount = PAGE;
	let follow = true;
	let raf = 0;

	const root = el("div", "devNetRoot");

	const toolbar = el("div", "devNetToolbar", undefined);
	const mkSelect = (label: string, values: [string, string][]) => {
		const wrap = el("label", "devNetFilter");
		wrap.append(el("span", undefined, label));
		const select = document.createElement("select");
		for (const [value, text] of values) {
			const option = document.createElement("option");
			option.value = value;
			option.textContent = text;
			select.append(option);
		}
		wrap.append(select);
		return {wrap, select};
	};

	const kindFilter = mkSelect(I18n.devTools.filters.kind(), [
		["", I18n.devTools.filters.kind()],
		["http", I18n.devTools.http()],
		["gateway", I18n.devTools.gateway()],
	]);
	const methodFilter = mkSelect(I18n.devTools.filters.method(), [
		["", I18n.devTools.filters.method()],
		["GET", "GET"],
		["POST", "POST"],
		["PUT", "PUT"],
		["PATCH", "PATCH"],
		["DELETE", "DELETE"],
	]);
	const statusFilter = mkSelect(I18n.devTools.filters.status(), [
		["", I18n.devTools.filters.status()],
		["2xx", "2xx"],
		["3xx", "3xx"],
		["4xx", "4xx"],
		["5xx", "5xx"],
		["error", "error"],
	]);
	const hostFilter = mkSelect(I18n.devTools.filters.host(), [["", I18n.devTools.filters.host()]]);
	const searchInput = document.createElement("input");
	searchInput.type = "search";
	searchInput.placeholder = I18n.devTools.filters.search();
	searchInput.classList.add("devNetSearch");

	kindFilter.select.onchange = () => ((filters.kind = kindFilter.select.value), scheduleRender());
	methodFilter.select.onchange = () => ((filters.method = methodFilter.select.value), scheduleRender());
	statusFilter.select.onchange = () => ((filters.status = statusFilter.select.value), scheduleRender());
	hostFilter.select.onchange = () => ((filters.host = hostFilter.select.value), scheduleRender());
	searchInput.oninput = () => ((filters.search = searchInput.value.trim().toLowerCase()), scheduleRender());

	const followLabel = el("label", "devNetFollow");
	const followInput = document.createElement("input");
	followInput.type = "checkbox";
	followInput.checked = true;
	followInput.onchange = () => (follow = followInput.checked);
	followLabel.append(followInput, document.createTextNode(I18n.devTools.follow()));

	const clearButton = el("button", "devNetClear", I18n.devTools.clear());
	clearButton.onclick = () => {
		journal.clear();
		selectedId = undefined;
		renderList();
		renderDetail();
	};

	toolbar.append(
		kindFilter.wrap,
		methodFilter.wrap,
		statusFilter.wrap,
		hostFilter.wrap,
		searchInput,
		followLabel,
		clearButton,
	);

	const body = el("div", "devNetBody");
	const listPane = el("div", "devNetList");
	const detailPane = el("div", "devNetDetail");
	body.append(listPane, detailPane);
	root.append(toolbar, body);

	function syncHosts(): void {
		const hosts = new Set<string>();
		for (const entry of journal.entries) {
			if (entry.kind === "http") hosts.add(entry.host);
		}
		const current = filters.host;
		hostFilter.select.innerHTML = "";
		const all = document.createElement("option");
		all.value = "";
		all.textContent = I18n.devTools.filters.host();
		hostFilter.select.append(all);
		for (const host of [...hosts].sort()) {
			const option = document.createElement("option");
			option.value = host;
			option.textContent = host;
			hostFilter.select.append(option);
		}
		if (current && hosts.has(current)) {
			hostFilter.select.value = current;
		} else {
			filters.host = "";
		}
	}

	function matches(entry: LogEntry): boolean {
		if (filters.kind && entry.kind !== filters.kind) return false;
		if (entry.kind === "http") {
			if (filters.method && entry.method !== filters.method) return false;
			if (filters.host && entry.host !== filters.host) return false;
			if (filters.status) {
				if (filters.status === "error") {
					if (!entry.error) return false;
				} else {
					if (entry.error) return false;
					const status = entry.status ?? 0;
					const cls = `${Math.floor(status / 100)}xx`;
					if (filters.status !== cls) return false;
				}
			}
			if (filters.search && !entry.url.toLowerCase().includes(filters.search)) return false;
		} else if (filters.method || filters.status || filters.host) {
			return false;
		}
		if (entry.kind === "gateway" && filters.search) {
			const hay = `${entry.t ?? ""} ${entry.op} ${entry.payload.text}`.toLowerCase();
			if (!hay.includes(filters.search)) return false;
		}
		return true;
	}

	function renderList(): void {
		syncHosts();
		const filtered = journal.entries.filter(matches).reverse();
		listPane.innerHTML = "";
		if (!filtered.length) {
			const captureOff = !journal.entries.length;
			listPane.append(
				el(
					"div",
					"devNetEmpty",
					captureOff ? I18n.devTools.captureOff() : I18n.devTools.noSelection(),
				),
			);
			return;
		}
		const shown = filtered.slice(0, displayCount);
		const list = el("div", "devNetRows");
		for (const entry of shown) {
			const row = el("div", "devNetRow");
			row.dataset.id = entry.id + "";
			if (entry.id === selectedId) row.classList.add("selected");
			if (entry.kind === "http") {
				const method = el("span", `devNetMethod devNetM-${entry.method}`, entry.method);
				const status = entry.error
					? el("span", "devNetStatus devNetS-error", "ERR")
					: el("span", `devNetS-${Math.floor((entry.status ?? 0) / 100)}xx`, entry.status + "");
				status.dataset.hover = entry.error ?? `${entry.status} ${entry.statusText ?? ""}`.trim();
				const path = el("span", "devNetPath", entry.host + entry.path);
				path.dataset.hover = `${entry.method} ${entry.url}`;
				const time = el(
					"span",
					"devNetTime",
					entry.durationMs === undefined
						? I18n.devTools.pending()
						: entry.durationMs + "ms",
				);
				row.append(method, status, path, time);
			} else {
				row.classList.add("devNetRowGateway");
				const status = el("span", "devNetStatus devNetS-gw", entry.op + "");
				status.dataset.hover = `opcode ${entry.op}${entry.s !== undefined ? ` · seq ${entry.s}` : ""}`;
				const path = el("span", "devNetPath", entry.t ?? "heartbeat");
				path.dataset.hover = entry.payload.text.slice(0, 300);
				row.append(
					el("span", "devNetMethod devNetM-WS", "WS"),
					status,
					path,
					el("span", "devNetTime", ""),
				);
			}
			row.onclick = () => {
				selectedId = entry.id;
				displayCount = Math.max(displayCount, PAGE);
				renderList();
				renderDetail();
				const next = listPane.querySelector<HTMLElement>(`[data-id="${entry.id}"]`);
				next?.scrollIntoView({block: "nearest"});
			};
			list.append(row);
		}
		listPane.append(list);
		if (filtered.length > shown.length) {
			const more = el(
				"button",
				"devTraceMore",
				I18n.devTools.showingXofY(shown.length + "", filtered.length + ""),
			);
			more.onclick = () => {
				displayCount += PAGE;
				renderList();
			};
			listPane.append(more);
		}
		if (follow && selectedId === undefined) listPane.scrollTop = 0;
	}

	function renderDetail(): void {
		detailPane.innerHTML = "";
		const entry = journal.entries.find((_) => _.id === selectedId);
		if (!entry) {
			detailPane.append(el("div", "devNetEmpty", I18n.devTools.noSelection()));
			return;
		}
		const head = el("div", "devNetDetailHead");
		const title =
			entry.kind === "http"
				? `${entry.method} ${entry.host}${entry.path}`
				: `${I18n.devTools.gateway()} op=${entry.op}${entry.t ? ` ${entry.t}` : ""}`;
		head.append(el("h3", "devNetDetailTitle", title));
		const copy = el("button", "devNetCopy", I18n.devTools.copyJson());
		copy.onclick = () => {
			void copyText(JSON.stringify(entry, null, 2)).then(() => {
				copy.textContent = I18n.devTools.copied();
				window.setTimeout(() => (copy.textContent = I18n.devTools.copyJson()), 1500);
			});
		};
		head.append(copy);
		detailPane.append(head);

		if (entry.kind === "http") {
			const net = entry as NetworkLogEntry;
			detailPane.append(
				section(
					I18n.devTools.detail.general(),
					[
						`URL: ${net.url}`,
						`Method: ${net.method}`,
						net.error
							? `Error: ${net.error}`
							: `Status: ${net.status} ${net.statusText ?? ""}`,
					].join("\n"),
				),
				section(I18n.devTools.detail.timing(), `Duration: ${net.durationMs ?? "?"}ms`),
				headersSection(I18n.devTools.detail.reqHeaders(), net.reqHeaders),
			);
			if (net.reqBody) {
				detailPane.append(
					section(I18n.devTools.detail.reqBody(), pretty(net.reqBody.text), net.reqBody.truncated),
				);
			}
			detailPane.append(headersSection(I18n.devTools.detail.resHeaders(), net.resHeaders));
			if (net.resBody) {
				detailPane.append(
					section(I18n.devTools.detail.resBody(), pretty(net.resBody.text), net.resBody.truncated),
				);
			}
		} else {
			const gw = entry as GatewayLogEntry;
			detailPane.append(
				section(
					I18n.devTools.detail.gateway(),
					[
						`op: ${gw.op}`,
						gw.t !== undefined ? `t: ${gw.t}` : "",
						gw.s !== undefined ? `s: ${gw.s}` : "",
						`time: ${new Date(gw.time).toISOString()}`,
					]
						.filter(Boolean)
						.join("\n"),
				),
				section(I18n.devTools.detail.resBody(), pretty(gw.payload.text), gw.payload.truncated),
			);
		}
		detailPane.append(el("div", "devNetHint", I18n.devTools.navHint()));
		enhanceCodeBlocks(detailPane);
	}

	function scheduleRender(): void {
		if (raf) return;
		raf = requestAnimationFrame(() => {
			raf = 0;
			renderList();
			renderDetail();
		});
	}

	const onKey = (event: KeyboardEvent) => {
		if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
		const filtered = journal.entries.filter(matches).reverse();
		if (!filtered.length) return;
		const index = filtered.findIndex((_) => _.id === selectedId);
		const next = event.key === "ArrowDown" ? index + 1 : index - 1;
		const clamped = Math.max(0, Math.min(filtered.length - 1, next < 0 ? 0 : next));
		selectedId = filtered[clamped].id;
		displayCount = Math.max(displayCount, clamped + 1);
		event.preventDefault();
		renderList();
		renderDetail();
		listPane.querySelector<HTMLElement>(`[data-id="${selectedId}"]`)?.scrollIntoView({
			block: "nearest",
		});
	};
	root.addEventListener("keydown", onKey);
	root.tabIndex = -1;

	renderList();
	renderDetail();
	const unsubscribe = journal.subscribe(scheduleRender);
	const unbindHover = attachDelegatedHover(root);

	return {
		element: root,
		destroy: () => {
			unsubscribe();
			unbindHover();
			root.removeEventListener("keydown", onKey);
			if (raf) cancelAnimationFrame(raf);
		},
	};
}
