import {describe, it, expect} from "vitest";
import {serveFromNetwork, shouldStoreResponse, usesCache} from "../src/webpage/utils/swMode.js";

const PASS_THROUGH_MODES = ["disabled", "unregistered", "false", "", "unknown", "nonsense"];

describe("service worker cache mode", () => {
	it("never serves the cache for non-caching modes", () => {
		for (const mode of PASS_THROUGH_MODES) {
			expect(serveFromNetwork(mode, false)).toBe(true);
			expect(serveFromNetwork(mode, true)).toBe(true);
		}
	});

	it("is cache-first when enabled", () => {
		expect(serveFromNetwork("enabled", false)).toBe(false);
		expect(serveFromNetwork("enabled", true)).toBe(false);
	});

	it("uses the network in offlineOnly until actually offline", () => {
		expect(serveFromNetwork("offlineOnly", false)).toBe(true);
		expect(serveFromNetwork("offlineOnly", true)).toBe(false);
	});

	it("lets only offlineOnly write to the cache on the pass-through path", () => {
		expect(shouldStoreResponse("offlineOnly")).toBe(true);
		for (const mode of PASS_THROUGH_MODES) {
			expect(shouldStoreResponse(mode)).toBe(false);
		}
		expect(shouldStoreResponse("enabled")).toBe(false);
	});

	it("only warms the full app for modes that actually use the cache", () => {
		expect(usesCache("enabled")).toBe(true);
		expect(usesCache("offlineOnly")).toBe(true);
		for (const mode of PASS_THROUGH_MODES) {
			expect(usesCache(mode)).toBe(false);
		}
	});
});
