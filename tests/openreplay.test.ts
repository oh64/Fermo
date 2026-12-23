import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {OpenPanelAnalyticsMode} from "../src/utils/storage/localSettings";

const trackerInstances: Array<{
	options: Record<string, unknown>;
	start: ReturnType<typeof vi.fn>;
	stop: ReturnType<typeof vi.fn>;
	setUserID: ReturnType<typeof vi.fn>;
	setMetadata: ReturnType<typeof vi.fn>;
	event: ReturnType<typeof vi.fn>;
	handleError: ReturnType<typeof vi.fn>;
	getSessionURL: ReturnType<typeof vi.fn>;
}> = [];

let mockSettings: {
	openpanelEnabled?: boolean;
	openpanelAnalyticsMode?: OpenPanelAnalyticsMode;
} = {
	openpanelEnabled: true,
	openpanelAnalyticsMode: OpenPanelAnalyticsMode.Default,
};

vi.mock("@openreplay/tracker", () => {
	return {
		default: class MockTracker {
			options: Record<string, unknown>;
			start = vi.fn(() => Promise.resolve({success: true}));
			stop = vi.fn(() => undefined);
			setUserID = vi.fn();
			setMetadata = vi.fn();
			event = vi.fn();
			handleError = vi.fn();
			getSessionURL = vi.fn(() => "https://replay.example/session/123");

			constructor(options: Record<string, unknown>) {
				this.options = options;
				trackerInstances.push(this);
			}
		},
	};
});

vi.mock("../src/utils/storage/localSettings", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../src/utils/storage/localSettings")>();
	return {
		...actual,
		getLocalSettings: () => mockSettings,
	};
});

async function loadModule(env: Record<string, string | undefined>) {
	vi.resetModules();
	vi.unstubAllEnvs();
	for (const [key, value] of Object.entries(env)) {
		vi.stubEnv(key, value ?? "");
	}
	return await import("../src/utils/openreplay");
}

describe("openreplay", () => {
	beforeEach(() => {
		trackerInstances.length = 0;
		mockSettings = {
			openpanelEnabled: true,
			openpanelAnalyticsMode: OpenPanelAnalyticsMode.Default,
		};
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
	});

	it("requires both project key and ingest point to be configured", async () => {
		const missingIngest = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "",
		});
		expect(missingIngest.isOpenReplayConfigured()).toBe(false);
		expect(missingIngest.initOpenReplay()).toBeNull();

		const missingKey = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest",
		});
		expect(missingKey.isOpenReplayConfigured()).toBe(false);
		expect(missingKey.initOpenReplay()).toBeNull();

		const configured = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest/",
		});
		expect(configured.isOpenReplayConfigured()).toBe(true);
	});

	it("matches OpenReplay ingest URLs and subpaths only", async () => {
		const mod = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest/",
		});
		expect(mod.isOpenReplayUrl("https://openreplay.example/ingest")).toBe(true);
		expect(mod.isOpenReplayUrl("https://openreplay.example/ingest/v1/web/i")).toBe(true);
		expect(mod.isOpenReplayUrl(new URL("https://openreplay.example/ingest/beacon"))).toBe(true);
		expect(mod.isOpenReplayUrl("https://openreplay.example/ingester")).toBe(false);
		expect(mod.isOpenReplayUrl("https://other.example/ingest")).toBe(false);
	});

	it("activates only in Default consent mode and enables privateMode", async () => {
		const mod = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest",
		});

		for (const mode of [
			OpenPanelAnalyticsMode.ErrorSending,
			OpenPanelAnalyticsMode.JustPing,
			OpenPanelAnalyticsMode.Disabled,
		]) {
			mockSettings = {openpanelEnabled: true, openpanelAnalyticsMode: mode};
			expect(mod.initOpenReplay()).toBeNull();
		}

		mockSettings = {
			openpanelEnabled: false,
			openpanelAnalyticsMode: OpenPanelAnalyticsMode.Default,
		};
		expect(mod.initOpenReplay()).toBeNull();
		expect(trackerInstances.length).toBe(0);

		mockSettings = {openpanelEnabled: true, openpanelAnalyticsMode: OpenPanelAnalyticsMode.Default};
		const inst = mod.initOpenReplay();
		expect(inst).not.toBeNull();
		expect(trackerInstances.length).toBe(1);
		expect(trackerInstances[0].options.privateMode).toBe(true);
		expect(trackerInstances[0].options.ingestPoint).toBe("https://openreplay.example/ingest");
		expect(trackerInstances[0].options.projectKey).toBe("proj_123");
		expect(trackerInstances[0].start).toHaveBeenCalledTimes(1);
	});

	it("respects sample rate 0 and fractional sampling", async () => {
		const disabledMod = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest",
			VITE_OPENREPLAY_SAMPLE_RATE: "0",
		});
		expect(disabledMod.getOpenReplaySampleRate()).toBe(0);
		expect(disabledMod.initOpenReplay()).toBeNull();
		expect(trackerInstances.length).toBe(0);

		vi.spyOn(Math, "random").mockReturnValue(0.8);
		const sampledMod = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest",
			VITE_OPENREPLAY_SAMPLE_RATE: "0.5",
		});
		expect(sampledMod.initOpenReplay()).toBeNull();
		expect(trackerInstances.length).toBe(0);
	});

	it("deduplicates identify calls and stops cleanly", async () => {
		const mod = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest",
		});
		mod.identifyOpenReplay({userId: "u1", username: "alice", metadata: {role: "user"}});
		mod.identifyOpenReplay({userId: "u1", username: "alice", metadata: {role: "user"}});
		expect(trackerInstances.length).toBe(1);
		expect(trackerInstances[0].setUserID).toHaveBeenCalledTimes(1);
		expect(trackerInstances[0].setMetadata).toHaveBeenCalledWith("username", "alice");
		expect(trackerInstances[0].setMetadata).toHaveBeenCalledWith("role", "user");

		expect(mod.getOpenReplaySessionUrl({withCurrentTime: true})).toBe(
			"https://replay.example/session/123",
		);
		mod.captureOpenReplayError(new Error("boom"), {source: "exception"});
		expect(trackerInstances[0].handleError).toHaveBeenCalledTimes(1);

		mod.stopOpenReplay();
		expect(trackerInstances[0].stop).toHaveBeenCalledTimes(1);
		expect(mod.getOpenReplaySessionUrl()).toBeUndefined();
	});

	it("sanitizes sensitive query params and network payloads", async () => {
		const mod = await loadModule({
			VITE_OPENREPLAY_PROJECT_KEY: "proj_123",
			VITE_OPENREPLAY_INGEST_POINT: "https://openreplay.example/ingest",
		});

		expect(
			mod.sanitizeOpenReplayUrl(
				"https://app.example/oauth2/authorize?code=secret-code&state=xyz&client=fermo",
			),
		).toBe(
			"https://app.example/oauth2/authorize?code=%5BREDACTED%5D&state=%5BREDACTED%5D&client=fermo",
		);

		expect(
			mod.sanitizeOpenReplayNetworkRequest({
				status: 200,
				method: "POST",
				url: "https://openreplay.example/ingest/v1/web/i",
				request: {headers: {}, body: "x"},
				response: {headers: {}, body: "y"},
			}),
		).toBeNull();

		const sanitizedAuth = mod.sanitizeOpenReplayNetworkRequest({
			status: 200,
			method: "POST",
			url: "https://api.example/api/auth/login?token=abc",
			request: {
				headers: {Authorization: "Bearer secret", "Content-Type": "application/json"},
				body: '{"password":"pw"}',
			},
			response: {
				headers: {"Set-Cookie": "sid=123"},
				body: '{"token":"tok"}',
			},
		});
		expect(sanitizedAuth).not.toBeNull();
		expect(sanitizedAuth?.url).toBe("https://api.example/api/auth/login?token=%5BREDACTED%5D");
		expect(sanitizedAuth?.request.headers.Authorization).toBe("[REDACTED]");
		expect(sanitizedAuth?.request.headers["Content-Type"]).toBe("application/json");
		expect(sanitizedAuth?.request.body).toBe("[REDACTED]");
		expect(sanitizedAuth?.response.headers["Set-Cookie"]).toBe("[REDACTED]");
		expect(sanitizedAuth?.response.body).toBe("[REDACTED]");
	});
});
