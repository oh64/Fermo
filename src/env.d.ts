declare const __FERMO_VERSION__: string;
declare const __FERMO_RELEASE__: string;
declare const __RM_SOVRAHI__: boolean;
declare const __THEME_STORE_URL__: string;

interface ImportMetaEnv {
	readonly DEV: boolean;
	readonly PROD: boolean;
	readonly FORCELOCALINSTANCE?: string;
	readonly VITE_OP_CLIENT_ID?: string;
	readonly VITE_OP_API_URL?: string;
	readonly VITE_OP_REPLAY_SAMPLE_RATE?: string;
	readonly VITE_OPENREPLAY_PROJECT_KEY?: string;
	readonly VITE_OPENREPLAY_INGEST_POINT?: string;
	readonly VITE_OPENREPLAY_SAMPLE_RATE?: string;
	readonly VITE_SENTRY_DSN?: string;
	readonly VITE_SENTRY_TUNNEL?: string;
	readonly VITE_SENTRY_ENVIRONMENT?: string;
	readonly VITE_SENTRY_TRACES_SAMPLE_RATE?: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
