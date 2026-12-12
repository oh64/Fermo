type OpenPanelIdentity = {
	profileId: string;
	firstName?: string;
	avatar?: string;
	properties?: Record<string, unknown>;
};

type OpenPanelTrackProps = Record<string, unknown>;

export function isOpenpanelConfigured(): boolean {
	return false;
}

export function getOpenpanelReplaySampleRate(): number {
	return 0;
}

export function initOpenpanel(_force = false): null {
	return null;
}

export function sendOpenpanelAnalytics(_event: string, _props: OpenPanelTrackProps = {}): void {}

export function sendOpenpanelSession(_event: string, _props: OpenPanelTrackProps = {}): void {}

export function sendOpenpanelAnalyticsModeChange(_from: unknown, _to: unknown): void {}

export function identifyOpenpanel(_identity: OpenPanelIdentity): void {}

export function isOpenpanelUrl(_input: RequestInfo | URL): boolean {
	return false;
}

export function clearOpenpanel(): void {}
