import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {
	deleteIdb,
	idbDelete,
	idbGet,
	idbGetAllKeys,
	idbSet,
	openIdb,
} from "../src/webpage/utils/storage/idb.js";
import {installFakeIndexedDb, type FakeIndexedDb} from "./helpers/fakeIndexedDb.js";

const DB_NAME = "TestDb";
const STORE = "items";

let fake: FakeIndexedDb;

function open(): Promise<IDBDatabase> {
	return openIdb(DB_NAME, 1, (db) => {
		if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
	});
}

describe("idb helper", () => {
	beforeEach(async () => {
		fake = installFakeIndexedDb();
		await deleteIdb(DB_NAME);
	});

	afterEach(() => {
		fake.restore();
	});

	it("round-trips a value", async () => {
		await idbSet(await open(), STORE, "a", {hello: "world"});
		expect(await idbGet(await open(), STORE, "a")).toEqual({hello: "world"});
	});

	it("resolves undefined for a missing key", async () => {
		expect(await idbGet(await open(), STORE, "nope")).toBeUndefined();
	});

	it("lists the keys of a store", async () => {
		const db = await open();
		await idbSet(db, STORE, "a", 1);
		await idbSet(db, STORE, "b", 2);
		expect((await idbGetAllKeys(db, STORE)).sort()).toEqual(["a", "b"]);
	});

	it("deletes a value", async () => {
		const db = await open();
		await idbSet(db, STORE, "a", 1);
		await idbDelete(db, STORE, "a");
		expect(await idbGet(db, STORE, "a")).toBeUndefined();
	});

	it("reuses a single connection", async () => {
		const db = await open();
		expect(await open()).toBe(db);
		expect(fake.openCount()).toBe(1);
	});

	it("rejects when the open fails, and retries on the next call", async () => {
		fake.knobs.failOpen = true;
		await expect(open()).rejects.toThrow();

		fake.knobs.failOpen = false;
		await expect(open()).resolves.toBeDefined();
	});

	it("rejects when the open is blocked instead of hanging", async () => {
		fake.knobs.blockOpen = true;
		await expect(open()).rejects.toThrow(/blocked/);
	});

	it("rejects an aborted write instead of hanging", async () => {
		const db = await open();
		fake.knobs.abortNextWrite = true;
		await expect(idbSet(db, STORE, "a", 1)).rejects.toThrow(/aborted/);
	});

	it("rejects a failing put request", async () => {
		const db = await open();
		fake.knobs.failNextPut = true;
		await expect(idbSet(db, STORE, "a", 1)).rejects.toThrow(/put failed/);
	});

	it("rejects on an unknown store instead of hanging", async () => {
		const db = await open();
		await expect(idbGet(db, "missing-store", "a")).rejects.toThrow(/No store/);
	});

	it("keeps working after a failed write", async () => {
		const db = await open();
		fake.knobs.abortNextWrite = true;
		await expect(idbSet(db, STORE, "a", 1)).rejects.toThrow();
		fake.knobs.abortNextWrite = false;
		await expect(idbSet(db, STORE, "a", 2)).resolves.toBeUndefined();
		expect(await idbGet(db, STORE, "a")).toBe(2);
	});
});
