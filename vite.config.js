import {defineConfig} from "vite";
import {resolve} from "path";
import {readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync, statSync} from "fs";
import {getVersionInfo} from "./scripts/release-version.mjs";

const {version: FERMO_VERSION, release: FERMO_RELEASE} = getVersionInfo();

const SECURITY_HEADERS = `/*
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://js.hcaptcha.com https://*.hcaptcha.com; style-src 'self' 'unsafe-inline' https:; img-src 'self' data: blob: https:; media-src 'self' blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; frame-src 'self' https://www.youtube.com https://youtube.com https://www.youtube-nocookie.com https://*.hcaptcha.com https://newassets.hcaptcha.com; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: DENY
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=(), usb=()
`;

function generateLangs() {
	const translationsDir = resolve(__dirname, "src/webpage/translations");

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
	const distDir = resolve(__dirname, "dist/webpage");
	const srcDir = resolve(__dirname, "src/webpage");
	const revision = getBuildVersion();
	writeFileSync(resolve(distDir, "getupdates"), revision);
	patchStylesheetCacheBusting(distDir, revision);

	writeFileSync(
		resolve(distDir, "_redirects"),
		`/channels/* /app 200
/invite/* /invite 200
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
	root: resolve(__dirname, "src/webpage"),
	envPrefix: ["VITE_", "FORCELOCALINSTANCE"],

	build: {
		sourcemap: "hidden",
		outDir: resolve(__dirname, "dist/webpage"),
		emptyOutDir: true,
		rollupOptions: {
			input: {
				main: resolve(__dirname, "src/webpage/index.html"),
				app: resolve(__dirname, "src/webpage/app.html"),
				login: resolve(__dirname, "src/webpage/login.html"),
				register: resolve(__dirname, "src/webpage/register.html"),
				invite: resolve(__dirname, "src/webpage/invite.html"),
				reset: resolve(__dirname, "src/webpage/reset.html"),
				template: resolve(__dirname, "src/webpage/template.html"),
				404: resolve(__dirname, "src/webpage/404.html"),
				"oauth2/authorize": resolve(__dirname, "src/webpage/oauth2/authorize.html"),
				"audio/index": resolve(__dirname, "src/webpage/audio/index.html"),
				service: resolve(__dirname, "src/webpage/service.ts"),
			},
			output: {
				entryFileNames: (chunk) =>
					chunk.name === "service" ? "service.js" : "assets/[name]-[hash].js",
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
			"@": resolve(__dirname, "src/webpage"),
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
