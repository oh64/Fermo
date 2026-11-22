import {describe, expect, it} from "vitest";
import {
	computeHotspots,
	computeStats,
	extractTraceArray,
	findInTrace,
	flattenSubtree,
	navigate,
	pairCalls,
	selfMicrosOf,
	type trace,
} from "../src/worker/traceParseProtocol";

const nested: trace = [
	"GET /channels",
	{
		micros: 1000,
		calls: [
			"db",
			{micros: 600, calls: ["query", {micros: 500}]},
			"serialize",
			{micros: 200},
		],
	},
];

describe("extractTraceArray", () => {
	it("accepts a bare trace array", () => {
		const result = extractTraceArray([nested]);
		expect(result.ok).toBe(true);
		if (result.ok) expect(result.entries.length).toBe(1);
	});

	it("accepts a single top-level tuple (non-Discord dumps)", () => {
		const result = extractTraceArray(nested);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.entries.length).toBe(1);
		expect(result.entries[0][0]).toBe("GET /channels");
		expect(result.entries[0][1].micros).toBe(1000);
	});

	it("accepts generic node objects with name/children aliases", () => {
		const result = extractTraceArray({
			name: "build",
			durationMs: 12,
			children: [
				{name: "compile", durationMs: 8},
				{name: "link", durationMs: 4, children: [{label: "ld", micros: 500}]},
			],
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.entries.length).toBe(1);
		const [name, obj] = result.entries[0];
		expect(name).toBe("build");
		expect(obj.micros).toBe(12000); // ms converted to micros
		const pairs = pairCalls(obj.calls);
		expect(pairs.map((p) => p.name)).toEqual(["compile", "link"]);
		expect(pairs[0].val.micros).toBe(8000);
		const deep = pairCalls(pairs[1].val.calls);
		expect(deep[0].name).toBe("ld");
		expect(deep[0].val.micros).toBe(500);
	});

	it("accepts lists of generic node objects", () => {
		const result = extractTraceArray([
			{label: "one", micros: 10},
			{label: "two", micros: 20},
		]);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.entries.map((e) => e[0])).toEqual(["one", "two"]);
	});

	it("accepts {_trace: [...]} and {d: {_trace: [...]}}", () => {
		expect(extractTraceArray({_trace: [nested]}).ok).toBe(true);
		expect(extractTraceArray({d: {_trace: [nested]}}).ok).toBe(true);
	});

	it("rejects non-trace payloads with a message", () => {
		expect(extractTraceArray({foo: "bar"})).toMatchObject({ok: false});
		expect(extractTraceArray("nope")).toMatchObject({ok: false});
		expect(extractTraceArray([])).toMatchObject({ok: false});
		expect(extractTraceArray([{bad: true}])).toMatchObject({ok: false});
		expect(extractTraceArray([[42, {micros: 1}]])).toMatchObject({ok: false});
	});
});

describe("pairCalls", () => {
	it("pairs names with the following objects in order", () => {
		const pairs = pairCalls(nested[1].calls);
		expect(pairs.map((p) => p.name)).toEqual(["db", "serialize"]);
		expect(pairs[0].val.micros).toBe(600);
	});

	it("tolerates orphan names and objects", () => {
		expect(pairCalls([{micros: 1}])[0].name).toBe("?");
		expect(pairCalls(["onlyname"]).length).toBe(0);
		expect(pairCalls(undefined).length).toBe(0);
	});
});

describe("navigate", () => {
	it("walks child indices", () => {
		const entries = [nested];
		expect(navigate(entries, [0])?.[0]).toBe("GET /channels");
		expect(navigate(entries, [0, 0])?.[0]).toBe("db");
		expect(navigate(entries, [0, 0, 0])?.[0]).toBe("query");
		expect(navigate(entries, [0, 1])?.[0]).toBe("serialize");
	});

	it("returns undefined for bad paths", () => {
		const entries = [nested];
		expect(navigate(entries, [5])).toBeUndefined();
		expect(navigate(entries, [0, 9])).toBeUndefined();
		expect(navigate(entries, [])).toBeUndefined();
	});
});

describe("computeStats", () => {
	it("sums totals, nodes and depth", () => {
		const stats = computeStats([nested], 1234);
		expect(stats.bytes).toBe(1234);
		expect(stats.entries).toBe(1);
		expect(stats.totalMicros).toBe(1000);
		expect(stats.nodeCount).toBe(4);
		expect(stats.maxDepth).toBe(3);
	});
});

describe("selfMicrosOf", () => {
	it("subtracts children from the node total", () => {
		expect(selfMicrosOf(nested[1])).toBe(200); // 1000 - (600 + 200)
		expect(selfMicrosOf(nested[1].calls![1] as never)).toBe(100); // db: 600 - 500
		expect(selfMicrosOf(nested[1].calls![3] as never)).toBe(200); // serialize leaf
	});

	it("clamps negative overflow to zero", () => {
		expect(selfMicrosOf({micros: 10, calls: ["a", {micros: 500}]})).toBe(0);
	});
});

describe("computeHotspots", () => {
	it("ranks nodes by self time with chain and path", () => {
		const top = computeHotspots([nested], 10);
		expect(top.map((h) => h.name)).toEqual(["query", "GET /channels", "serialize", "db"]);
		expect(top[0].selfMicros).toBe(500);
		expect(top[0].path).toEqual([0, 0, 0]);
		expect(top[0].chain).toEqual(["GET /channels", "db", "query"]);
		expect(top[0].depth).toBe(3);
	});

	it("keeps only the top K", () => {
		const top = computeHotspots([nested], 2);
		expect(top.length).toBe(2);
		expect(top.map((h) => h.name)).toEqual(["query", "GET /channels"]);
	});
});

describe("findInTrace", () => {
	it("finds the first match from the start", () => {
		const result = findInTrace([nested], "query");
		expect(result.match?.path).toEqual([0, 0, 0]);
		expect(result.seen).toBe(1);
		expect(result.total).toBe(1);
	});

	it("resumes after a previous match", () => {
		const result = findInTrace([nested], "s", [0, 0, 0]);
		expect(result.match?.name).toBe("serialize");
		expect(result.total).toBe(2);
	});

	it("wraps around when nothing follows", () => {
		const result = findInTrace([nested], "db", [0, 0]);
		expect(result.match?.name).toBe("db");
		expect(result.seen).toBe(1);
		expect(result.total).toBe(1);
	});

	it("reports no match", () => {
		const result = findInTrace([nested], "does-not-exist");
		expect(result.match).toBeNull();
		expect(result.total).toBe(0);
	});
});

describe("flattenSubtree", () => {
	it("flattens breadth-first with relative depths", () => {
		const {nodes, truncated} = flattenSubtree([nested], [0], 100);
		expect(truncated).toBe(false);
		expect(nodes.map((n) => n.name)).toEqual([
			"GET /channels",
			"db",
			"serialize",
			"query",
		]);
		expect(nodes.map((n) => n.depth)).toEqual([0, 1, 1, 2]);
		expect(nodes[3].path).toEqual([0, 0, 0]);
		expect(nodes[3].selfMicros).toBe(500);
	});

	it("caps at maxNodes and flags truncation", () => {
		const {nodes, truncated} = flattenSubtree([nested], [0], 2);
		expect(nodes.length).toBe(2);
		expect(truncated).toBe(true);
	});

	it("returns empty for a bad path", () => {
		const {nodes} = flattenSubtree([nested], [9], 10);
		expect(nodes.length).toBe(0);
	});
});
