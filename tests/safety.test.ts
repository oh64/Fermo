import {describe, it, expect} from "vitest";
import {
	isUnsafeJsonKey,
	isAssignableJsonKey,
	parseLinkUrl,
	parseWsUrl,
	isHttpUrl,
	originMatches,
} from "../src/utils/safety.js";

class Fixture {
	name = "field";
	get localuser() {
		return null;
	}
	method() {
		return 1;
	}
}

describe("isUnsafeJsonKey", () => {
	it("rejects prototype-pollution keys", () => {
		expect(isUnsafeJsonKey("__proto__")).toBe(true);
		expect(isUnsafeJsonKey("prototype")).toBe(true);
		expect(isUnsafeJsonKey("constructor")).toBe(true);
	});
	it("allows normal keys", () => {
		expect(isUnsafeJsonKey("name")).toBe(false);
		expect(isUnsafeJsonKey("roles")).toBe(false);
	});
});

describe("isAssignableJsonKey", () => {
	const fixture = new Fixture();
	it("allows plain fields", () => {
		expect(isAssignableJsonKey(fixture, "name")).toBe(true);
		expect(isAssignableJsonKey(fixture, "nick")).toBe(true);
	});
	it("rejects prototype methods and getters", () => {
		expect(isAssignableJsonKey(fixture, "method")).toBe(false);
		expect(isAssignableJsonKey(fixture, "localuser")).toBe(false);
		expect(isAssignableJsonKey(fixture, "constructor")).toBe(false);
	});
});

describe("parseLinkUrl", () => {
	it("accepts http/https/mailto", () => {
		expect(parseLinkUrl("https://example.com")?.href).toBe("https://example.com/");
		expect(parseLinkUrl("http://example.com")?.protocol).toBe("http:");
		expect(parseLinkUrl("mailto:a@b.c")?.protocol).toBe("mailto:");
	});
	it("rejects dangerous schemes", () => {
		expect(parseLinkUrl("javascript:alert(1)")).toBeNull();
		expect(parseLinkUrl("data:text/html,<svg onload=alert(1)>")).toBeNull();
		expect(parseLinkUrl("vbscript:x")).toBeNull();
		expect(parseLinkUrl("file:///etc/passwd")).toBeNull();
	});
	it("rejects garbage", () => {
		expect(parseLinkUrl("not a url")).toBeNull();
		expect(parseLinkUrl(undefined)).toBeNull();
	});
});

describe("isHttpUrl", () => {
	it("only accepts http(s)", () => {
		expect(isHttpUrl("https://x.com")).toBe(true);
		expect(isHttpUrl("http://x.com")).toBe(true);
		expect(isHttpUrl("blob:abc")).toBe(false);
		expect(isHttpUrl("data:x")).toBe(false);
		expect(isHttpUrl(undefined)).toBe(false);
	});
});

describe("parseWsUrl", () => {
	it("accepts ws and wss", () => {
		expect(parseWsUrl("wss://gateway.example")?.origin).toBe("wss://gateway.example");
		expect(parseWsUrl("ws://localhost:3001")?.origin).toBe("ws://localhost:3001");
	});
	it("rejects non-ws schemes and invalid urls", () => {
		expect(parseWsUrl("https://gateway.example")).toBeNull();
		expect(parseWsUrl("javascript:alert(1)")).toBeNull();
		expect(parseWsUrl("not a url")).toBeNull();
		expect(parseWsUrl(undefined)).toBeNull();
	});
});

describe("originMatches", () => {
	it("matches same origin and ignores malformed bases", () => {
		expect(originMatches(new URL("https://x.com/a/b"), ["https://x.com"])).toBe(true);
		expect(originMatches(new URL("https://x.com/a"), ["https://y.com"])).toBe(false);
		expect(originMatches(new URL("https://x.com/a"), ["not a url"])).toBe(false);
	});
});
