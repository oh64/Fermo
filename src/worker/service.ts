import {messageFrom, messageTo} from "./serviceType";
import {serveFromNetwork, shouldStoreResponse, usesCache} from "./swMode";

async function deleteoldcache() {
	await caches.delete("cache");
}
type files = {[key: string]: string | files};
async function getAllFiles() {
	const files = await fetch(new URL("./files.json", self.location.href).href, {cache: "no-store"});
	const json: files = await files.json();
	return json;
}
async function downloadAllFiles() {
	async function cachePath(path: string, json: files) {
		await Promise.all(
			Object.entries(json).map(async ([name, thing]) => {
				if (typeof thing === "string") {
					const lpath = path + "/" + name;
					if (lpath.endsWith(".map") && !dev) {
						return;
					}
					const res = await fetch(lpath);
					putInCache(new URL(path, self.location.origin), res);
				} else {
					await cachePath(path + "/" + name, thing);
				}
			}),
		);
	}

	const json = await getAllFiles();

	void cachePath("", json).catch((error) => console.error(error));
}
let swStorage = {} as Record<string, number>;
async function swStorageGet() {
	return JSON.parse(
		(await (await (await caches.open("save")).match("/save"))?.text()) || "{}",
	) as Record<string, number>;
}
swStorageGet().then(async (_) => {
	function pathToTime(str: string): number {
		return swStorage[str] ?? 0;
	}
	swStorage = _;
	if (Object.keys(_).length === 0) {
		caches.delete("cdn");
	} else {
		const c = await caches.open("cdn");
		let stuff = (await cacheSize("cdn")).sort((a, b) => pathToTime(b[2]) - pathToTime(a[2]));
		let size = stuff.reduce((c, l) => c + l[0], 0);
		while (size > 100000000) {
			const thing = stuff.pop()!;
			c.delete(thing[2]);
			size -= thing[0];
		}
	}
});
async function swStorageSave() {
	const c = await caches.open("save");
	c.put("/save", new Response(JSON.stringify(swStorage)));
}
async function cacheSize(str: string) {
	const c = await caches.open(str);
	const keys = await c.keys();

	const sum = (
		await Promise.all(
			keys.map((req) =>
				c.match(req).then((res) =>
					res!
						.clone()
						.blob()
						.then((b) => [b.size, res!, res!.url] as const),
				),
			),
		)
	).sort((a, b) => b[0] - a[0]);
	return sum;
}
async function getFromCache(request: URL) {
	request = new URL(request, self.location.href);
	const port = rMap.get(request.host);
	if (port) {
		request.search = "";
	}
	const cache = await caches.open(port ? "cdn" : "cache");
	if (port) {
		swStorage[request + ""] = Date.now();
		swStorageSave();
	}
	return cache.match(request);
}
async function putInCache(request: URL | string, response: Response) {
	request = new URL(request, self.location.href);
	const port = rMap.get(request.host);
	if (port) {
		request.search = "";
	}
	const cache = await caches.open(port ? "cdn" : "cache");
	if (port) {
		swStorage[request + ""] = Date.now();
		swStorageSave();
	}
	try {
		console.log(await cache.put(request, response));
	} catch (error) {
		console.error(error);
	}
}

let lastcache: string | undefined;
self.addEventListener("activate", (event) => {
	console.log("Service Worker activated");
	(event as ExtendableEvent).waitUntil(
		(self as unknown as ServiceWorkerGlobalScope).clients.claim(),
	);
	checkCache();
});
async function tryToClose() {
	const portArr = [...ports];
	if (!portArr.length) return;
	for (let i = 1; i < portArr.length; i++) {
		portArr[i].postMessage({code: "closing"});
	}
	portArr[0].postMessage({code: "close"});
}
function sendAll(message: messageFrom) {
	for (const port of ports) {
		port.postMessage(message);
	}
	void (self as unknown as ServiceWorkerGlobalScope).clients
		.matchAll({type: "window", includeUncontrolled: true})
		.then((clients) => {
			for (const client of clients) {
				client.postMessage(message);
			}
		});
}
async function checkCache(): Promise<boolean> {
	if (checkedrecently) {
		return false;
	}
	checkedrecently = true;
	setTimeout(
		(_: any) => {
			checkedrecently = false;
		},
		1000 * 60 * 30,
	);
	try {
		const cache = await caches.open("cache");
		const stored = await cache.match("/getupdates");
		if (stored) {
			lastcache = await stored.text();
		}
		const data = await fetch("/getupdates", {cache: "no-store"});
		if (!data.ok) return false;
		const text = await data.clone().text();
		console.log(text, lastcache);

		if (lastcache === undefined && !stored) {
			putInCache("/getupdates", data);
			lastcache = text;
			return false;
		}

		if (lastcache === text) return false;

		const reachableClients = await (self as unknown as ServiceWorkerGlobalScope).clients.matchAll({
			type: "window",
			includeUncontrolled: true,
		});
		if (ports.size === 0 && reachableClients.length === 0) return false;

		deleteoldcache();
		if (usesCache(enabled)) {
			try {
				await downloadAllFiles();
			} catch (error) {
				console.error("[SW] could not pre-warm the cache:", error);
			}
		}
		putInCache("/getupdates", data);
		lastcache = text;
		tryToClose();
		sendAll({
			code: "updates",
			updates: true,
		});
		return true;
	} catch (error) {
		console.error(error);
		checkedrecently = false;
		return false;
	}
}
var checkedrecently = false;

function samedomain(url: string | URL) {
	return new URL(url).origin === self.origin;
}

let enabled = "false";
let offline = false;
let offlineSince = 0;

const OFFLINE_PROBE_MS = 30_000;

function isOffline(): boolean {
	if (!offline) return false;
	if (Date.now() - offlineSince >= OFFLINE_PROBE_MS) {
		offline = false;
		offlineSince = 0;
		return false;
	}
	return true;
}

function markOffline(): void {
	if (offline) return;
	offline = true;
	offlineSince = Date.now();
}

function registerFailure(): void {
	fails++;
	if (fails > 5) markOffline();
}

function registerSuccess(): void {
	fails = 0;
	offline = false;
	offlineSince = 0;
}
function toPathNoDefault(url: string) {
	const Url = new URL(url);
	let html: string | undefined = undefined;
	const path = Url.pathname;
	if (path.startsWith("/channels")) {
		html = "./app";
	} else if (path.startsWith("/invite/") || path === "/invite") {
		html = "./invite";
	} else if (path.startsWith("/template/") || path === "/template") {
		html = "./template";
	} else if (path === "/") {
		html = "./index";
	}
	return html;
}
function toPath(url: string): string {
	const Url = new URL(url);
	return toPathNoDefault(url) || Url.pathname;
}
function cacheLookupKey(req: Request): string {
	const url = new URL(req.url);
	const path = toPath(req.url);
	if (path.endsWith(".css") || path.endsWith(".woff2")) {
		return url.pathname + url.search;
	}
	return path;
}
let fails = 0;
async function getfile(req: Request): Promise<Response> {
	checkCache();
	const offlineNow = isOffline();
	if (!samedomain(req.url) || serveFromNetwork(enabled, offlineNow)) {
		let response: Response;
		try {
			response = await fetch(req.clone());
		} catch (error) {
			if (samedomain(req.url)) {
				registerFailure();
				if (usesCache(enabled)) {
					const cached = await caches.match(cacheLookupKey(req));
					if (cached) return cached;
				}
			}
			throw error;
		}
		if (samedomain(req.url)) {
			if (shouldStoreResponse(enabled) && response.ok) {
				putInCache(toPath(req.url), response.clone());
			}
			if (response.ok) {
				registerSuccess();
			} else {
				registerFailure();
			}
		}
		return response;
	}

	const path = toPath(req.url);
	if (path === "/getupdates" || path === "/files.json") {
		const response = await fetch(new Request(req, {cache: "no-store"}));
		return response;
	}
	const cacheKey = cacheLookupKey(req);
	console.log("Getting path: " + cacheKey);
	const responseFromCache = await caches.match(cacheKey);
	if (responseFromCache) {
		console.log("cache hit");
		return responseFromCache;
	}
	try {
		const responseFromNetwork = await fetch(req.url);
		if (responseFromNetwork.ok) {
			await putInCache(cacheKey, responseFromNetwork.clone());
		}
		return responseFromNetwork;
	} catch (e) {
		console.error(e);
		return new Response(null);
	}
}
const promURLMap = new Map<string, (url: string) => void>();
async function refreshUrl(url: URL, port: MessagePort): Promise<string> {
	port.postMessage({
		code: "refreshURL",
		url: url.toString(),
	});
	return new Promise((res) => promURLMap.set(url.toString(), res));
}
self.addEventListener("fetch", async (e) => {
	const event = e as FetchEvent;
	const host = URL.canParse(event.request.url) && new URL(event.request.url).host;
	let req = event.request;

	const port = rMap.get(host || "");
	if (port) {
		const url = new URL(event.request.url);
		const ignore = ["/api", "/_spacebar"].find((_) => url.pathname.startsWith(_));
		if (!ignore) {
			const expired =
				url.searchParams.get("ex") &&
				Number.parseInt(url.searchParams.get("ex") || "", 16) < Date.now() - 5000;
			event.respondWith(
				new Promise(async (res) => {
					const cached = await getFromCache(url);
					if (cached) {
						res(cached);
						return;
					}
					if (expired) {
						const old = url;
						const p = Date.now();
						req = await Promise.race<Request>([
							new Promise(async (res) => res(new Request(await refreshUrl(url, port), req))),
							new Promise((res) => setTimeout(() => res(req), 5000)),
						]);
						console.log(p - Date.now(), old === url);
					}
					const f = await fetch(req);
					res(f);
					putInCache(url, f.clone());
				}),
			);
			return;
		}
	}

	if (apiHosts?.has(host || "")) {
		try {
			const response = await fetch(req.clone());
			try {
				event.respondWith(response.clone());
			} catch {}

			const json = await response.json();
			if (json._trace) {
				sendAll({
					code: "trace",
					trace: json._trace,
				});
			}
		} catch (e) {
			console.error(e);
			//Wasn't meant to be ig lol
		}
		return;
	}

	if (req.method === "POST") {
		return;
	}
	if (new URL(req.url).pathname.startsWith("/api/")) {
		return;
	}
	try {
		event.respondWith(getfile(req));
	} catch (e) {
		console.error(e);
	}
});
const ports = new Set<MessagePort>();
let dev = false;
let apiHosts: Set<string> | void;
const rMap = new Map<string, MessagePort>();
function listenToPort(port: MessagePort) {
	function sendMessage(message: messageFrom) {
		port.postMessage(message);
	}
	port.onmessage = async (e) => {
		const data = e.data as messageTo;
		switch (data.code) {
			case "ping": {
				sendMessage({
					code: "pong",
					count: ports.size,
				});
				break;
			}
			case "close": {
				ports.delete(port);
				break;
			}
			case "replace": {
				//@ts-ignore-error Just the type or wrong or something
				self.skipWaiting();
				break;
			}
			case "CheckUpdate": {
				console.log("[SW] CheckUpdate received");
				checkedrecently = false;
				if (!(await checkCache())) {
					sendMessage({
						code: "updates",
						updates: false,
					});
				}

				break;
			}
			case "isValid": {
				sendMessage({code: "isValid", url: data.url, valid: !!toPathNoDefault(data.url)});
				break;
			}
			case "isDev": {
				const refetch = !dev && data.dev;
				dev = data.dev;
				if (refetch) {
					getAllFiles();
				}
				break;
			}
			case "apiUrls": {
				if (data.hosts) {
					apiHosts = new Set(data.hosts);
				} else {
					apiHosts = undefined;
				}
				break;
			}
			case "canRefresh": {
				rMap.set(data.host, port);
				break;
			}
			case "refreshedUrl": {
				const res = promURLMap.get(data.oldurl);
				if (res) {
					res(data.url);
					promURLMap.delete(data.oldurl);
				}
				break;
			}
			case "clearCdnCache": {
				void caches.delete("cdn");
				break;
			}
		}
	};
	port.addEventListener("close", () => {
		ports.delete(port);
	});
}
self.addEventListener("message", (message) => {
	const data = message.data;
	switch (data.code) {
		case "setMode":
			enabled = data.data;
			break;
		case "ForceClear":
			deleteoldcache();
			break;
		case "clearCdnCache":
			caches.delete("cdn");
			break;
		case "CheckUpdate": {
			console.log("[SW] CheckUpdate received");
			const event = message as unknown as ExtendableMessageEvent;
			event.waitUntil(
				(async () => {
					checkedrecently = false;
					const update = await checkCache();
					if (!update) {
						event.source?.postMessage({code: "updates", updates: false});
					}
				})(),
			);
			break;
		}
		case "port": {
			const port = data.port as MessagePort;
			console.log("[SW] received message port");
			ports.add(port);
			listenToPort(port);
		}
	}
});

interface PushPayload {
	title?: string;
	body?: string;
	icon?: string;
	badge?: string;
	tag?: string;
	url?: string;
}

const sw = self as unknown as ServiceWorkerGlobalScope;

sw.addEventListener("push", (event: PushEvent) => {
	let payload: PushPayload = {};
	try {
		if (event.data) payload = event.data.json() as PushPayload;
	} catch {
		payload = {body: event.data?.text()};
	}
	event.waitUntil(
		sw.registration.showNotification(payload.title || "Fermo", {
			body: payload.body,
			icon: payload.icon || "/logo.webp",
			badge: payload.badge || "/favicon.ico",
			tag: payload.tag,
			data: {url: payload.url || "/app"},
		}),
	);
});

sw.addEventListener("notificationclick", (event: NotificationEvent) => {
	event.notification.close();
	const data = event.notification.data as {url?: string} | undefined;
	const target = new URL(data?.url || "/app", self.location.origin).href;
	event.waitUntil(
		sw.clients.matchAll({type: "window", includeUncontrolled: true}).then((clients) => {
			const existing = clients.find((client) => client.url.startsWith(self.location.origin));
			if (existing) {
				return existing.navigate(target).then((client) => client?.focus());
			}
			return sw.clients.openWindow(target);
		}),
	);
});
