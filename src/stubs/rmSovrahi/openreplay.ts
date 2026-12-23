export type OpenReplayIdentity = {
	userId: string;
	username?: string;
	metadata?: Record<string, string>;
};

export function sanitizeOpenReplayUrl(url: string): string {
	return url;
}

export function sanitizeOpenReplayNetworkRequest<T>(data: T): T | null {
	return data;
}

export function isOpenReplayConfigured(): boolean {
	return false;
}

export function getOpenReplaySampleRate(): number {
	return 0;
}

export function isOpenReplayUrl(_input: RequestInfo | URL): boolean {
	return false;
}

export function initOpenReplay(_force = false): null {
	return null;
}

export function identifyOpenReplay(_identity: OpenReplayIdentity): void {}

export function trackOpenReplayEvent(_name: string, _payload?: Record<string, unknown>): void {}

export function captureOpenReplayError(
	_error: unknown,
	_metadata?: Record<string, unknown>,
): void {}

export function getOpenReplaySessionUrl(_options?: {
	withCurrentTime?: boolean;
}): string | undefined {
	return undefined;
}

export function stopOpenReplay(): void {}
