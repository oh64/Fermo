import {getPreferences, setPreferences, UserPreferences} from "./storage/userPreferences.js";
import {
	deleteSound,
	getSoundBlob,
	migrateDataUrlSounds,
	saveSoundBlob,
} from "./storage/notificationSoundStorage.js";

export type NotificationSoundConfig = {
	name: string;
} & (
	| {type: "single"; path: string}
	| {type: "multiple"; paths: string[]}
	| {type: "segments"; path: string; segments: [number, number][]} // How? why? pizza! you may ask??? well [start, duration] is your awnser!
);

export const BUILTIN_NOTIFICATION_SOUNDS: NotificationSoundConfig[] = [
	{name: "Default", type: "single", path: "/audio/sounds/Default.ogg"},
	{
		name: "Waves",
		type: "segments",
		path: "/audio/sounds/waves.ogg",
		segments: [
			[0.0, 0.4],
			[0.4, 0.4],
			[0.8, 0.4],
			[1.2, 0.4],
		],
	},
	{name: "Meeo", type: "single", path: "/audio/sounds/meeo.mp3"},
];

const ACCEPTED_AUDIO_TYPES = new Set(["audio/mpeg", "audio/mp3", "audio/ogg", "audio/webm"]);
const ACCEPTED_AUDIO_EXTENSIONS = /\.(mp3|ogg|webm)$/i;

export class NotificationSoundManager {
	private static context = new AudioContext();
	private static buffers = new Map<string, AudioBuffer>();
	private static loadingBuffers = new Map<string, Promise<AudioBuffer>>();
	private static masterGain = (() => {
		const g = NotificationSoundManager.context.createGain();
		g.gain.value = 1;
		g.connect(NotificationSoundManager.context.destination);
		return g;
	})();
	private static activeSource: AudioBufferSourceNode | null = null;

	static getAvailableSounds(prefs: UserPreferences): NotificationSoundConfig[] {
		return [...BUILTIN_NOTIFICATION_SOUNDS, ...(prefs.customNotificationSounds ?? [])];
	}

	static getSelectedConfig(prefs: UserPreferences): NotificationSoundConfig {
		const sounds = this.getAvailableSounds(prefs);
		return sounds.find((s) => s.name === prefs.notificationSound) ?? BUILTIN_NOTIFICATION_SOUNDS[0];
	}

	static async playFromPreferences(prefs?: UserPreferences) {
		try {
			const p = prefs ?? (await getPreferences());
			await this.play(this.getSelectedConfig(p), p.notificationVolume);
		} catch (e) {
			console.warn("Can't play notification sound from preferences", e);
		}
	}

	static async preload(prefs?: UserPreferences) {
		const p = prefs ?? (await getPreferences());
		const migrated = await migrateDataUrlSounds(p.customNotificationSounds);
		if (migrated > 0) {
			await setPreferences(p);
		}
		const sounds = this.getAvailableSounds(p);
		console.log(
			"Preloading notification sounds:",
			sounds.map((s) => s.name),
		);
		await Promise.all(
			sounds.flatMap((sound) => {
				switch (sound.type) {
					case "single":
					case "segments":
						return this.getBuffer(sound.path);

					case "multiple":
						return sound.paths.map((path) => this.getBuffer(path));
				}
			}),
		);
	}

	private static async loadBuffer(path: string): Promise<AudioBuffer> {
		if (path.startsWith("idb://")) {
			const key = path.slice("idb://".length);
			const blob = await getSoundBlob(key);
			if (!blob) {
				throw new Error(`Notification sound "${key}" is missing from IndexedDB`);
			}
			return this.context.decodeAudioData(await blob.arrayBuffer());
		}
		const response = await fetch(path);
		if (!response.ok) throw new Error(`Could not fetch notification sound: ${path}`);
		return this.context.decodeAudioData(await response.arrayBuffer());
	}

	private static async getBuffer(path: string): Promise<AudioBuffer> {
		const cached = this.buffers.get(path);
		if (cached) return cached;

		const loading = this.loadingBuffers.get(path);
		if (loading) return loading;

		const promise = this.loadBuffer(path)
			.then((buffer) => {
				this.buffers.set(path, buffer);
				return buffer;
			})
			.finally(() => {
				this.loadingBuffers.delete(path);
			});

		this.loadingBuffers.set(path, promise);

		return promise;
	}

	static async play(config?: NotificationSoundConfig, volume = 75) {
		if (!config) {
			config = BUILTIN_NOTIFICATION_SOUNDS[0];
		}

		let audioPath: string;
		let startTime = 0;
		let duration: number | undefined;

		switch (config.type) {
			case "single":
				audioPath = config.path;
				break;

			case "multiple":
				if (config.paths.length === 0) return;
				audioPath = config.paths[Math.floor(Math.random() * config.paths.length)];
				break;

			case "segments":
				if (config.segments.length === 0) return;

				const [start, dur] = config.segments[Math.floor(Math.random() * config.segments.length)];

				audioPath = config.path;
				startTime = start;
				duration = dur;
				break;
		}

		try {
			if (this.context.state === "suspended") {
				await this.context.resume();
			}

			if (this.activeSource) {
				try {
					this.activeSource.stop();
				} catch {}
				this.activeSource = null;
			}

			const buffer = await this.getBuffer(audioPath);

			const source = this.context.createBufferSource();
			source.buffer = buffer;
			source.connect(this.masterGain);

			const gainValue = Math.max(0, Math.min(1, volume / 100));
			const fade = 0.01;
			const when = this.context.currentTime + 0.002;

			this.masterGain.gain.cancelScheduledValues(when);
			this.masterGain.gain.setValueAtTime(0, when);
			this.masterGain.gain.linearRampToValueAtTime(gainValue, when + fade);

			const endTime = when + (duration ?? buffer.duration);
			this.masterGain.gain.setValueAtTime(gainValue, endTime - fade);
			this.masterGain.gain.linearRampToValueAtTime(0, endTime);

			source.start(when, startTime, duration);

			this.activeSource = source;
			source.onended = () => {
				if (this.activeSource === source) {
					this.activeSource = null;
				}
			};
		} catch (e) {
			console.warn("Can't play notification sound", config.name, e);
		}
	}

	static isAcceptedAudioFile(file: File): boolean {
		return ACCEPTED_AUDIO_TYPES.has(file.type) || ACCEPTED_AUDIO_EXTENSIONS.test(file.name);
	}

	static async storeSoundFile(name: string, file: File): Promise<string> {
		await saveSoundBlob(name, file);
		return "idb://" + name;
	}

	/**
	 * Drop a custom sound from the preferences and from IndexedDB
	 * Change to the default sound if the removed one was selected
	 */
	static async removeCustomSound(prefs: UserPreferences, name: string): Promise<void> {
		const index = prefs.customNotificationSounds.findIndex((sound) => sound.name === name);
		if (index === -1) return;

		prefs.customNotificationSounds.splice(index, 1);
		if (prefs.notificationSound === name) {
			prefs.notificationSound = BUILTIN_NOTIFICATION_SOUNDS[0].name;
		}
		this.buffers.delete("idb://" + name);
		this.loadingBuffers.delete("idb://" + name);
		await setPreferences(prefs);

		try {
			await deleteSound(name);
		} catch (error) {
			console.warn("[notificationSound] Could not delete the stored sound", name, error);
		}
	}
}
