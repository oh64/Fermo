import {Hover} from "./hover.js";

class HoverZoom {
	/** Delay before enlarging */
	static delay = 1000;
	/** Shorter delay used right after something has been enlarged */
	static fastDelay = 300;
	/** How long `fastDelay` keeps being used after an enlargement (ms) */
	static grace = 1000;
	static threshold = 4;
	private static scales = new WeakMap<HTMLElement, number>();
	private static names = new WeakMap<HTMLElement, string>();
	private static originals = new WeakMap<HTMLElement, Map<string, string>>();
	private static timer: ReturnType<typeof setTimeout> | null = null;
	private static pending: HTMLElement | null = null;
	private static active: HTMLElement | null = null;
	private static clone: HTMLElement | null = null;
	private static label: HTMLElement | null = null;
	private static savedBodyCursor: string | null = null;
	private static lastLookedAt = 0;
	private static lastX = 0;
	private static lastY = 0;
	private static hasLast = false;
	private static listening = false;

	/** Make hovering `elm` enlarge it by `scale` once the cursor rests */
	static add(elm: HTMLElement, scale = 5, name = "") {
		if (window.matchMedia && window.matchMedia("(hover: none)").matches) return;
		this.scales.set(elm, scale);
		this.names.set(elm, name);
		elm.addEventListener("mouseenter", () => this.enter(elm));
		elm.addEventListener("mouseleave", () => this.leave(elm));
		this.listen();
	}

	private static listen() {
		if (this.listening) return;
		this.listening = true;
		document.addEventListener(
			"mousemove",
			(e) => {
				this.move(e.clientX, e.clientY);
			},
			{passive: true},
		);
		document.addEventListener("scroll", () => this.shrink(), {capture: true, passive: true});
		window.addEventListener("blur", () => this.shrink());
	}

	private static enter(elm: HTMLElement) {
		this.pending = elm;
		this.hasLast = false;
		this.startTimer();
	}

	private static leave(elm: HTMLElement) {
		if (this.pending === elm) {
			this.clearTimer();
			this.pending = null;
		}
		if (this.active === elm) {
			this.shrink();
		}
	}

	private static move(x: number, y: number) {
		if (!this.hasLast) {
			this.lastX = x;
			this.lastY = y;
			this.hasLast = true;
			return;
		}
		if (Math.abs(x - this.lastX) < this.threshold && Math.abs(y - this.lastY) < this.threshold) {
			return;
		}
		this.lastX = x;
		this.lastY = y;
		if (this.active) {
			this.shrink();
		}
	}

	private static lookedRecently() {
		return this.lastLookedAt !== 0 && performance.now() - this.lastLookedAt < this.grace;
	}

	private static startTimer() {
		this.clearTimer();
		const elm = this.pending;
		if (!elm) return;
		const delay = this.lookedRecently() ? this.fastDelay : this.delay;
		this.timer = setTimeout(() => {
			this.timer = null;
			if (this.pending !== elm || !document.contains(elm)) return;
			this.enlarge(elm);
		}, delay);
	}

	private static clearTimer() {
		if (this.timer) {
			clearTimeout(this.timer);
			this.timer = null;
		}
	}

	private static enlarge(elm: HTMLElement) {
		if (this.active === elm || !document.contains(elm)) return;
		this.shrink();
		const scale = this.scales.get(elm) ?? 5;
		const box = elm.getBoundingClientRect();
		const centerX = box.left + box.width / 2;
		const centerY = box.top + box.height / 2;
		const computed = getComputedStyle(elm);
		const props = new Map<string, string>();
		const set = (name: string, value: string) => {
			props.set(name, elm.style.getPropertyValue(name));
			elm.style.setProperty(name, value);
		};
		set("opacity", "0");
		set("cursor", "none");
		this.originals.set(elm, props);
		this.active = elm;
		this.lastLookedAt = performance.now();

		if (this.savedBodyCursor === null) {
			this.savedBodyCursor = document.body.style.cursor;
			document.body.style.cursor = "none";
		}

		const clone = elm.cloneNode(true) as HTMLElement;
		Object.assign(clone.style, {
			position: "fixed",
			left: centerX + "px",
			top: centerY + "px",
			margin: "0",
			opacity: "1",
			cursor: "auto",
			zIndex: "2147483647",
			pointerEvents: "none",
			fontFamily: computed.fontFamily,
			fontSize: computed.fontSize,
			lineHeight: computed.lineHeight,
			color: computed.color,
			transformOrigin: "center",
			transform: "scale(1)",
			transition: "transform 0.15s ease-out",
		});
		document.body.append(clone);
		clone.style.marginLeft = -clone.offsetWidth / 2 + "px";
		clone.style.marginTop = -clone.offsetHeight / 2 + "px";
		this.clone = clone;
		requestAnimationFrame(() => {
			if (this.clone === clone) clone.style.transform = `scale(${scale})`;
		});

		Hover.remove();
		this.showLabel(box, scale, this.names.get(elm) || "");
	}

	private static showLabel(box: DOMRect, scale: number, name: string) {
		this.hideLabel();
		if (!name) return;
		const label = document.createElement("div");
		label.classList.add("emojiZoomLabel");
		label.textContent = name;
		Object.assign(label.style, {
			position: "fixed",
			zIndex: "2147483647",
			padding: "0.03in 0.06in",
			borderRadius: "0.05in",
			background: "var(--dock-bg, rgba(0, 0, 0, 0.8))",
			color: "var(--primary-text, white)",
			fontFamily: "inherit",
			fontSize: "0.8rem",
			pointerEvents: "none",
			userSelect: "none",
			whiteSpace: "nowrap",
		});
		document.body.append(label);
		this.label = label;

		const lw = label.offsetWidth;
		const lh = label.offsetHeight;
		const centerX = box.left + box.width / 2;
		const centerY = box.top + box.height / 2;
		const enlargedHalf = (box.height * scale) / 2;
		let top = centerY - enlargedHalf - lh - 6;
		if (top < 4) {
			top = centerY + enlargedHalf + 6;
		}
		let left = centerX - lw / 2;
		left = Math.max(4, Math.min(left, window.innerWidth - lw - 4));
		label.style.left = left + "px";
		label.style.top = top + "px";
	}

	private static hideLabel() {
		if (this.label) {
			this.label.remove();
			this.label = null;
		}
	}

	private static shrink() {
		const elm = this.active;
		this.hideLabel();
		if (this.clone) {
			this.clone.remove();
			this.clone = null;
		}
		if (this.savedBodyCursor !== null) {
			document.body.style.cursor = this.savedBodyCursor;
			this.savedBodyCursor = null;
		}
		if (!elm) return;
		const props = this.originals.get(elm);
		if (props) {
			for (const [name, value] of props) {
				if (value) {
					elm.style.setProperty(name, value);
				} else {
					elm.style.removeProperty(name);
				}
			}
			this.originals.delete(elm);
		}
		this.active = null;
	}
}

export {HoverZoom};
