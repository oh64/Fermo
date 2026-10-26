import {idbDelete, idbGet, idbGetAllKeys, idbSet, openIdb} from "./idb.js";

const DB_NAME = "FermoNotificationSounds";
const DB_VERSION = 1;
const STORE_NAME = "sounds";

function db(): Promise<IDBDatabase> {
	return openIdb(DB_NAME, DB_VERSION, (d) => {
		if (!d.objectStoreNames.contains(STORE_NAME)) {
			d.createObjectStore(STORE_NAME);
		}
	});
}

export async function saveSoundBlob(key: string, blob: Blob): Promise<void> {
	await idbSet(await db(), STORE_NAME, key, blob);
}

export async function getSoundBlob(key: string): Promise<Blob | undefined> {
	return idbGet<Blob>(await db(), STORE_NAME, key);
}

export async function deleteSound(key: string): Promise<void> {
	await idbDelete(await db(), STORE_NAME, key);
}

export async function listSoundKeys(): Promise<string[]> {
	const keys = await idbGetAllKeys(await db(), STORE_NAME);
	return keys.filter((key): key is string => typeof key === "string");
}

type SoundEntry = {name: string; path?: string; paths?: string[]};

function dataPaths(sound: SoundEntry): string[] {
	if (sound.path?.startsWith("data:")) return [sound.path];
	if (sound.paths) return sound.paths.filter((path) => path.startsWith("data:"));
	return [];
}

export async function migrateDataUrlSounds(sounds: SoundEntry[]): Promise<number> {
	let migrated = 0;
	for (const sound of sounds) {
		const paths = dataPaths(sound);
		if (paths.length === 0) continue;

		try {
			let ok = true;
			for (const path of paths) {
				const blob = await (await fetch(path)).blob();
				await saveSoundBlob(sound.name, blob);
				if (!(await getSoundBlob(sound.name))) ok = false;
			}
			if (!ok) throw new Error("The sound could not be read back from IndexedDB");

			if (sound.path) sound.path = "idb://" + sound.name;
			if (sound.paths) sound.paths = ["idb://" + sound.name];
			migrated++;
		} catch (error) {
			console.warn("[notificationSound] Failed to migrate sound", sound.name, error);
		}
	}
	return migrated;
}
