import {describe, it, expect} from "vitest";
import {Favorites} from "../src/app/favorites.js";

function bareFavorites(): Favorites {
	return Object.create(Favorites.prototype) as Favorites;
}

describe("Favorites.mixNewOldNetwork", () => {
	it("keeps merging normal keys", () => {
		const favorites = bareFavorites();
		const net = {
			"123": {totalUses: 2, score: 4, recentUses: ["1"]},
		};
		favorites.mixNewOldNetwork({"123": {totalUses: 3, score: 5, recentUses: ["2"]}}, {}, net);
		expect(net["123"].totalUses).toBe(5);
		expect(net["123"].score).toBe(9);
		expect(net["123"].recentUses).toEqual(["2", "1"]);
	});

	it("adds unknown keys", () => {
		const favorites = bareFavorites();
		const net = {};
		const fresh = {totalUses: 1, score: 1, recentUses: ["1"]};
		favorites.mixNewOldNetwork({abc: fresh}, {}, net);
		expect(net["abc"]).toEqual(fresh);
	});

	it("never lets a __proto__ key from json reach Object.prototype", () => {
		const favorites = bareFavorites();
		const newf = JSON.parse('{"__proto__": {"totalUses": 5, "score": 5, "recentUses": []}}') as {
			[key: string]: {totalUses: number; score: number; recentUses: string[]};
		};
		const net = {};
		favorites.mixNewOldNetwork(newf, {}, net);

		const probe = {} as {totalUses?: number; score?: number};
		expect(probe.totalUses).toBeUndefined();
		expect(probe.score).toBeUndefined();
		expect(Object.prototype.hasOwnProperty.call(Object.prototype, "totalUses")).toBe(false);
		expect(Object.prototype.hasOwnProperty.call(Object.prototype, "recentUses")).toBe(false);
	});

	it("never deletes or assigns through a prototype key", () => {
		const favorites = bareFavorites();
		const net = {};
		const newf = JSON.parse('{"__proto__": {"totalUses": 1, "score": 1, "recentUses": []}}');
		const old = JSON.parse('{"__proto__": {"totalUses": 1, "score": 1, "recentUses": []}}');
		expect(() => favorites.mixNewOldNetwork(newf, old, net)).not.toThrow();
		expect(Object.getPrototypeOf(net)).toBe(Object.prototype);
	});
});
