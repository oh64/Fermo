/** Read + parse a JSON value from localStorage */
export function readStorageJson<T>(key: string, fallback: T): T {
	try {
		const raw = localStorage.getItem(key);
		if (raw === null || raw === "") return fallback;
		const parsed = JSON.parse(raw) as T;
		return parsed ?? fallback;
	} catch {
		return fallback;
	}
}

/** Persist a value to localStorage */
export function writeStorageJson(key: string, value: unknown): void {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch (error) {
		console.warn(`Failed to persist "${key}" to localStorage`, error);
	}
}
