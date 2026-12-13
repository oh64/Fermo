import {describe, it, expect} from "vitest";
import {isStoreURL, parseThemeMeta} from "../src/services/themes.js";
import {parseStoreManifest} from "../src/services/themeStore.js";

describe("parseStoreManifest", () => {
	it("keeps valid entries", () => {
		const entries = parseStoreManifest({
			themes: [
				{
					name: "Midnight",
					author: "someone",
					description: "Dark blue",
					url: "https://fermo-theme.sbar.fyi/midnight.css",
				},
			],
		});
		expect(entries).toEqual([
			{
				name: "Midnight",
				author: "someone",
				description: "Dark blue",
				url: "https://fermo-theme.sbar.fyi/midnight.css",
			},
		]);
	});

	it("drops entries with a missing name or a non-https url", () => {
		const entries = parseStoreManifest({
			themes: [
				{name: "", url: "https://x.test/a.css"},
				{name: "No URL"},
				{name: "Insecure", url: "http://x.test/a.css"},
				{name: "JS url", url: "javascript:alert(1)"},
				{name: "Good", url: "https://x.test/good.css"},
				"not an object",
			],
		});
		expect(entries).toEqual([
			{name: "Good", author: "", description: "", url: "https://x.test/good.css"},
		]);
	});

	it("tolerates missing optional fields", () => {
		const entries = parseStoreManifest({themes: [{name: "Bare", url: "https://x.test/b.css"}]});
		expect(entries[0].author).toBe("");
		expect(entries[0].description).toBe("");
	});

	it("rejects a payload that is not a themes array", () => {
		expect(() => parseStoreManifest(null)).toThrow();
		expect(() => parseStoreManifest("nope")).toThrow();
		expect(() => parseStoreManifest({})).toThrow();
		expect(() => parseStoreManifest({themes: "nope"})).toThrow();
	});

	it("accepts an empty manifest", () => {
		expect(parseStoreManifest({themes: []})).toEqual([]);
	});
});

describe("isStoreURL", () => {
	it("matches URLs under the store base", () => {
		expect(isStoreURL("https://fermo-theme.sbar.fyi/theme.css")).toBe(true);
		expect(
			isStoreURL("https://fermo-theme.sbar.fyi/nested/theme.css", "https://fermo-theme.sbar.fyi"),
		).toBe(true);
	});

	it("rejects other origins and the bare base", () => {
		expect(isStoreURL("https://evil.test/theme.css")).toBe(false);
		expect(isStoreURL("http://fermo-theme.sbar.fyi/theme.css")).toBe(false);
		expect(isStoreURL("https://fermo-theme.sbar.fyi.evil.test/a.css")).toBe(false);
		expect(isStoreURL("https://fermo-theme.sbar.fyi")).toBe(false);
	});

	it("matches nothing when the store is disabled", () => {
		expect(isStoreURL("https://fermo-theme.sbar.fyi/theme.css", "")).toBe(false);
	});
});

describe("parseThemeMeta", () => {
	it("reads the Description field", () => {
		const meta = parseThemeMeta(`/*!
 * Name: My theme
 * Author: Someone
 * Description: A very blue theme
 * Update: https://x.test/theme.css
 */
body {}`);
		expect(meta.description).toBe("A very blue theme");
		expect(meta.name).toBe("My theme");
		expect(meta.author).toBe("Someone");
		expect(meta.updateURL).toBe("https://x.test/theme.css");
	});

	it("falls back to the provided description", () => {
		const meta = parseThemeMeta("body {}", {name: "X", description: "From the store"});
		expect(meta.description).toBe("From the store");
		expect(parseThemeMeta("body {}").description).toBe("");
	});
});
