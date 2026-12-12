export async function initSentry(): Promise<void> {}

export function setSentryUser(_user: {id: string; username?: string; avatar?: string}): void {}

export function clearSentryUser(): void {}

export function setSentryTag(_key: string, _value: string): void {}

export function setSentryExtra(_key: string, _value: unknown): void {}

export function captureException(_error: unknown, _context?: Record<string, unknown>): void {}

export const Sentry = {
	addBreadcrumb(_breadcrumb: unknown): void {},
	setContext(_name: string, _data: unknown): void {},
	startSpan<T>(_options: unknown, fn: () => T): T {
		return fn();
	},
};
