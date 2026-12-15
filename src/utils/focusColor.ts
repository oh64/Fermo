export function setFocusColor() {
	if (typeof document === "undefined") return;
	const probe = document.createElement("span");
	probe.style.display = "none";
	document.body.append(probe);
	const resolved = (name: string) => {
		probe.style.color = `var(${name})`;
		return getComputedStyle(probe).color;
	};
	const parse = (c: string) => {
		const m = c.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/);
		return m ? [+m[1], +m[2], +m[3]] : null;
	};
	const lum = (c: number[]) => {
		const f = (v: number) => {
			const x = v / 255;
			return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
		};
		return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
	};
	const accent = parse(resolved("--accent-color"));
	const bgs = [resolved("--primary-bg"), resolved("--secondary-bg")]
		.map(parse)
		.filter((c) => c !== null);
	let focus = "var(--accent-color)";
	if (accent && bgs.length) {
		const min = Math.min(
			...bgs.map(
				(bg) => (Math.max(lum(accent), lum(bg)) + 0.05) / (Math.min(lum(accent), lum(bg)) + 0.05),
			),
		);
		if (min < 3) focus = "var(--primary-text-prominent)";
	}
	probe.remove();
	document.documentElement.style.setProperty("--focus", focus);
}
