import {defineConfig} from "vitest/config";
import {fileURLToPath, URL} from "node:url";
import {getVersionInfo} from "./scripts/release-version.mjs";

const {version, release} = getVersionInfo();

export default defineConfig({
	resolve: {
		alias: {
			"@": fileURLToPath(new URL("./src", import.meta.url)),
		},
	},
	define: {
		__FERMO_VERSION__: JSON.stringify(version),
		__FERMO_RELEASE__: JSON.stringify(release),
		__RM_SOVRAHI__: JSON.stringify(process.env.RM_SOVRAHI === "1"),
		__THEME_STORE_URL__: JSON.stringify(
			process.env.THEME_STORE_URL ?? "https://fermo-theme.sbar.fyi",
		),
	},
	test: {
		environment: "jsdom",
		include: ["tests/**/*.test.ts"],
	},
});
