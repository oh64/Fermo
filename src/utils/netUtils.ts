export function trimTrailingSlashes(uri: string) {
	if (!uri) return uri;
	return uri.replace(/\/+$/, "");
}

export function isLoopback(str: string) {
	let host = str.trim().toLowerCase();
	try {
		const url = new URL(host);
		if (url.hostname) host = url.hostname.toLowerCase();
	} catch {
		// instance name
	}
	const bracketed = host.match(/^\[([^\]]+)\](?::\d+)?$/);
	if (bracketed) {
		host = bracketed[1];
	} else if (host.split(":").length === 2) {
		host = host.split(":")[0];
	}
	return host === "localhost" || host === "127.0.0.1" || host === "::1";
}
