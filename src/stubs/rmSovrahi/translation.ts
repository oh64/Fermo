export type TranslateLanguage = {
	code: string;
	name: string;
};

export type TranslationOutcome = {
	text: string;
	sourceLang: string;
	codeOnly: boolean;
	fromCache: boolean;
};

export type TranslationItem = {
	id: string;
	raw: string;
};

export type TranslationErrorContext = {
	channel?: unknown;
	messageId?: string;
	silent?: boolean;
	onAuthRequired?: (context?: unknown) => void;
	onBlocked?: () => void;
};

export async function getTranslateLanguages(): Promise<TranslateLanguage[]> {
	return [];
}

export function getActiveTranslationLang(): string | undefined {
	return undefined;
}

export async function getTranslationLang(): Promise<string | undefined> {
	return undefined;
}

export async function setTranslationLang(_lang: string): Promise<void> {}

export async function resolveTranslationTargetLang(): Promise<string | null> {
	return null;
}

export async function getTypingTranslationLang(): Promise<string | undefined> {
	return undefined;
}

export async function setTypingTranslationLang(_lang: string): Promise<void> {}

export function showConsentDialog(): Promise<boolean> {
	return Promise.resolve(false);
}

export function showLanguagePickerDialog(
	_title: string,
	_options?: {defaultCode?: string},
): Promise<string | null> {
	return Promise.resolve(null);
}

export async function ensureTranslationLangConfigured(): Promise<string | null> {
	return null;
}

export function buildAuthContext(_channel?: unknown, _messageId?: string): SovrahiAuthContextLite {
	return {};
}

type SovrahiAuthContextLite = Record<string, unknown>;

export async function handleTranslationError(
	_error: unknown,
	_context?: TranslationErrorContext,
): Promise<void> {}

export class TranslationService {
	static canTranslateContent(_raw: string | undefined | null): boolean {
		return false;
	}

	static isCodeOnly(_raw: string): boolean {
		return false;
	}

	static async translateContent(
		_raw: string,
		_targetLang: string,
		_context?: TranslationErrorContext,
	): Promise<TranslationOutcome> {
		return {text: "", sourceLang: "auto", codeOnly: false, fromCache: false};
	}

	static async translateTypingBox(_channel: unknown): Promise<void> {}

	static async translateBatch(
		_items: TranslationItem[],
		_targetLang: string,
		_context?: TranslationErrorContext,
	): Promise<TranslationOutcome[]> {
		return _items.map(() => ({text: "", sourceLang: "auto", codeOnly: false, fromCache: false}));
	}
}
