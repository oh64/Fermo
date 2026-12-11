import {I18n} from "../i18n.js";
import {originMatches, parseHttpUrl} from "./safety.js";
import {clickToLoadRemoteMediaEnabled} from "./storage/userPreferences.js";

export type MediaHostInfo =
	| {
			api?: string;
			cdn?: string;
			wellknown?: string;
	  }
	| void
	| undefined;

/** True when the browser may fetch src automatically. */
export function autoMediaAllowed(src: string | undefined, info: MediaHostInfo): boolean {
	const parsed = parseHttpUrl(src);
	if (!parsed) return true; // blob:, data:, ...
	if (parsed.origin === location.origin) return true;
	if (!info) return true;
	return originMatches(parsed, [info.cdn, info.api, info.wellknown]);
}

export function mediaGate(
	src: string | undefined,
	info: MediaHostInfo,
	onReveal: (box: HTMLElement) => void,
): HTMLElement | undefined {
	if (!clickToLoadRemoteMediaEnabled()) return undefined;
	if (autoMediaAllowed(src, info)) return undefined;
	let host = "";
	const parsed = parseHttpUrl(src);
	if (parsed) host = parsed.host;
	const box = document.createElement("div");
	box.classList.add("mediaGate");
	const label = document.createElement("span");
	label.textContent = I18n.mediaGate.host(host);
	const button = document.createElement("button");
	button.type = "button";
	button.classList.add("mediaGateLoad");
	button.textContent = I18n.mediaGate.load();
	button.onclick = () => onReveal(box);
	box.append(label, button);
	return box;
}

export function gateOrLoad(
	media: HTMLElement,
	src: string | undefined,
	info: MediaHostInfo,
	load: () => void,
): HTMLElement {
	const gate = mediaGate(src, info, (box) => {
		load();
		box.replaceWith(media);
	});
	if (gate) return gate;
	load();
	return media;
}
