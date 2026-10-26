import {defineConfig} from "vitest/config";
import {fileURLToPath, URL} from "node:url";
import {getVersionInfo} from "./scripts/release-version.mjs";

const {version, release} = getVersionInfo();

export default defineConfig({
	resolve: {
		alias: {
			"@": fileURLToPath(new URL("./src/webpage", import.meta.url)),
		},
	},
	define: {
		__FERMO_VERSION__: JSON.stringify(version),
		__FERMO_RELEASE__: JSON.stringify(release),
	},
	test: {
		environment: "jsdom",
		include: ["tests/**/*.test.ts"],
	},
});
