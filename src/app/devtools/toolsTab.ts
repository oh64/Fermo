import {I18n} from "../../i18n.js";
import type {TabView} from "../devTools.js";

const OUTLINES_STYLE_ID = "fermoDebugOutlines";
const OUTLINES_CSS =
	`*, *::before, *::after {` +
	`outline: 1px solid color-mix(in srgb, var(--accent-color, #ff00ff) 55%, magenta) !important;` +
	`}`;

const NEAR_GAP = 2;
const FAR_GAP = 250;

let styleEl: HTMLStyleElement | undefined;
let overlay: HTMLDivElement | undefined;
let frame = 0;
let lastEvent: MouseEvent | undefined;

function outlinesOn(): boolean {
	return !!styleEl?.isConnected;
}

function getStyleEl(): HTMLStyleElement {
	styleEl ??= document.createElement("style");
	styleEl.id = OUTLINES_STYLE_ID;
	styleEl.textContent = OUTLINES_CSS;
	return styleEl;
}

function setOutlines(on: boolean): void {
	if (on) {
		if (!styleEl?.isConnected) document.head.append(getStyleEl());
		startHover();
	} else {
		styleEl?.remove();
		stopHover();
	}
}

function getOverlay(): HTMLDivElement {
	overlay ??= Object.assign(document.createElement("div"), {className: "debugPaintOverlay"});
	if (!overlay.isConnected) document.body.append(overlay);
	return overlay;
}

function onMove(event: MouseEvent): void {
	lastEvent = event;
	if (!frame) frame = requestAnimationFrame(draw);
}

function onScroll(): void {
	if (!frame) frame = requestAnimationFrame(draw);
}

function startHover(): void {
	getOverlay();
	document.addEventListener("mousemove", onMove, true);
	document.addEventListener("scroll", onScroll, true);
	document.addEventListener("mouseout", onMouseOut, true);
}

function stopHover(): void {
	document.removeEventListener("mousemove", onMove, true);
	document.removeEventListener("scroll", onScroll, true);
	document.removeEventListener("mouseout", onMouseOut, true);
	if (frame) cancelAnimationFrame(frame);
	frame = 0;
	lastEvent = undefined;
	overlay?.remove();
	overlay = undefined;
}

function onMouseOut(event: MouseEvent): void {
	if (!event.relatedTarget) overlay?.replaceChildren();
}

type Gap = {value: number; x: number; y: number};

function collectGaps(el: Element): Gap[] {
	const parent = el.parentElement;
	if (!parent) return [];
	const r = el.getBoundingClientRect();
	const p = parent.getBoundingClientRect();
	const gaps: Gap[] = [];
	const mid = (x: number, y: number, value: number): void => {
		if (value < 0) return;
		gaps.push({value, x, y});
	};
	mid(r.left + r.width / 2, (r.top + p.top) / 2, r.top - p.top);
	mid((r.right + p.right) / 2, r.top + r.height / 2, p.right - r.right);
	mid(r.left + r.width / 2, (r.bottom + p.bottom) / 2, p.bottom - r.bottom);
	mid((r.left + p.left) / 2, r.top + r.height / 2, r.left - p.left);
	const siblings = [...parent.children];
	const index = siblings.indexOf(el);
	const neighbor = (other: Element | undefined, before: boolean): void => {
		if (!other) return;
		const o = other.getBoundingClientRect();
		const dx = Math.max(r.left - o.right, o.left - r.right);
		const dy = Math.max(r.top - o.bottom, o.top - r.bottom);
		if (dx >= 0 && r.bottom > o.top && r.top < o.bottom) {
			mid(before ? (o.right + r.left) / 2 : (r.right + o.left) / 2, r.top + r.height / 2, dx);
		} else if (dy >= 0 && r.right > o.left && r.left < o.right) {
			mid(r.left + r.width / 2, before ? (o.bottom + r.top) / 2 : (r.bottom + o.top) / 2, dy);
		}
	};
	neighbor(siblings[index - 1], true);
	neighbor(siblings[index + 1], false);
	return gaps;
}

function isSuspicious(el: Element): boolean {
	const parent = el.parentElement;
	if (!parent) return false;
	const r = el.getBoundingClientRect();
	const p = parent.getBoundingClientRect();
	if (r.top < p.top || r.left < p.left || r.right > p.right || r.bottom > p.bottom) return true;
	const siblings = [...parent.children];
	const index = siblings.indexOf(el);
	for (const i of [index - 1, index + 1]) {
		const other = siblings[i];
		if (!other) continue;
		const o = other.getBoundingClientRect();
		if (r.left < o.right && r.right > o.left && r.top < o.bottom && r.bottom > o.top) {
			return true;
		}
	}
	return false;
}

function draw(): void {
	frame = 0;
	const event = lastEvent;
	if (!event || !overlay) return;
	overlay.textContent = "";
	const devToolsBackdrop = document.getElementById("devToolsBg");
	const stack = document.elementsFromPoint(event.clientX, event.clientY);
	const target = stack.find(
		(el) =>
			el !== document.documentElement &&
			el !== document.body &&
			el !== devToolsBackdrop &&
			!el.closest(".debugPaintOverlay"),
	);
	if (!target) return;
	const r = target.getBoundingClientRect();

	const box = document.createElement("div");
	box.classList.add("debugPaintBox");
	if (isSuspicious(target)) box.classList.add("tooClose");
	Object.assign(box.style, {
		left: r.left + "px",
		top: r.top + "px",
		width: r.width + "px",
		height: r.height + "px",
	});
	overlay.append(box);

	for (const gap of collectGaps(target)) {
		const label = document.createElement("div");
		label.classList.add("gapLabel");
		if (gap.value > 0 && gap.value < NEAR_GAP) label.classList.add("gapNear");
		else if (gap.value > FAR_GAP) label.classList.add("gapFar");
		label.textContent = Math.round(gap.value) + "px";
		label.style.left = Math.min(Math.max(gap.x, 24), window.innerWidth - 24) + "px";
		label.style.top = Math.min(Math.max(gap.y, 14), window.innerHeight - 14) + "px";
		overlay.append(label);
	}

	const tip = document.createElement("div");
	tip.classList.add("debugTip");
	const name =
		target.tagName.toLowerCase() +
		(target.classList.length ? "." + [...target.classList].slice(0, 2).join(".") : "");
	tip.textContent = `${name} — ${Math.round(r.width)}×${Math.round(r.height)}`;
	const tipY = r.top > 24 ? r.top - 22 : r.bottom + 4;
	tip.style.left = Math.min(r.left, window.innerWidth - 220) + "px";
	tip.style.top = tipY + "px";
	overlay.append(tip);
}

export function renderToolsTab(): TabView {
	const container = document.createElement("div");
	container.classList.add("devToolsTools", "flexttb");

	const hint = document.createElement("p");
	hint.classList.add("devToolsHint");
	hint.textContent = I18n.devTools.toolsHint();

	const label = document.createElement("label");
	label.classList.add("flexltr", "devToolsToggleRow");
	const toggle = document.createElement("input");
	toggle.type = "checkbox";
	toggle.checked = outlinesOn();
	const toggleText = document.createElement("span");
	toggleText.textContent = I18n.devTools.elementOutlines();
	label.append(toggle, toggleText);

	toggle.onchange = () => setOutlines(toggle.checked);
	if (toggle.checked) startHover();

	container.append(hint, label);
	return {
		element: container,
		destroy: () => {
			if (!outlinesOn()) stopHover();
		},
	};
}

export function setDebugPaint(on: boolean): void {
	setOutlines(on);
}

export function debugPaintOn(): boolean {
	return outlinesOn();
}
