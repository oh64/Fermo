/**
 * IndexedDB.
 */

type UpgradeFn = (db: IDBDatabase) => void;

const connections = new Map<string, Promise<IDBDatabase>>();

export function openIdb(name: string, version: number, upgrade: UpgradeFn): Promise<IDBDatabase> {
	const existing = connections.get(name);
	if (existing) return existing;

	const promise = new Promise<IDBDatabase>((resolve, reject) => {
		let request: IDBOpenDBRequest;
		try {
			request = indexedDB.open(name, version);
		} catch (error) {
			reject(error);
			return;
		}

		request.onupgradeneeded = () => {
			try {
				upgrade(request.result);
			} catch (error) {
				try {
					request.transaction?.abort();
				} catch {
					// ignore
				}
				reject(error);
			}
		};
		request.onsuccess = () => {
			const db = request.result;
			db.onversionchange = () => {
				db.close();
				connections.delete(name);
			};
			resolve(db);
		};
		request.onerror = () =>
			reject(request.error ?? new Error(`Could not open IndexedDB "${name}"`));
		request.onblocked = () =>
			reject(new Error(`Opening IndexedDB "${name}" is blocked by another tab`));
	});

	connections.set(name, promise);
	promise.catch(() => connections.delete(name));
	return promise;
}

/** Read one value, `undefined` when the key is absent */
export function idbGet<T>(
	db: IDBDatabase,
	store: string,
	key: IDBValidKey,
): Promise<T | undefined> {
	return new Promise((resolve, reject) => {
		let tx: IDBTransaction;
		try {
			tx = db.transaction(store, "readonly");
		} catch (error) {
			reject(error);
			return;
		}
		const request = tx.objectStore(store).get(key);
		request.onsuccess = () => resolve(request.result as T | undefined);
		request.onerror = () => reject(request.error ?? new Error("IndexedDB get failed"));
		tx.onabort = () => reject(tx.error ?? new Error("IndexedDB read aborted"));
	});
}

/** Write one value */
export function idbSet(
	db: IDBDatabase,
	store: string,
	key: IDBValidKey,
	value: unknown,
): Promise<void> {
	return new Promise((resolve, reject) => {
		let tx: IDBTransaction;
		try {
			tx = db.transaction(store, "readwrite");
		} catch (error) {
			reject(error);
			return;
		}
		const request = tx.objectStore(store).put(value, key);
		request.onerror = () => reject(request.error ?? new Error("IndexedDB write failed"));
		tx.oncomplete = () => resolve();
		tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
		tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
	});
}

/** Delete one value */
export function idbDelete(db: IDBDatabase, store: string, key: IDBValidKey): Promise<void> {
	return new Promise((resolve, reject) => {
		let tx: IDBTransaction;
		try {
			tx = db.transaction(store, "readwrite");
		} catch (error) {
			reject(error);
			return;
		}
		const request = tx.objectStore(store).delete(key);
		request.onerror = () => reject(request.error ?? new Error("IndexedDB delete failed"));
		tx.oncomplete = () => resolve();
		tx.onabort = () => reject(tx.error ?? new Error("IndexedDB delete aborted"));
		tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete failed"));
	});
}

/** List every key of a store. */
export function idbGetAllKeys(db: IDBDatabase, store: string): Promise<IDBValidKey[]> {
	return new Promise((resolve, reject) => {
		let tx: IDBTransaction;
		try {
			tx = db.transaction(store, "readonly");
		} catch (error) {
			reject(error);
			return;
		}
		const request = tx.objectStore(store).getAllKeys();
		request.onsuccess = () => resolve(request.result as IDBValidKey[]);
		request.onerror = () => reject(request.error ?? new Error("IndexedDB list failed"));
		tx.onabort = () => reject(tx.error ?? new Error("IndexedDB list aborted"));
	});
}

/** Drop a whole database */
export function deleteIdb(name: string): Promise<void> {
	connections.delete(name);
	return new Promise((resolve, reject) => {
		const request = indexedDB.deleteDatabase(name);
		request.onsuccess = () => resolve();
		request.onerror = () => reject(request.error ?? new Error(`Could not delete "${name}"`));
		request.onblocked = () => resolve();
	});
}
