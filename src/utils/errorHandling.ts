import {captureException} from "./sentry.js";
import {captureOpenReplayError, getOpenReplaySessionUrl} from "./openreplay.js";
import {I18n} from "../i18n.js";

let registered = false;

const CRASH_REPEAT_LIMIT = 5;
const seenErrors = new Map<string, number>();

function t(key: "title" | "detail" | "reload" | "dismiss", fallback: string, ...params: string[]) {
	try {
		return I18n.getTranslation("crashScreen." + key, ...params);
	} catch {
		let out = fallback;
		params.forEach((param, index) => {
			out = out.replace(`$${index + 1}`, param);
		});
		return out;
	}
}

function presentCrashScreen(source: string): void {
	if (document.getElementById("fermo-crash-screen")) return;
	const overlay = document.createElement("div");
	overlay.id = "fermo-crash-screen";
	Object.assign(overlay.style, {
		position: "fixed",
		inset: "0",
		zIndex: "2147483647",
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: "12px",
		background: "var(--primary-bg, #15161a)",
		color: "var(--primary-text, #eee)",
		fontFamily: "system-ui, sans-serif",
		padding: "24px",
		textAlign: "center",
	});
	const title = document.createElement("strong");
	title.textContent = t("title", "Fermo ran into a repeated problem");
	const detail = document.createElement("p");
	detail.textContent = t(
		"detail",
		"The client keeps getting stuck ($1). Reloading the page may fix the issue.",
		source,
	);
	const buttonRow = document.createElement("div");
	buttonRow.style.display = "flex";
	buttonRow.style.gap = "8px";
	const reload = document.createElement("button");
	reload.textContent = t("reload", "Reload");
	reload.onclick = () => window.location.reload();
	const dismiss = document.createElement("button");
	dismiss.textContent = t("dismiss", "Continue");
	dismiss.onclick = () => overlay.remove();
	buttonRow.append(reload, dismiss);
	overlay.append(title, detail, buttonRow);
	document.body.append(overlay);
}

export function registerGlobalErrorHandling(): void {
	if (registered) return;
	registered = true;

	const report = (error: unknown, source: string) => {
		if (error === undefined || error === null) return;
		const key = error instanceof Error ? error.message : String(error);
		const count = (seenErrors.get(key) ?? 0) + 1;
		seenErrors.set(key, count);
		if (count === 1) {
			const openReplaySessionUrl = getOpenReplaySessionUrl({withCurrentTime: true});
			captureException(
				error,
				openReplaySessionUrl ? {source, openreplay_session_url: openReplaySessionUrl} : {source},
			);
			captureOpenReplayError(error, {source});
			return;
		}
		if (count >= CRASH_REPEAT_LIMIT) {
			presentCrashScreen(source);
		}
	};

	window.addEventListener("error", (event) => {
		report(event.error ?? event.message, "exception");
	});
	window.addEventListener("unhandledrejection", (event) => {
		report(event.reason, "unhandled rejection");
	});
}
