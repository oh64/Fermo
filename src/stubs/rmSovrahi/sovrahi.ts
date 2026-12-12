export type BatchTranslateItem = {
	id: string;
	raw: string;
};

export type BatchTranslateResultItem = {
	id: string;
	text?: string;
	sourceLang?: string;
	error?: string;
};

export type SovrahiAuthContext = {
	guildId?: string;
	channelId?: string;
	messageId?: string;
};

export class SovrahiRequiresKeycloakError extends Error {
	constructor(message = "Sovrahi authentication required") {
		super(message);
		this.name = "SovrahiRequiresKeycloakError";
	}
}

export function promptSovrahiAuth(_context?: SovrahiAuthContext): void {}

export function isExternalFeaturesEnabled(): boolean {
	return false;
}

export function hasTranslationConsent(): boolean {
	return false;
}

export function setTranslationConsent(): void {}

export function showAuthRequiredDialog(_onConnect: () => void, _onCancel?: () => void): void {}

export class SovrahiService {
	static async handleAuthCallback(): Promise<void> {}

	static consumePendingTranslateMessageId(): string | null {
		return null;
	}

	static invalidateTranslation(_messageId: string): void {}

	static setTranslationHidden(_messageId: string, _targetLang: string, _hidden: boolean): void {}

	static getCachedTranslation(_messageId: string, _targetLang: string, _raw: string): undefined {
		return undefined;
	}

	static cacheTranslation(
		_messageId: string,
		_targetLang: string,
		_text: string,
		_sourceLang: string,
		_raw: string,
	): void {}

	static async translateText(_text: string, _targetLang: string): Promise<undefined> {
		return undefined;
	}

	static async translateMessage(
		_messageId: string,
		_options: Record<string, unknown>,
	): Promise<undefined> {
		return undefined;
	}

	static buildTranslationBatches(
		_items: BatchTranslateItem[],
		_batchSize?: number,
	): BatchTranslateItem[][] {
		return [];
	}

	static async translateMessagesBatch(
		_items: BatchTranslateItem[],
		_targetLang: string,
	): Promise<BatchTranslateResultItem[]> {
		return [];
	}
}
