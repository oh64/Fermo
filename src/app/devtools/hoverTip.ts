import {Contextmenu} from "../../components/contextmenu.js";

const DELAY_MS = 300;

let tip: HTMLElement | undefined;
let timer = 0;

function place(top: number, centerX: number, text: string): void {
	hideTip();
	tip = document.createElement("div");
	tip.innerText = text;
	tip.classList.add("hoverthing");
	document.body.append(tip);
	const box = tip.getBoundingClientRect();
	tip.style.top = top + "px";
	tip.style.left = Math.floor(centerX - box.width / 2) + "px";
	Contextmenu.keepOnScreen(tip);
}

export function showTipFor(target: Element, text: string): void {
	const box = target.getBoundingClientRect();
	place(box.bottom + 4, (box.left + box.right) / 2, text);
}

export function showTipAt(x: number, y: number, text: string): void {
	place(y + 14, x, text);
}

export function hideTip(): void {
	clearTimeout(timer);
	timer = 0;
	tip?.remove();
	tip = undefined;
}

export function attachDelegatedHover(root: HTMLElement): () => void {
	const over = (event: MouseEvent) => {
		const target = (event.target as HTMLElement).closest?.("[data-hover]") as HTMLElement | null;
		const text = target?.dataset.hover;
		if (!text) return;
		clearTimeout(timer);
		timer = window.setTimeout(() => showTipFor(target!, text), DELAY_MS);
	};
	const out = () => {
		hideTip();
	};
	root.addEventListener("mouseover", over);
	root.addEventListener("mouseout", out);
	return () => {
		hideTip();
		root.removeEventListener("mouseover", over);
		root.removeEventListener("mouseout", out);
	};
}
