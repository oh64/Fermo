import {defineConfig} from "vite";
import {resolve, dirname, isAbsolute} from "path";
import {readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync} from "fs";
import {getVersionInfo} from "./scripts/release-version.mjs";

const {version: FERMO_VERSION, release: FERMO_RELEASE} = getVersionInfo();

const ROOT = import.meta.dirname;

const RM_SOVRAHI = process.env.RM_SOVRAHI === "1";

// Theme store base address, set THEME_STORE_URL="" to disable the store.
const THEME_STORE_URL = process.env.THEME_STORE_URL ?? "https://fermo-theme.sbar.fyi";

const RM_SOVRAHI_STUBS = new Map([
	[resolve(ROOT, "src/utils/sentry.ts"), resolve(ROOT, "src/stubs/rmSovrahi/sentry.ts")],
	[resolve(ROOT, "src/utils/openpanel.ts"), resolve(ROOT, "src/stubs/rmSovrahi/openpanel.ts")],
	[resolve(ROOT, "src/utils/openreplay.ts"), resolve(ROOT, "src/stubs/rmSovrahi/openreplay.ts")],
	[resolve(ROOT, "src/services/sovrahi.ts"), resolve(ROOT, "src/stubs/rmSovrahi/sovrahi.ts")],
	[
		resolve(ROOT, "src/services/translation.ts"),
		resolve(ROOT, "src/stubs/rmSovrahi/translation.ts"),
	],
	[
		resolve(ROOT, "src/services/autoTranslation.ts"),
		resolve(ROOT, "src/stubs/rmSovrahi/autoTranslation.ts"),
	],
]);

function findElementEnd(html, tagStart, tagName) {
	const pattern = new RegExp(`<\\/?${tagName}(?=[\\s>/])`, "g");
	pattern.lastIndex = tagStart;
	let depth = 0;
	let match;
	while ((match = pattern.exec(html))) {
		if (html[match.index + 1] === "/") {
			depth--;
			if (depth === 0) return match.index + match[0].length + 1;
		} else {
			depth++;
		}
	}
	return -1;
}

function stripRmSovrahiElements(html) {
	let result = html;
	let searchFrom = 0;
	for (;;) {
		const marker = result.indexOf("data-rm-sovrahi", searchFrom);
		if (marker === -1) break;
		const tagStart = result.lastIndexOf("<", marker);
		const tagEnd = result.indexOf(">", marker);
		if (tagStart === -1 || tagEnd === -1) break;
		const nameMatch = /^<([a-zA-Z][\w-]*)/.exec(result.slice(tagStart, tagEnd + 1));
		if (!nameMatch) {
			searchFrom = tagEnd + 1;
			continue;
		}
		const end = findElementEnd(result, tagStart, nameMatch[1]);
		if (end === -1) {
			searchFrom = tagEnd + 1;
			continue;
		}
		result = result.slice(0, tagStart) + result.slice(end);
		searchFrom = tagStart;
	}
	return result;
}

const RM_SOVRAHI_REMOVE = Symbol("rmSovrahiRemove");

function sanitizeSovrahiJson(value, key) {
	if (typeof value === "string") {
		if (key === "clientDesc" || key === "wantToHelpTranslate") return value;
		return /sovrahi/i.test(value) ? RM_SOVRAHI_REMOVE : value;
	}
	if (Array.isArray(value)) {
		const out = [];
		for (const item of value) {
			const next = sanitizeSovrahiJson(item, key);
			if (next !== RM_SOVRAHI_REMOVE) out.push(next);
		}
		return out;
	}
	if (value && typeof value === "object") {
		let changed = false;
		const out = {};
		for (const [childKey, childValue] of Object.entries(value)) {
			if (/^openpanel/i.test(childKey)) {
				changed = true;
				continue;
			}
			const next = sanitizeSovrahiJson(childValue, childKey);
			if (next === RM_SOVRAHI_REMOVE) {
				changed = true;
				continue;
			}
			if (next !== childValue) changed = true;
			out[childKey] = next;
		}
		return changed ? out : value;
	}
	return value;
}

const RM_SOVRAHI_CSS_SELECTORS = [
	"#translateTB",
	"#translationStatusDiv",
	"#translationStatusLabel",
	"#autoTranslateDiv",
	"#autoTranslateBtn",
	"@keyframes cap-pulse",
	".messageTranslation",
	".sovrahiAuthDialog",
	".openpanelPromptDialog",
	".openpanelPromptBody",
	".openpanelTrackingWidget",
	".openpanelAnalyticsWidget",
];

function stripCssBlocks(css, selectors) {
	let result = css;
	for (const selector of selectors) {
		let index;
		while ((index = result.indexOf(selector)) !== -1) {
			const open = result.indexOf("{", index);
			if (open === -1) break;
			if (/}/.test(result.slice(index + selector.length, open))) break;
			let depth = 0;
			let end = -1;
			for (let i = open; i < result.length; i++) {
				const char = result[i];
				if (char === "{") depth++;
				else if (char === "}") {
					depth--;
					if (depth === 0) {
						end = i;
						break;
					}
				}
			}
			if (end === -1) break;
			let start = Math.max(result.lastIndexOf("}", index), result.lastIndexOf("{", index)) + 1;
			while (start > 0 && (result[start - 1] === " " || result[start - 1] === "\t")) start--;
			if (start > 0 && result[start - 1] === "\n") start--;
			result = result.slice(0, start) + result.slice(end + 1);
		}
	}
	return result;
}

const rmSovrahiPlugin = () => ({
	name: "rm-sovrahi",
	enforce: "pre",
	buildStart() {
		if (RM_SOVRAHI) {
			console.log("[RM_SOVRAHI] Sovrahi integrations stripped from this build");
		}
	},
	resolveId(source, importer) {
		if (!RM_SOVRAHI || !importer) return null;
		if (!source.startsWith(".") && !isAbsolute(source)) return null;
		const cleanImporter = importer.split("?")[0];
		const absolute = source.startsWith(".") ? resolve(dirname(cleanImporter), source) : source;
		const candidates = [
			absolute,
			absolute.replace(/\.js$/, ".ts"),
			absolute.endsWith(".ts") ? absolute : `${absolute}.ts`,
		];
		for (const candidate of candidates) {
			const stub = RM_SOVRAHI_STUBS.get(candidate);
			if (stub) return stub;
		}
		return null;
	},
	transformIndexHtml(html) {
		return RM_SOVRAHI ? stripRmSovrahiElements(html) : html;
	},
	generateBundle(_options, bundle) {
		if (!RM_SOVRAHI) return;
		for (const output of Object.values(bundle)) {
			if (output.type !== "asset" || !output.fileName.endsWith(".json")) continue;
			const source =
				typeof output.source === "string"
					? output.source
					: Buffer.from(output.source).toString("utf-8");
			let data;
			try {
				data = JSON.parse(source);
			} catch {
				continue;
			}
			const sanitized = sanitizeSovrahiJson(data, "");
			if (sanitized !== data) {
				output.source = JSON.stringify(sanitized, null, "\t");
			}
		}
	},
	closeBundle() {
		if (!RM_SOVRAHI) return;
		const stylesheet = resolve(ROOT, "dist/webpage/style.css");
		if (!existsSync(stylesheet)) return;
		const css = readFileSync(stylesheet, "utf-8");
		const stripped = stripCssBlocks(css, RM_SOVRAHI_CSS_SELECTORS);
		if (stripped !== css) writeFileSync(stylesheet, stripped);
	},
});

const LOCAL = "http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*";
const SECURITY_HEADERS = `/*
  Content-Security-Policy: default-src 'self' ${LOCAL}; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://js.hcaptcha.com https://*.hcaptcha.com; style-src 'self' 'unsafe-inline' https: ${LOCAL}; img-src 'self' data: blob: https: ${LOCAL}; media-src 'self' blob: https: ${LOCAL}; font-src 'self' data: https: ${LOCAL}; connect-src 'self' https: wss: ${LOCAL}; frame-src 'self' https://www.youtube.com https://youtube.com https://www.youtube-nocookie.com https://*.hcaptcha.com https://newassets.hcaptcha.com ${LOCAL}; worker-src 'self' blob: ${LOCAL}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self' ${LOCAL}
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()
`;

function generateLangs() {
	const translationsDir = resolve(ROOT, "src/translations");

	if (!existsSync(translationsDir)) {
		mkdirSync(translationsDir, {recursive: true});
	}

	const langs = {};
	const files = readdirSync(translationsDir).filter((f) => f.endsWith(".json") && f !== "qqq.json");

	for (const file of files) {
		const content = JSON.parse(readFileSync(resolve(translationsDir, file), "utf-8"));
		langs[file] = content.readableName;
	}

	writeFileSync(
		resolve(translationsDir, "langs.js"),
		`export const langs = ${JSON.stringify(langs, null, 2)};`,
	);
}

function getBuildVersion() {
	return FERMO_RELEASE;
}

function listFilesRecursive(dir) {
	/** @type {string[]} */
	const files = [];
	for (const entry of readdirSync(dir)) {
		const fullPath = resolve(dir, entry);
		if (statSync(fullPath).isDirectory()) {
			files.push(...listFilesRecursive(fullPath));
		} else {
			files.push(fullPath);
		}
	}
	return files;
}

// Is is really meh meh but yk yk
function patchStylesheetCacheBusting(distDir, version) {
	const cacheVersion = version.slice(0, 12);
	const versionedStylesheets = new Set(["/style.css", "/themes.css"]);
	const bustScript = `<script>(function(){var v="${cacheVersion}";document.querySelectorAll('link[rel="stylesheet"]').forEach(function(l){var h=l.getAttribute("href");if(!h) return;var u=new URL(h,location.href);if(!["/style.css","/themes.css"].includes(u.pathname))return;if(u.searchParams.get("v")===v)return;u.searchParams.set("v",v);l.setAttribute("href",u.pathname+u.search);});})();</script>`;
	for (const file of listFilesRecursive(distDir)) {
		if (!file.endsWith(".html")) continue;
		let html = readFileSync(file, "utf-8");
		let changed = false;
		html = html.replace(/href="([^"]+\.css(?:\?[^"]*)?)"/g, (match, href) => {
			let pathname = href;
			try {
				pathname = new URL(href, "http://localhost").pathname;
			} catch {
				pathname = href.split("?")[0];
			}
			if (!versionedStylesheets.has(pathname)) return match;
			changed = true;
			return `href="${pathname}?v=${cacheVersion}"`;
		});
		if (!html.includes("fermoStylesheetBust")) {
			const patched = html.replace(
				/(<link href="\/(?:style|themes)\.css[^"]*" rel="stylesheet"[^>]*>)/,
				`${bustScript}<!--fermoStylesheetBust-->\n$1`,
			);
			if (patched !== html) {
				html = patched;
				changed = true;
			}
		}
		if (changed) writeFileSync(file, html);
	}
}

function generateBuildFiles() {
	const distDir = resolve(ROOT, "dist/webpage");
	const srcDir = resolve(ROOT, "src");
	const revision = getBuildVersion();
	writeFileSync(resolve(distDir, "getupdates"), revision);
	patchStylesheetCacheBusting(distDir, revision);

	writeFileSync(
		resolve(distDir, "_redirects"),
		`/channels/* /app 200
/invite/* /invite 200
/quickcss /quickcss 200
/template/* /template 200`,
	);

	writeFileSync(resolve(distDir, "_headers"), SECURITY_HEADERS);

	const legacyRuntimeFiles = ["emoji.bin", "manifest.json"];
	for (const file of legacyRuntimeFiles) {
		const srcPath = resolve(srcDir, file);
		const distPath = resolve(distDir, file);
		if (existsSync(srcPath)) {
			writeFileSync(distPath, readFileSync(srcPath));
		}
	}
}

const rewriteAppPaths = (req) => {
	const path = (req.url || "").split("?")[0];
	const matches = (prefix) => path === prefix || path.startsWith(prefix + "/");
	if (matches("/channels")) {
		req.url = "/app.html";
	} else if (matches("/invite")) {
		req.url = "/invite.html";
	} else if (matches("/quickcss")) {
		req.url = "/quickcss.html";
	} else if (matches("/template")) {
		req.url = "/template.html";
	}
};

function parseReplaySampleRate(raw, fallback) {
	if (raw === undefined || String(raw).trim() === "") return fallback;
	const parsed = Number(raw);
	if (!Number.isFinite(parsed) || parsed <= 0) return 0;
	return Math.min(parsed, 1);
}

function warnIfDualSessionReplay(env) {
	if (RM_SOVRAHI) return;
	const opReplayRate = parseReplaySampleRate(env.VITE_OP_REPLAY_SAMPLE_RATE, 0);
	const opReplayEnabled = Boolean(env.VITE_OP_CLIENT_ID && env.VITE_OP_API_URL && opReplayRate > 0);
	const openReplayRate = parseReplaySampleRate(env.VITE_OPENREPLAY_SAMPLE_RATE, 1);
	const openReplayEnabled = Boolean(
		env.VITE_OPENREPLAY_PROJECT_KEY?.trim() &&
		env.VITE_OPENREPLAY_INGEST_POINT?.trim() &&
		openReplayRate > 0,
	);
	if (opReplayEnabled && openReplayEnabled) {
		console.warn(
			`[WARN] Both OpenPanel session replay (VITE_OP_REPLAY_SAMPLE_RATE=${opReplayRate}) and OpenReplay (VITE_OPENREPLAY_SAMPLE_RATE=${openReplayRate}) are enabled at the same time. Consider setting VITE_OP_REPLAY_SAMPLE_RATE=0 to avoid duplicate recording overhead.`,
		);
	}
}

const buildPlugin = () => {
	let resolvedEnv = process.env;
	return {
		name: "build-files-plugin",
		configResolved(config) {
			resolvedEnv = config.env;
		},
		buildStart() {
			generateLangs();
			warnIfDualSessionReplay(resolvedEnv);
		},
		configureServer(server) {
			generateLangs();
			server.middlewares.use((req, _res, next) => {
				rewriteAppPaths(req);
				next();
			});
		},
		configurePreviewServer(server) {
			generateLangs();
			server.middlewares.use((req, _res, next) => {
				rewriteAppPaths(req);
				next();
			});
		},
		closeBundle() {
			generateBuildFiles();
		},
	};
};

export default defineConfig({
	root: resolve(ROOT, "src"),
	envPrefix: ["VITE_", "FORCELOCALINSTANCE"],

	build: {
		sourcemap: RM_SOVRAHI ? false : "hidden",
		outDir: resolve(ROOT, "dist/webpage"),
		emptyOutDir: true,
		rollupOptions: {
			input: {
				main: resolve(ROOT, "src/index.html"),
				app: resolve(ROOT, "src/app.html"),
				login: resolve(ROOT, "src/login.html"),
				register: resolve(ROOT, "src/register.html"),
				invite: resolve(ROOT, "src/invite.html"),
				quickcss: resolve(ROOT, "src/quickcss.html"),
				reset: resolve(ROOT, "src/reset.html"),
				template: resolve(ROOT, "src/template.html"),
				404: resolve(ROOT, "src/404.html"),
				"oauth2/authorize": resolve(ROOT, "src/oauth2/authorize.html"),
				"audio/index": resolve(ROOT, "src/audio/index.html"),
				service: resolve(ROOT, "src/worker/service.ts"),
				dirrWorker: resolve(ROOT, "src/worker/dirrWorker.ts"),
			},
			output: {
				entryFileNames: (chunk) => {
					if (chunk.name === "service") return "service.js";
					if (chunk.name === "dirrWorker") return "worker/dirrWorker.js";
					return "assets/[name]-[hash].js";
				},
				manualChunks(id) {
					if (id.includes("node_modules/@sentry")) return "sentry";
					if (id.includes("node_modules/@openpanel")) return "openpanel";
					if (id.includes("node_modules/@openreplay")) return "openreplay";
					if (id.includes("node_modules/cap-widget")) return "cap";
					return undefined;
				},
			},
		},
	},

	resolve: {
		alias: {
			"@": resolve(ROOT, "src"),
		},
	},

	define: {
		__FERMO_VERSION__: JSON.stringify(FERMO_VERSION),
		__FERMO_RELEASE__: JSON.stringify(FERMO_RELEASE),
		__RM_SOVRAHI__: JSON.stringify(RM_SOVRAHI),
		__THEME_STORE_URL__: JSON.stringify(THEME_STORE_URL),
	},

	preview: {
		host: "0.0.0.0",
		port: Number(process.env.PORT) || 8080,
		strictPort: true,
		allowedHosts: true,
	},

	server: {
		port: 8080,
		host: true,
		hmr: {
			overlay: true,
		},
		middlewareMode: false,
	},

	appType: "spa",

	plugins: [buildPlugin(), rmSovrahiPlugin()],
});
