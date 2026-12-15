import {idbDelete, idbGet, idbGetAllKeys, idbSet, openIdb} from "../utils/storage/idb.js";
import {setFocusColor} from "../utils/focusColor.js";

/**
 * Every theme
 *
 * /*!
 *  * Name: My theme
 *  * Author: Someone
 *  * Description: What it looks like
 *  * Fermo: 1.0.8
 *  * Update: https://example.com/my-theme.css
 *  *\/
 */

export type ThemeRecord = {
	name: string;
	author: string;
	description?: string;
	fermoVersion: string;
	updateURL: string;
	css: string;
	enabled: boolean;
	dateAdded: number;
};

/** Base address of the theme store */
export const THEME_STORE_URL = __THEME_STORE_URL__.replace(/\/+$/, "");

/** Whether an update URL lives under the store */
export function isStoreURL(url: string, base: string = THEME_STORE_URL): boolean {
	return !!base && url.startsWith(base + "/");
}

export type ThemeListEntry = {
	id: string;
	theme: ThemeRecord;
};

const DB_NAME = "fermo-interface";
const DB_VERSION = 1;
const THEMES_STORE = "themes";
const MISC_STORE = "misc";
const QUICK_CSS_KEY = "quickCSS";

const QUICK_STYLE_ID = "fermoQuickCSS";
const THEMES_STYLE_ID = "fermoThemes";

const remoteListeners = new Set<() => void>();
let chan: BroadcastChannel | undefined;
if (typeof BroadcastChannel !== "undefined") {
	chan = new BroadcastChannel("fermo-interface");
	chan.onmessage = () => {
		for (const listener of remoteListeners) listener();
	};
}
function broadcastChange(): void {
	chan?.postMessage("themes-changed");
}

export function onRemoteThemesChanged(listener: () => void): () => void {
	remoteListeners.add(listener);
	return () => {
		remoteListeners.delete(listener);
	};
}

let dbPromise: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
	dbPromise ??= openIdb(DB_NAME, DB_VERSION, (opened) => {
		opened.createObjectStore(THEMES_STORE);
		opened.createObjectStore(MISC_STORE);
	});
	return dbPromise;
}

function newThemeId(): string {
	return `theme-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function parseThemeMeta(
	css: string,
	fallbacks: {name?: string; author?: string; description?: string} = {},
): {name: string; author: string; description: string; fermoVersion: string; updateURL: string} {
	const meta = {
		name: fallbacks.name || "Untitled theme",
		author: fallbacks.author || "",
		description: fallbacks.description || "",
		fermoVersion: "",
		updateURL: "",
	};
	const header = css.slice(0, 2048).match(/^\s*\/\*[\s\S]*?\*\//);
	if (header) {
		const grab = (field: string): string => {
			const found = header[0].match(
				new RegExp(`(?:^|\\n)[^\\S\\n]*\\*?[^\\S\\n]*${field}[^\\S\\n]*:(.*)`, "i"),
			);
			return found?.[1]?.trim() ?? "";
		};
		meta.name = grab("Name") || meta.name;
		meta.author = grab("Author") || meta.author;
		meta.description = grab("Description") || meta.description;
		meta.fermoVersion = grab("Fermo(?: version)?") || meta.fermoVersion;
		meta.updateURL = grab("Update(?:-?URL)?") || meta.updateURL;
	}
	return meta;
}

export function isOlderVersion(version: string, current: string): boolean {
	const parse = (v: string) => v.split(/[.\-+]/).map((part) => Number.parseInt(part, 10) || 0);
	const old = parse(version);
	const cur = parse(current);
	for (let i = 0; i < Math.max(old.length, cur.length); i++) {
		const diff = (old[i] ?? 0) - (cur[i] ?? 0);
		if (diff) return diff < 0;
	}
	return false;
}

export async function listThemes(): Promise<ThemeListEntry[]> {
	const database = await db();
	const ids = await idbGetAllKeys(database, THEMES_STORE);
	const entries = await Promise.all(
		ids.map(async (id) => ({
			id: id as string,
			theme: (await idbGet<ThemeRecord>(database, THEMES_STORE, id)) as ThemeRecord,
		})),
	);
	return entries.filter((_) => _.theme);
}

export async function saveTheme(
	theme: Omit<ThemeRecord, "dateAdded"> & {dateAdded?: number},
	id = newThemeId(),
): Promise<string> {
	const database = await db();
	await idbSet(database, THEMES_STORE, id, {
		...theme,
		dateAdded: theme.dateAdded ?? Date.now(),
	});
	await refreshThemes();
	broadcastChange();
	return id;
}

export async function deleteTheme(id: string): Promise<void> {
	const database = await db();
	await idbDelete(database, THEMES_STORE, id);
	await refreshThemes();
	broadcastChange();
}

export async function setThemeEnabled(id: string, enabled: boolean): Promise<void> {
	const database = await db();
	const theme = await idbGet<ThemeRecord>(database, THEMES_STORE, id);
	if (!theme) return;
	await idbSet(database, THEMES_STORE, id, {...theme, enabled});
	await refreshThemes();
	broadcastChange();
}

/**
 * Fetches update URLs of installed themes.
 */
export async function checkThemeUpdates({
	includeAll = false,
}: {includeAll?: boolean} = {}): Promise<{updated: string[]}> {
	const updated: string[] = [];
	for (const {id, theme} of await listThemes()) {
		if (!theme.updateURL) continue;
		if (!includeAll && !isStoreURL(theme.updateURL)) continue;
		try {
			const res = await fetch(theme.updateURL);
			if (!res.ok) continue;
			const css = await res.text();
			if (!css.trim() || css === theme.css) continue;
			const meta = parseThemeMeta(css, {name: theme.name});
			await saveTheme(
				{
					name: meta.name || theme.name,
					author: meta.author || theme.author,
					description: meta.description || theme.description || "",
					fermoVersion: meta.fermoVersion,
					updateURL: meta.updateURL || theme.updateURL,
					css,
					enabled: theme.enabled,
					dateAdded: theme.dateAdded,
				},
				id,
			);
			updated.push(meta.name || theme.name);
		} catch {
			// beep
		}
	}
	return {updated};
}

export async function getQuickCSS(): Promise<string> {
	const database = await db();
	return (await idbGet<string>(database, MISC_STORE, QUICK_CSS_KEY)) ?? "";
}

export async function setQuickCSS(css: string): Promise<void> {
	const database = await db();
	await idbSet(database, MISC_STORE, QUICK_CSS_KEY, css);
}

function getStyleEl(doc: Document, id: string): HTMLStyleElement {
	let el = doc.getElementById(id) as HTMLStyleElement | null;
	if (!el) {
		el = doc.createElement("style");
		el.id = id;
		doc.head.append(el);
	}
	return el;
}

/** Reinjects the saved Quick CSS */
export async function refreshQuickCSS(doc: Document = document): Promise<void> {
	getStyleEl(doc, QUICK_STYLE_ID).textContent = await getQuickCSS();
}

/** Reinjects every enabled theme */
export async function refreshThemes(doc: Document = document): Promise<void> {
	const entries = await listThemes();
	const enabled = entries.filter((_) => _.theme.enabled).map((_) => _.theme.css);
	const isImport = (css: string) => css.trimStart().startsWith("@import");
	enabled.sort((a, b) => Number(isImport(b)) - Number(isImport(a)));
	getStyleEl(doc, THEMES_STYLE_ID).textContent = enabled.join("\n\n");
	setFocusColor();
}
