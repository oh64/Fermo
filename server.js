#!/usr/bin/env node
import http from "node:http";
import {createReadStream, readFileSync} from "node:fs";
import {stat, realpath} from "node:fs/promises";
import {join, normalize, extname, sep} from "node:path";
import {fileURLToPath} from "node:url";
import process from "node:process";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const ROOT = join(__dirname, "dist", "webpage");
const PORT = Number(process.env.PORT) || Number(process.argv[2]) || 8080;
const HOST = process.env.HOST || "0.0.0.0";

const REWRITES = [
	{prefix: "/channels", target: "app.html"},
	{prefix: "/invite", target: "invite.html"},
	{prefix: "/quickcss", target: "quickcss.html"},
	{prefix: "/template", target: "template.html"},
];

const MIME = {
	html: "text/html; charset=utf-8",
	htm: "text/html; charset=utf-8",
	js: "text/javascript; charset=utf-8",
	mjs: "text/javascript; charset=utf-8",
	cjs: "text/javascript; charset=utf-8",
	css: "text/css; charset=utf-8",
	json: "application/json; charset=utf-8",
	map: "application/json; charset=utf-8",
	xml: "application/xml; charset=utf-8",
	txt: "text/plain; charset=utf-8",
	svg: "image/svg+xml",
	ico: "image/x-icon",
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	bmp: "image/bmp",
	ttf: "font/ttf",
	otf: "font/otf",
	woff: "font/woff",
	woff2: "font/woff2",
	eot: "application/vnd.ms-fontobject",
	mp3: "audio/mpeg",
	ogg: "audio/ogg",
	wav: "audio/wav",
	mp4: "video/mp4",
	webm: "video/webm",
	wasm: "application/wasm",
	pdf: "application/pdf",
	bin: "application/octet-stream",
};

function contentType(file) {
	return MIME[extname(file).slice(1).toLowerCase()] ?? "application/octet-stream";
}

function globToRegExp(pattern) {
	const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^]*");
	return new RegExp("^" + escaped + "$");
}

function parseHeadersFile(text) {
	const rules = [];
	let rule = null;
	for (const rawLine of text.split(/\r?\n/)) {
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith("#")) continue;
		if (/^\S/.test(rawLine)) {
			rule = {regex: globToRegExp(trimmed), headers: {}};
			rules.push(rule);
			continue;
		}
		if (!rule) continue;
		const index = trimmed.indexOf(":");
		if (index <= 0) continue;
		const name = trimmed.slice(0, index).trim().toLowerCase();
		const value = trimmed.slice(index + 1).trim();
		if (name) rule.headers[name] = value;
	}
	return rules;
}

let HEADER_RULES = [];
try {
	HEADER_RULES = parseHeadersFile(readFileSync(join(ROOT, "_headers"), "utf8"));
} catch {
	// No _headers file
}

function headersFor(pathname) {
	const headers = {};
	for (const rule of HEADER_RULES) {
		if (rule.regex.test(pathname)) Object.assign(headers, rule.headers);
	}
	return headers;
}

function cacheControl(pathname, file) {
	if (pathname.startsWith("/assets/")) return "public, max-age=31536000, immutable";
	if (file.endsWith(".html")) return "no-cache";
	return "public, max-age=86400";
}

function stripWeak(etag) {
	return etag.replace(/^W\//, "");
}

function splitIfNoneMatch(value) {
	const parts = [];
	let current = "";
	let quoted = false;
	for (const char of value) {
		if (char === '"') quoted = !quoted;
		if (char === "," && !quoted) {
			parts.push(current);
			current = "";
			continue;
		}
		current += char;
	}
	parts.push(current);
	return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

function isNotModified(req, etag, mtimeMs) {
	const ifNoneMatch = req.headers["if-none-match"];
	if (ifNoneMatch !== undefined) {
		const tags = splitIfNoneMatch(ifNoneMatch);
		if (tags.includes("*")) return true;
		const target = stripWeak(etag);
		return tags.some((tag) => stripWeak(tag) === target);
	}
	const ifModifiedSince = req.headers["if-modified-since"];
	if (ifModifiedSince !== undefined) {
		const since = Date.parse(ifModifiedSince);
		if (!Number.isNaN(since)) {
			return Math.floor(mtimeMs / 1000) * 1000 <= since;
		}
	}
	return false;
}

function sendError(res, status, message) {
	if (res.headersSent) {
		res.destroy();
		return;
	}
	res.writeHead(status, {"content-type": "text/plain; charset=utf-8"});
	res.end(message);
}

async function statFile(file) {
	try {
		return await stat(file);
	} catch {
		return null;
	}
}

async function serve(req, res, file, requestPath, status = 200) {
	const info = await statFile(file);
	if (!info || !info.isFile()) {
		sendError(res, 404, "Not found");
		return;
	}
	const method = req.method || "GET";
	const headers = headersFor(requestPath);

	headers["content-type"] = contentType(file);
	headers["content-length"] = String(info.size);
	headers["last-modified"] = info.mtime.toUTCString();
	const etag = `W/"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`;
	headers["etag"] = etag;
	if (!("cache-control" in headers)) headers["cache-control"] = cacheControl(requestPath, file);

	if (
		status === 200 &&
		(method === "GET" || method === "HEAD") &&
		isNotModified(req, etag, info.mtimeMs)
	) {
		delete headers["content-type"];
		delete headers["content-length"];
		res.writeHead(304, headers);
		res.end();
		return;
	}

	res.writeHead(status, headers);
	if (method === "HEAD") {
		res.end();
		return;
	}
	const stream = createReadStream(file);
	stream.on("error", () => res.destroy());
	stream.pipe(res);
}

async function resolveFile(pathname) {
	let decoded;
	try {
		decoded = decodeURIComponent(pathname);
	} catch {
		return null;
	}
	const candidate = join(ROOT, normalize(decoded));
	if (candidate !== ROOT && !candidate.startsWith(ROOT + sep)) return null;
	const direct = await confinedFile(candidate);
	if (direct) return direct;
	if (!extname(candidate)) return confinedFile(candidate + ".html");
	return null;
}

async function confinedFile(candidate) {
	let real;
	try {
		real = await realpath(candidate);
	} catch {
		return null;
	}
	if (real !== ROOT_REAL && !real.startsWith(ROOT_REAL + sep)) return null;
	try {
		if (!(await stat(real)).isFile()) return null;
	} catch {
		return null;
	}
	return real;
}

async function handle(req, res) {
	const method = req.method || "GET";
	if (method !== "GET" && method !== "HEAD") {
		res.writeHead(405, {"content-type": "text/plain; charset=utf-8", allow: "GET, HEAD"});
		res.end("Method not allowed");
		return;
	}

	let url;
	try {
		url = new URL(req.url || "/", "http://localhost");
	} catch {
		sendError(res, 400, "Bad request");
		return;
	}
	const requestPath = url.pathname;
	const filePath = requestPath === "/" ? "/index.html" : requestPath;

	for (const {prefix, target} of REWRITES) {
		if (filePath === prefix || filePath.startsWith(prefix + "/")) {
			await serve(req, res, join(ROOT, target), requestPath);
			return;
		}
	}

	const file = await resolveFile(filePath);
	if (file) {
		await serve(req, res, file, requestPath);
		return;
	}
	await serve(req, res, join(ROOT, "404.html"), requestPath, 404);
}

let ROOT_REAL = ROOT;
try {
	ROOT_REAL = await realpath(ROOT);
} catch {
	// dist/webpage does not exist yet
}

const server = http.createServer((req, res) => {
	handle(req, res).catch((error) => {
		console.error("Request failed:", error);
		sendError(res, 500, "Internal server error");
	});
});

server.listen(PORT, HOST, () => {
	console.log(`Fermo client running at http://${HOST}:${PORT} (serving ${ROOT})`);
});
