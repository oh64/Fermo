import {idbGet, idbSet, openIdb} from "./idb.js";

export type CachedTranslation = {
	text: string;
	sourceLang: string;
	targetLang: string;
	sourceText: string;
	cachedAt: number;
	hidden?: boolean;
};

export type TranslationCache = Record<string, CachedTranslation>;

const DB_NAME = "FermoTranslationCache";
const DB_VERSION = 1;
const STORE_NAME = "cache";
const CACHE_KEY = "translations";

const LEGACY_STORAGE_KEY = "sovrahiTranslationCache";

const SAVE_DEBOUNCE_MS = 500;

let cache: TranslationCache = {};
let loaded: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | undefined;

function openCacheDb(): Promise<IDBDatabase> {
	return openIdb(DB_NAME, DB_VERSION, (db) => {
		if (!db.objectStoreNames.contains(STORE_NAME)) {
			db.createObjectStore(STORE_NAME);
		}
	});
}

function sanitize(value: unknown): TranslationCache {
	if (!value || typeof value !== "object" || Array.isArray(value)) return {};
	return value as TranslationCache;
}

function readLegacyCache(): TranslationCache {
	try {
		return sanitize(JSON.parse(localStorage.getItem(LEGACY_STORAGE_KEY) || "{}"));
	} catch {
		return {};
	}
}

export function loadTranslationCache(): Promise<void> {
	if (loaded) return loaded;
	loaded = (async () => {
		try {
			const db = await openCacheDb();
			const stored = sanitize(await idbGet(db, STORE_NAME, CACHE_KEY));
			const legacy = readLegacyCache();

			const merged = {...legacy, ...stored, ...cache};
			for (const key of Object.keys(cache)) delete cache[key];
			Object.assign(cache, merged);

			if (Object.keys(legacy).length > 0) {
				await idbSet(db, STORE_NAME, CACHE_KEY, cache);
			}
			localStorage.removeItem(LEGACY_STORAGE_KEY);
		} catch (error) {
			console.warn("[sovrahi] Could not load the translation cache", error);
		}
	})();
	return loaded;
}

void loadTranslationCache();

export function readTranslationCache(): TranslationCache {
	return cache;
}

export function writeTranslationCache(next: TranslationCache): void {
	cache = next;
	if (saveTimer) return;
	saveTimer = setTimeout(() => {
		saveTimer = undefined;
		void persistTranslationCache();
	}, SAVE_DEBOUNCE_MS);
}

async function persistTranslationCache(): Promise<void> {
	await loadTranslationCache();
	try {
		await idbSet(await openCacheDb(), STORE_NAME, CACHE_KEY, cache);
	} catch (error) {
		console.warn("[sovrahi] Could not persist the translation cache", error);
	}
}
