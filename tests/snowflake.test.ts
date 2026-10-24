import {describe, it, expect} from "vitest";
import {SnowFlake} from "../src/webpage/ui/snowflake.js";

describe("SnowFlake", () => {
	it("roundtrips Date -> id -> unix time", () => {
		const date = new Date(1_600_000_000_000);
		const id = SnowFlake.DateToID(date);
		expect(SnowFlake.stringToUnixTime(id)).toBe(date.getTime());
	});

	it("handles recent timestamps", () => {
		const now = Date.now();
		const id = SnowFlake.DateToID(new Date(now));
		const back = SnowFlake.stringToUnixTime(id);
		expect(back).toBeGreaterThanOrEqual(now - 2);
		expect(back).toBeLessThanOrEqual(now + 2);
	});

	it("throws on corrupted ids", () => {
		expect(() => SnowFlake.stringToUnixTime("garbage")).toThrow();
		expect(() => SnowFlake.stringToUnixTime("12not-a-number34")).toThrow();
	});
});
