import {defineConfig} from "vite";
import {resolve} from "path";
import {readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync} from "fs";
import {getVersionInfo} from "./scripts/release-version.mjs";

const {version: FERMO_VERSION, release: FERMO_RELEASE} = getVersionInfo();

const ROOT = import.meta.dirname;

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

const buildPlugin = () => ({
	name: "build-files-plugin",
	buildStart() {
		generateLangs();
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
});

export default defineConfig({
	root: resolve(ROOT, "src"),
	envPrefix: ["VITE_", "FORCELOCALINSTANCE"],

	build: {
		sourcemap: "hidden",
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

	plugins: [buildPlugin()],
});
