import {describe, expect, it} from "vitest";
import {journal, recordGatewayEvent} from "../src/app/devtools/networkLog";

describe("DevJournal", () => {
	it("caps the ring buffer at 1000 entries, dropping oldest first", () => {
		journal.clear();
		for (let i = 0; i < 1050; i++) {
			journal.push({
				id: journal.takeId(),
				kind: "gateway",
				time: i,
				op: 0,
				payload: {text: "{}", truncated: false},
			});
		}
		expect(journal.entries.length).toBe(1000);
		expect(journal.entries[0].time).toBe(50);
		expect(journal.entries[999].time).toBe(1049);
	});

	it("clears entries", () => {
		journal.clear();
		expect(journal.entries.length).toBe(0);
	});
});

describe("recordGatewayEvent", () => {
	it("truncates payloads over 64KiB", () => {
		journal.clear();
		recordGatewayEvent({op: 0, t: "BIG", d: {blob: "x".repeat(100 * 1024)}});
		const entry = journal.entries[0];
		expect(entry.kind).toBe("gateway");
		if (entry.kind !== "gateway") return;
		expect(entry.payload.truncated).toBe(true);
		expect(entry.payload.text.length).toBeLessThanOrEqual(64 * 1024);
		expect(entry.t).toBe("BIG");
	});

	it("falls back safely on unserializable payloads", () => {
		journal.clear();
		const circular: Record<string, unknown> = {};
		circular.self = circular;
		recordGatewayEvent({op: 1, d: circular});
		const entry = journal.entries[0];
		expect(entry.kind).toBe("gateway");
		if (entry.kind !== "gateway") return;
		expect(entry.payload.text.length).toBeGreaterThan(0);
	});
});
