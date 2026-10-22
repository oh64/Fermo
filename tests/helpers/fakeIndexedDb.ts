/**
 * tests
 */

type Store = Map<IDBValidKey, unknown>;
type DbData = {version: number; stores: Map<string, Store>};

export type FakeIndexedDbKnobs = {
	/** Make every `indexedDB.open` fail */
	failOpen?: boolean;
	/** Fire `onblocked` instead of succeeding */
	blockOpen?: boolean;
	/** Abort the next readwrite transaction */
	abortNextWrite?: boolean;
	/** Make the next `put` request fail */
	failNextPut?: boolean;
};

type Listener = (() => void) | null;

class FakeRequest<T> {
	result!: T;
	error: Error | null = null;
	onsuccess: Listener = null;
	onerror: Listener = null;
}

class FakeTransaction {
	error: Error | null = null;
	oncomplete: Listener = null;
	onabort: Listener = null;
	onerror: Listener = null;
	#aborted = false;

	constructor(
		private readonly db: FakeDatabase,
		private readonly storeName: string,
		private readonly knobs: FakeIndexedDbKnobs,
	) {}

	objectStore(name: string) {
		if (name !== this.storeName) throw new Error(`No store "${name}"`);
		return new FakeObjectStore(this, this.db.store(this.storeName), this.knobs);
	}

	#finish(kind: "complete" | "abort" | "error", error?: Error) {
		queueMicrotask(() => {
			if (this.#aborted) return;
			if (kind === "abort" || kind === "error") {
				this.#aborted = true;
				this.error = error ?? new Error("aborted");
			}
			if (kind === "complete") this.oncomplete?.();
			else if (kind === "abort") this.onabort?.();
			else this.onerror?.();
		});
	}

	complete() {
		this.#finish("complete");
	}
	abort(error?: Error) {
		this.#finish("abort", error);
	}
	fail(error?: Error) {
		this.#finish("error", error);
	}
}

class FakeObjectStore {
	constructor(
		private readonly tx: FakeTransaction,
		private readonly store: Store,
		private readonly knobs: FakeIndexedDbKnobs,
	) {}

	get(key: IDBValidKey) {
		const request = new FakeRequest<unknown>();
		queueMicrotask(() => {
			request.result = this.store.get(key);
			request.onsuccess?.();
			this.tx.complete();
		});
		return request;
	}

	put(value: unknown, key: IDBValidKey) {
		const request = new FakeRequest<IDBValidKey>();
		queueMicrotask(() => {
			if (this.knobs.failNextPut) {
				this.knobs.failNextPut = false;
				request.error = new Error("put failed");
				request.onerror?.();
				this.tx.fail(request.error);
				return;
			}
			const previous = this.store.get(key);
			const hadPrevious = this.store.has(key);
			this.store.set(key, value);
			request.result = key;
			request.onsuccess?.();
			if (this.knobs.abortNextWrite) {
				// aborted transaction rolls back
				this.knobs.abortNextWrite = false;
				if (hadPrevious) this.store.set(key, previous);
				else this.store.delete(key);
				this.tx.abort(new Error("write aborted"));
				return;
			}
			this.tx.complete();
		});
		return request;
	}

	delete(key: IDBValidKey) {
		const request = new FakeRequest<void>();
		queueMicrotask(() => {
			this.store.delete(key);
			request.onsuccess?.();
			this.tx.complete();
		});
		return request;
	}

	getAllKeys() {
		const request = new FakeRequest<IDBValidKey[]>();
		queueMicrotask(() => {
			request.result = [...this.store.keys()];
			request.onsuccess?.();
			this.tx.complete();
		});
		return request;
	}
}

class FakeDatabase {
	onversionchange: Listener = null;
	closed = false;
	readonly objectStoreNames: {contains: (name: string) => boolean};

	constructor(
		private readonly data: DbData,
		private readonly knobs: FakeIndexedDbKnobs,
	) {
		this.objectStoreNames = {
			contains: (name: string) => this.data.stores.has(name),
		};
	}

	createObjectStore(name: string) {
		this.data.stores.set(name, new Map());
	}

	store(name: string): Store {
		const store = this.data.stores.get(name);
		if (!store) throw new Error(`No store "${name}"`);
		return store;
	}

	transaction(storeName: string, _mode: IDBTransactionMode) {
		if (this.closed) throw new Error("The database connection is closing");
		if (!this.data.stores.has(storeName)) throw new Error(`No store "${storeName}"`);
		return new FakeTransaction(this, storeName, this.knobs);
	}

	close() {
		this.closed = true;
	}
}

export type FakeIndexedDb = {
	knobs: FakeIndexedDbKnobs;
	openCount: () => number;
	dump: (dbName: string, storeName: string) => Map<IDBValidKey, unknown>;
	restore: () => void;
};

export function installFakeIndexedDb(): FakeIndexedDb {
	const dbs = new Map<string, DbData>();
	let openCount = 0;
	const knobs: FakeIndexedDbKnobs = {};

	const fake = {
		open(name: string, version: number) {
			const request: {
				result: FakeDatabase | null;
				error: Error | null;
				oldVersion: number;
				transaction: null;
				onsuccess: Listener;
				onerror: Listener;
				onblocked: Listener;
				onupgradeneeded: Listener;
			} = {
				result: null,
				error: null,
				oldVersion: 0,
				transaction: null,
				onsuccess: null,
				onerror: null,
				onblocked: null,
				onupgradeneeded: null,
			};

			queueMicrotask(() => {
				if (knobs.failOpen) {
					request.error = new Error("open failed");
					request.onerror?.();
					return;
				}
				if (knobs.blockOpen) {
					request.onblocked?.();
					return;
				}

				let data = dbs.get(name);
				if (!data) {
					data = {version: 0, stores: new Map()};
					dbs.set(name, data);
					request.oldVersion = 0;
				}
				const db = new FakeDatabase(data, knobs);
				request.result = db;
				request.oldVersion = data.version;
				if (data.version < version) {
					data.version = version;
					request.onupgradeneeded?.();
				}
				openCount++;
				request.onsuccess?.();
			});

			return request;
		},
		deleteDatabase(name: string) {
			const request: {onsuccess: Listener; onerror: Listener; onblocked: Listener} = {
				onsuccess: null,
				onerror: null,
				onblocked: null,
			};
			queueMicrotask(() => {
				dbs.delete(name);
				request.onsuccess?.();
			});
			return request;
		},
	};

	(globalThis as unknown as {indexedDB: unknown}).indexedDB = fake;

	return {
		knobs,
		openCount: () => openCount,
		dump: (dbName, storeName) => dbs.get(dbName)?.stores.get(storeName) ?? new Map(),
		restore: () => {
			delete (globalThis as unknown as {indexedDB?: unknown}).indexedDB;
		},
	};
}
