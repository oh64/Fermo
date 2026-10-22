import {describe, it, expect, vi} from "vitest";
import {readStorageJson, writeStorageJson} from "../src/webpage/utils/storage/json.js";

describe("readStorageJson / writeStorageJson", () => {
	it("roundtrips values", () => {
		writeStorageJson("test-key", {a: 1, b: [2, 3]});
		expect(readStorageJson("test-key", null)).toEqual({a: 1, b: [2, 3]});
	});

	it("falls back on missing key", () => {
		localStorage.removeItem("nope-key");
		expect(readStorageJson("nope-key", "fallback")).toBe("fallback");
	});

	it("falls back on corrupt JSON", () => {
		localStorage.setItem("corrupt-key", "{not valid json");
		expect(readStorageJson("corrupt-key", "fallback")).toBe("fallback");
	});

	it("returns parsed JSON primitives as-is", () => {
		localStorage.setItem("prim-key", "42");
		expect(readStorageJson("prim-key", 0)).toBe(42);
	});

	it("does not throw on write failures", () => {
		const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("QuotaExceeded");
		});
		expect(() => writeStorageJson("boom", {x: 1})).not.toThrow();
		setItem.mockRestore();
	});
});
