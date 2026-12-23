import {describe, it, expect, vi, beforeEach, afterEach} from "vitest";
import {
	OPUS_FMTP,
	VOICE_AUDIO_CONSTRAINTS,
	UserVolume,
	Voice,
	VoiceFactory,
} from "../src/app/voice.js";

function createMockAudioContext() {
	const gainNode = {
		gain: {value: 1},
		connect: vi.fn(),
		disconnect: vi.fn(),
	};
	const sourceNode = {
		connect: vi.fn(),
		disconnect: vi.fn(),
	};
	const analyserNode = {
		smoothingTimeConstant: 0,
		fftSize: 0,
		connect: vi.fn(),
		getFloatFrequencyData: vi.fn(),
	};
	const ctx = {
		state: "running",
		destination: {},
		createGain: vi.fn(() => gainNode),
		createMediaStreamSource: vi.fn(() => sourceNode),
		createAnalyser: vi.fn(() => analyserNode),
		resume: vi.fn(async () => {
			ctx.state = "running";
		}),
		close: vi.fn(async () => {
			ctx.state = "closed";
		}),
	};
	return {ctx, gainNode, sourceNode, analyserNode};
}

describe("voice mobile audio config", () => {
	it("disables Opus DTX and uses 20ms minptime with FEC", () => {
		expect(OPUS_FMTP).toContain("usedtx=0");
		expect(OPUS_FMTP).toContain("minptime=20");
		expect(OPUS_FMTP).toContain("useinbandfec=1");
	});

	it("uses mobile-friendly getUserMedia audio constraints", () => {
		expect(VOICE_AUDIO_CONSTRAINTS).toEqual({
			echoCancellation: true,
			noiseSuppression: true,
			autoGainControl: false,
			sampleRate: 48000,
		});
	});
});

describe("UserVolume", () => {
	let origAudio: typeof globalThis.Audio;

	beforeEach(() => {
		origAudio = globalThis.Audio;
		globalThis.Audio = class {
			muted = false;
			srcObject: MediaStream | null = null;
			play = vi.fn(async () => {});
			pause = vi.fn();
		} as unknown as typeof Audio;
	});

	afterEach(() => {
		globalThis.Audio = origAudio;
	});

	it("reuses the shared AudioContext, mutes the backing audio element, and disposes cleanly", () => {
		const {ctx, gainNode, sourceNode} = createMockAudioContext();
		const media = {} as MediaStream;

		const uv = new UserVolume(media, "user-1", ctx as unknown as AudioContext);

		expect(uv.audio.muted).toBe(true);
		expect(uv.audio.srcObject).toBe(media);
		expect(ctx.createMediaStreamSource).toHaveBeenCalledWith(media);
		expect(sourceNode.connect).toHaveBeenCalledWith(gainNode);
		expect(gainNode.connect).toHaveBeenCalledWith(ctx.destination);

		uv.volume = 0.4;
		expect(gainNode.gain.value).toBe(0.4);

		uv.dispose();
		expect(sourceNode.disconnect).toHaveBeenCalledOnce();
		expect(gainNode.disconnect).toHaveBeenCalledOnce();
		expect(uv.audio.pause).toHaveBeenCalledOnce();
		expect(uv.audio.srcObject).toBeNull();
	});
});

describe("Voice", () => {
	let origAudioContext: typeof globalThis.AudioContext;
	let mockAudio: ReturnType<typeof createMockAudioContext>;

	beforeEach(() => {
		mockAudio = createMockAudioContext();
		origAudioContext = globalThis.AudioContext;
		globalThis.AudioContext = class {
			constructor() {
				return mockAudio.ctx;
			}
		} as unknown as typeof AudioContext;
	});

	afterEach(() => {
		globalThis.AudioContext = origAudioContext;
	});

	function createVoice() {
		const factory = new VoiceFactory({id: "me"}, () => {}, true);
		return new Voice("me", {bitrate: 64000}, {url: "voice.example", token: "tok"}, factory);
	}

	it("routes mic track directly to sender.replaceTrack and toggles track.enabled on mute", async () => {
		const voice = createVoice();
		const replaceTrack = vi.fn(async () => {});
		voice.mic = {sender: {replaceTrack, track: null}} as unknown as RTCRtpTransceiver;

		const track = {enabled: true, stop: vi.fn(), kind: "audio"} as unknown as MediaStreamTrack;
		const stream = {getAudioTracks: () => [track]} as unknown as MediaStream;

		await voice.giveMicTrack(stream);

		expect(replaceTrack).toHaveBeenCalledWith(track);
		expect(voice.micTrack).toBe(track);
		expect(track.enabled).toBe(true);

		voice.owner.mute = true;
		voice.updateMute();
		expect(track.enabled).toBe(false);
	});

	it("sends a single op 12 payload with the real audio_ssrc (no spurious 0 reset)", async () => {
		const voice = createVoice();
		const sent: string[] = [];
		voice.ws = {readyState: 1, send: (data: string) => sent.push(data)} as unknown as WebSocket;
		voice.sendWS = (data: string) => sent.push(data);
		const sender = {track: {kind: "audio"}} as unknown as RTCRtpSender;
		voice.ssrcMap.set(sender, 12345);

		await voice.makeOp12(sender);

		expect(sent).toHaveLength(1);
		const payload = JSON.parse(sent[0]);
		expect(payload.op).toBe(12);
		expect(payload.d.audio_ssrc).toBe(12345);
	});

	it("disposes UserVolume entries and closes shared AudioContext on leave", async () => {
		const origAudio = globalThis.Audio;
		globalThis.Audio = class {
			muted = false;
			srcObject: MediaStream | null = null;
			play = vi.fn(async () => {});
			pause = vi.fn();
		} as unknown as typeof Audio;
		try {
			const voice = createVoice();
			const ctx = voice.getAudioContext();
			const uv = new UserVolume({} as MediaStream, "other", ctx);
			const disposeSpy = vi.spyOn(uv, "dispose");
			voice.uVolMap.set("other", uv);
			voice.speaking = true;
			const speakingChange = vi.fn();
			voice.onSpeakingChange = speakingChange;

			await voice.leave();

			expect(disposeSpy).toHaveBeenCalledOnce();
			expect(voice.uVolMap.size).toBe(0);
			expect(voice.speaking).toBe(false);
			expect(speakingChange).toHaveBeenCalledWith("me", 0);
			expect(mockAudio.ctx.close).toHaveBeenCalledOnce();
		} finally {
			globalThis.Audio = origAudio;
		}
	});
});
