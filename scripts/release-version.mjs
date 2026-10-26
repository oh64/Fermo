import {readFileSync} from "node:fs";
import {execSync} from "node:child_process";
import {pathToFileURL} from "node:url";

function gitHead() {
	try {
		return execSync("git rev-parse HEAD", {
			encoding: "utf-8",
			stdio: ["ignore", "pipe", "ignore"],
		}).trim();
	} catch {
		return "";
	}
}

export function getVersionInfo() {
	const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf-8"));

	const version = (process.env.VER || pkg.version).trim();
	const sha = (process.env.SHA || gitHead()).trim();
	const sha7 = sha ? sha.slice(0, 7) : "";

	return {
		version,
		sha7,
		release: sha7 ? `${version}+${sha7}` : version,
	};
}

// `node scripts/release-version.mjs [version|release|sha7]`
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const info = getVersionInfo();
	const key = process.argv[2];
	process.stdout.write(key === undefined ? info.release : String(info[key] ?? ""));
}
