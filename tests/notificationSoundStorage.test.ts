import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {deleteIdb} from "../src/webpage/utils/storage/idb.js";
import {
	deleteSound,
	getSoundBlob,
	listSoundKeys,
	migrateDataUrlSounds,
	saveSoundBlob,
} from "../src/webpage/utils/storage/notificationSoundStorage.js";
import {installFakeIndexedDb, type FakeIndexedDb} from "./helpers/fakeIndexedDb.js";

const DB_NAME = "FermoNotificationSounds";
const DATA_URL = "data:audio/mpeg;base64,AAAA";

let fake: FakeIndexedDb;

function stubFetchWithAudio() {
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => ({blob: async () => new Blob(["audio"], {type: "audio/mpeg"})})),
	);
}

describe("notificationSoundStorage", () => {
	beforeEach(async () => {
		fake = installFakeIndexedDb();
		await deleteIdb(DB_NAME);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		fake.restore();
	});

	it("stores and reads back a blob", async () => {
		const blob = new Blob(["audio"], {type: "audio/mpeg"});
		await saveSoundBlob("mine", blob);
		expect(await getSoundBlob("mine")).toBe(blob);
	});

	it("resolves undefined for a sound that isn't stored", async () => {
		expect(await getSoundBlob("missing")).toBeUndefined();
	});

	it("lists the stored sounds", async () => {
		await saveSoundBlob("a", new Blob(["a"]));
		await saveSoundBlob("b", new Blob(["b"]));
		expect((await listSoundKeys()).sort()).toEqual(["a", "b"]);
	});

	it("deletes a sound", async () => {
		await saveSoundBlob("mine", new Blob(["a"]));
		await deleteSound("mine");
		expect(await getSoundBlob("mine")).toBeUndefined();
	});

	describe("migrateDataUrlSounds", () => {
		it("moves data urls into IndexedDB and rewrites the path", async () => {
			stubFetchWithAudio();
			const sounds = [{name: "mine", path: DATA_URL}];

			expect(await migrateDataUrlSounds(sounds)).toBe(1);

			expect(sounds[0].path).toBe("idb://mine");
			expect(await getSoundBlob("mine")).toBeDefined();
		});

		it("leaves paths that are not data urls untouched", async () => {
			const sounds = [{name: "Default", path: "/audio/sounds/Default.ogg"}];

			expect(await migrateDataUrlSounds(sounds)).toBe(0);

			expect(sounds[0].path).toBe("/audio/sounds/Default.ogg");
		});

		it("keeps the data url when the write fails, so the sound survives", async () => {
			stubFetchWithAudio();
			fake.knobs.abortNextWrite = true;
			const sounds = [{name: "mine", path: DATA_URL}];

			expect(await migrateDataUrlSounds(sounds)).toBe(0);

			expect(sounds[0].path).toBe(DATA_URL);
			expect(await getSoundBlob("mine")).toBeUndefined();
		});

		it("does not throw on entries without a path (multiple format)", async () => {
			const sounds = [{name: "broken"}] as {name: string; path?: string}[];

			await expect(migrateDataUrlSounds(sounds)).resolves.toBe(0);
		});

		it("migrates the multi-path format", async () => {
			stubFetchWithAudio();
			const sounds = [{name: "mine", paths: [DATA_URL, "/audio/ok.ogg"]}] as {
				name: string;
				paths: string[];
			}[];

			expect(await migrateDataUrlSounds(sounds)).toBe(1);
			expect(sounds[0].paths).toEqual(["idb://mine"]);
		});
	});
});
