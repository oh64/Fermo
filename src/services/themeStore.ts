import {parseThemeMeta, saveTheme, THEME_STORE_URL} from "./themes.js";

/**
 * The theme store, JSON manifest listing downloadable themes
 *
 * Fetched from `${THEME_STORE_URL}/store.json`:
 *
 * {
 * 	"themes": [
 * 		{
 * 			"name": "My theme",
 * 			"author": "Someone",
 * 			"description": "What it looks like",
 * 			"url": "https://fermo-theme.sbar.fyi/my-theme.css"
 * 		}
 * 	]
 * }
 *
 * See docs/THEME-STORE.md.
 */

export type StoreThemeEntry = {
	name: string;
	author: string;
	description: string;
	url: string;
};

export function storeEnabled(): boolean {
	return !!THEME_STORE_URL;
}

/** Validates one raw manifest entry returns undefined when unusable */
function sanitizeEntry(raw: unknown): StoreThemeEntry | undefined {
	if (typeof raw !== "object" || raw === null) return undefined;
	const entry = raw as Record<string, unknown>;
	const name = typeof entry.name === "string" ? entry.name.trim() : "";
	const url = typeof entry.url === "string" ? entry.url.trim() : "";
	if (!name || !url.startsWith("https://")) return undefined;
	return {
		name,
		author: typeof entry.author === "string" ? entry.author.trim() : "",
		description: typeof entry.description === "string" ? entry.description.trim() : "",
		url,
	};
}

/** Parses and validates store.json payload */
export function parseStoreManifest(data: unknown): StoreThemeEntry[] {
	if (typeof data !== "object" || data === null) throw new Error("invalid store manifest");
	const themes = (data as Record<string, unknown>).themes;
	if (!Array.isArray(themes)) throw new Error("invalid store manifest");
	return themes.map(sanitizeEntry).filter((entry): entry is StoreThemeEntry => !!entry);
}

/** Downloads and validates the store manifest. */
export async function fetchThemeStore(): Promise<StoreThemeEntry[]> {
	if (!storeEnabled()) throw new Error("theme store disabled");
	const res = await fetch(`${THEME_STORE_URL}/store.json`);
	if (!res.ok) throw new Error(String(res.status));
	return parseStoreManifest(await res.json());
}

/** Downloads a store theme and saves it */
export async function installTheme(entry: StoreThemeEntry): Promise<string> {
	const res = await fetch(entry.url);
	if (!res.ok) throw new Error(String(res.status));
	const css = await res.text();
	if (!css.trim()) throw new Error("empty");
	const meta = parseThemeMeta(css, {
		name: entry.name,
		author: entry.author,
		description: entry.description,
	});
	return saveTheme({
		name: meta.name || entry.name,
		author: meta.author || entry.author,
		description: meta.description || entry.description,
		fermoVersion: meta.fermoVersion,
		updateURL: entry.url,
		css,
		enabled: true,
	});
}
