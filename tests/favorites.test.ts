import {describe, it, expect} from "vitest";
import {Favorites} from "../src/app/favorites.js";

function bareFavorites(): Favorites {
	return Object.create(Favorites.prototype) as Favorites;
}

describe("Favorites gif keys", () => {
	it("uses a stable key for signed instance CDN gif URLs", async () => {
		const favorites = bareFavorites();
		(favorites as any).owner = {info: {cdn: "https://cdn.example"}};
		(favorites as any).gifs = {};
		favorites.save = async () => {};
		const signed = "https://cdn.example/attachments/1/2/a.gif?ex=abc&is=def&hm=ghi";
		const stable = "https://cdn.example/attachments/1/2/a.gif";
		await favorites.favoriteGif(signed, {src: signed, width: 10, height: 10});
		expect(favorites.gifKey(signed)).toBe(stable);
		expect(favorites.hasGif(signed)).toBe(true);
		expect(favorites.hasGif(stable)).toBe(true);
		expect(favorites.favoriteGifs()).toHaveLength(1);
		expect(favorites.favoriteGifs()[0].src).toBe(stable);
		expect(favorites.gifKey("https://gifs.example/a.gif?x=1")).toBe(
			"https://gifs.example/a.gif?x=1",
		);
	});
});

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
