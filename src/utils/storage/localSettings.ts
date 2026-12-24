import {readStorageJson, writeStorageJson} from "./json.js";

export const enum ServiceWorkerMode {
	// Skips registering the service worker completely
	Unregistered = "unregistered",
	// Registers the service worker but does not activate it
	Disabled = "disabled",
	// Ensures client files are cached and used when offline
	OfflineOnly = "offlineOnly",
	// Cache everything and use cached files when possible
	Enabled = "enabled",
}

export const ServiceWorkerModeValues = [
	ServiceWorkerMode.Unregistered,
	ServiceWorkerMode.Disabled,
	ServiceWorkerMode.OfflineOnly,
	ServiceWorkerMode.Enabled,
];

export const enum TelemetryConsentMode {
	Default = "default",
	ErrorSending = "errorSending",
	JustPing = "justPing",
	Disabled = "disabled",
}

export const TelemetryConsentModeValues = [
	TelemetryConsentMode.Default,
	TelemetryConsentMode.ErrorSending,
	TelemetryConsentMode.JustPing,
	TelemetryConsentMode.Disabled,
];

export class LocalSettings {
	serviceWorkerMode: ServiceWorkerMode = ServiceWorkerMode.OfflineOnly;
	telemetryEnabled: boolean = true;
	externalFeaturesEnabled: boolean = true;
	telemetryConsentMode?: TelemetryConsentMode;
	experimentalSplitView: boolean = false;
	experimentalHideTongue: boolean = false;
	constructor(init?: Partial<LocalSettings>) {
		Object.assign(this, init);
	}
}

export function getLocalSettings(): LocalSettings {
	return new LocalSettings(readStorageJson<Partial<LocalSettings>>("localSettings", {}));
}

export function setLocalSettings(settings: LocalSettings): void {
	writeStorageJson("localSettings", settings);
}

//region Migration from untyped storage
function migrateOldSettings() {
	const raw = readStorageJson<
		Partial<LocalSettings> & {
			openpanelEnabled?: boolean;
			openpanelAnalyticsMode?: TelemetryConsentMode;
		}
	>("localSettings", {});
	const settings = new LocalSettings(raw);
	let mod = false;

	const oldSWMode = localStorage.getItem("SWMode");
	if (oldSWMode !== null) {
		settings.serviceWorkerMode = oldSWMode as ServiceWorkerMode;
		localStorage.removeItem("SWMode");
		mod = true;
	}

	const legacyOpenpanelEnabled = localStorage.getItem("openpanelEnabled");
	if (legacyOpenpanelEnabled !== null) {
		settings.telemetryEnabled = legacyOpenpanelEnabled === "true";
		localStorage.removeItem("openpanelEnabled");
		mod = true;
	}

	const writable = settings as unknown as Record<string, unknown>;
	if ("openpanelEnabled" in raw) {
		if (raw.telemetryEnabled === undefined && raw.openpanelEnabled !== undefined) {
			settings.telemetryEnabled = raw.openpanelEnabled;
		}
		delete writable.openpanelEnabled;
		mod = true;
	}

	if ("openpanelAnalyticsMode" in raw) {
		if (raw.telemetryConsentMode === undefined && raw.openpanelAnalyticsMode !== undefined) {
			settings.telemetryConsentMode = raw.openpanelAnalyticsMode;
		}
		delete writable.openpanelAnalyticsMode;
		mod = true;
	}

	if (mod) {
		writeStorageJson("localSettings", settings);
	}
}

migrateOldSettings();
//endregion
