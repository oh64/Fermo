export type CacheMode = "false" | "unregistered" | "disabled" | "offlineOnly" | "enabled";

export function serveFromNetwork(mode: string, offline: boolean): boolean {
	switch (mode) {
		case "enabled":
			return false;
		case "offlineOnly":
			return !offline;
		default:
			return true;
	}
}

export function shouldStoreResponse(mode: string): boolean {
	return mode === "offlineOnly";
}

export function usesCache(mode: string): boolean {
	return mode === "enabled" || mode === "offlineOnly";
}
