export class AutoTranslationService {
	static getTargetLang(): string | undefined {
		return undefined;
	}

	static isEnabled(): boolean {
		return false;
	}

	static isBlocked(): boolean {
		return false;
	}

	static async refreshTargetLang(): Promise<void> {}

	static bindButton(_button: HTMLElement, _getChannel: () => unknown): void {}

	static promptReconnect(): void {}

	static async toggle(): Promise<void> {}

	static onAuthRequired(_channel: unknown, _messageId: string): void {}

	static onMessageVisible(_channel: unknown, _messageId: string): void {}

	static onChannelFocused(_channel: unknown): void {}

	static scheduleChannel(_channel: unknown): void {}
}
