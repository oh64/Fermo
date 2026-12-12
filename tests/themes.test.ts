import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {deleteIdb} from "../src/utils/storage/idb.js";
import {refreshThemes, saveTheme} from "../src/services/themes.js";
import {installFakeIndexedDb, type FakeIndexedDb} from "./helpers/fakeIndexedDb.js";

const DB_NAME = "fermo-interface";

function theme(css: string) {
	return {name: css, author: "", fermoVersion: "", updateURL: "", css, enabled: true};
}

describe("refreshThemes", () => {
	let fake: FakeIndexedDb;

	beforeEach(async () => {
		fake = installFakeIndexedDb();
		await deleteIdb(DB_NAME);
	});

	afterEach(() => {
		fake.restore();
	});

	it("emits @import-only themes first, since @import is ignored anywhere else", async () => {
		await saveTheme(theme(".regular {color: red}"));
		await saveTheme(theme('@import url("https://example.com/theme.css");'));
		await refreshThemes();

		const applied = document.getElementById("fermoThemes")?.textContent ?? "";
		expect(applied.trim().startsWith("@import")).toBe(true);
		expect(applied).toContain(".regular {color: red}");
	});

	it("drops disabled themes", async () => {
		await saveTheme({...theme(".on {color: red}"), name: "on"});
		await saveTheme({...theme(".off {color: red}"), name: "off", enabled: false});
		await refreshThemes();

		const applied = document.getElementById("fermoThemes")?.textContent ?? "";
		expect(applied).toContain(".on {color: red}");
		expect(applied).not.toContain(".off {color: red}");
	});
});
