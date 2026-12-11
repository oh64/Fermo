import {I18n} from "../i18n.js";
import {isMobileLayout, removeAni} from "../utils/utils.js";
import {getDeveloperSettings} from "../utils/storage/devSettings.js";
import {renderNetworkTab} from "./devtools/networkTab.js";
import {renderTracesTab} from "./devtools/tracesTab.js";
import {renderToolsTab} from "./devtools/toolsTab.js";
import {buildUiGalleryView} from "./devGallery.js";
import type {Localuser} from "./localuser.js";

export type DevToolsTab = "network" | "traces" | "showcase" | "tools";

export type TabView = {element: HTMLElement; destroy: () => void};

let hideOpenOverlay: (() => void) | undefined;
let hotkeyLocaluser: Localuser | undefined;
let hotkeyBound = false;

export function closeDevTools(): void {
	hideOpenOverlay?.();
}

function hotkeyEnabled(): boolean {
	const settings = getDeveloperSettings();
	return settings.apiInspector || settings.showTraces;
}

export function registerDevToolsHotkey(localuser: Localuser): void {
	hotkeyLocaluser = localuser;
	if (hotkeyBound) return;
	hotkeyBound = true;
	window.addEventListener("keydown", (event) => {
		if (event.code !== "Space" || !event.ctrlKey || !event.shiftKey) return;
		if (!hotkeyEnabled()) return;
		event.preventDefault();
		if (hideOpenOverlay) {
			closeDevTools();
		} else {
			openDevTools(hotkeyLocaluser);
		}
	});
}

export function openDevTools(localuser: Localuser | undefined, tab: DevToolsTab = "network"): void {
	closeDevTools();

	const background = document.createElement("div");
	background.id = "devToolsBg";
	background.classList.add("background");

	const panel = document.createElement("div");
	panel.classList.add("devToolsPanel");

	const header = document.createElement("div");
	header.classList.add("devToolsHeader", "flexltr");
	const title = document.createElement("h2");
	title.classList.add("devToolsTitle");
	title.textContent = I18n.devTools.title();
	const close = document.createElement("button");
	close.classList.add("svg-x", "devToolsClose");
	close.setAttribute("aria-label", "Close");
	header.append(title);

	const tabBar = document.createElement("div");
	tabBar.classList.add("devToolsTabs");
	const body = document.createElement("div");
	body.classList.add("devToolsBody");

	const views = new Map<DevToolsTab, TabView>();
	const tabButtons = new Map<DevToolsTab, HTMLButtonElement>();
	let current: DevToolsTab | undefined;

	const buildView = (which: DevToolsTab): TabView => {
		switch (which) {
			case "network":
				return renderNetworkTab();
			case "traces":
				return renderTracesTab(localuser);
			case "showcase":
				if (localuser) return buildUiGalleryView(localuser);
				{
					const error = document.createElement("div");
					error.classList.add("devToolsHint");
					error.textContent = I18n.devTools.showcaseNoGuild();
					return {element: error, destroy: () => {}};
				}
			case "tools":
				return renderToolsTab();
		}
	};

	const showTab = (which: DevToolsTab) => {
		if (current === which) return;
		views.get(current as DevToolsTab)?.element.remove();
		let view = views.get(which);
		if (!view) {
			view = buildView(which);
			views.set(which, view);
		}
		body.append(view.element);
		current = which;
		for (const [name, button] of tabButtons) {
			button.classList.toggle("active", name === which);
		}
	};

	const TABS: [DevToolsTab, string][] = [
		["network", I18n.devTools.network()],
		["traces", I18n.devTools.traces()],
		["showcase", I18n.devTools.showcase()],
		["tools", I18n.devTools.tools()],
	];

	if (isMobileLayout()) {
		const select = document.createElement("select");
		select.classList.add("devToolsTabSelect");
		for (const [which, label] of TABS) {
			const option = document.createElement("option");
			option.value = which;
			option.textContent = label;
			select.append(option);
		}
		select.onchange = () => showTab(select.value as DevToolsTab);
		tabBar.append(select);
	} else {
		for (const [which, label] of TABS) {
			const button = document.createElement("button");
			button.classList.add("devToolsTab");
			button.textContent = label;
			button.onclick = () => showTab(which);
			tabBar.append(button);
			tabButtons.set(which, button);
		}
	}
	header.append(tabBar, close);

	panel.append(header, body);
	background.append(panel);
	document.body.append(background);

	const destroyAll = () => {
		for (const view of views.values()) view.destroy();
		views.clear();
	};

	const escHandler = (event: KeyboardEvent) => {
		if (event.key === "Escape") hide();
	};
	const hide = () => {
		if (hideOpenOverlay !== hide) return;
		hideOpenOverlay = undefined;
		document.removeEventListener("keydown", escHandler);
		background.removeEventListener("click", outside);
		destroyAll();
		removeAni(background);
	};
	const outside = (event: MouseEvent) => {
		if (event.target === background) hide();
	};
	close.onclick = hide;
	background.addEventListener("click", outside);
	document.addEventListener("keydown", escHandler);
	hideOpenOverlay = hide;

	showTab(tab);
	body.focus();
}
