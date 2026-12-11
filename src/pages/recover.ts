import {I18n} from "../i18n.js";
import {Dialog, FormError} from "../app/settings.js";
import {readStorageJson} from "../utils/storage/json.js";
await I18n.done;
const info: {api?: string} = readStorageJson("instanceinfo", {});

function recoveryHost(): string {
	if (!info.api) return "";
	try {
		return new URL(info.api).host;
	} catch {
		return "";
	}
}

let recoveryToken: string | undefined = undefined;

function makeMenu2(email: string | void) {
	if (!info.api) {
		window.location.href = "/login";
		return;
	}
	const d2 = new Dialog("");
	d2.options.addTitle(I18n.login.recovery());
	const host = recoveryHost();
	if (host) {
		d2.options.addText(I18n.recoveryServer(host));
	}
	const headers = {
		"Content-Type": "application/json",
	};
	const opt = d2.float.options.addForm(
		"",
		async (obj) => {
			if ("token" in obj && typeof obj.token === "string") {
				window.location.href = "/login" + window.location.search;
			}
		},
		{
			fetchURL: info.api + "/auth/reset",
			method: "POST",
			headers,
		},
	);
	if (email !== undefined) {
		opt.addTextInput(I18n.login.pasteInfo(), "token");
	}
	opt.addTextInput(I18n.login.newPassword(), "password", {password: true});
	const p2 = opt.addTextInput(I18n.login.enterPAgain(), "password2", {password: true});
	opt.addPreprocessor((e) => {
		const obj = e as unknown as {password: string; password2?: string; token?: string};
		const token = obj.token || recoveryToken || window.location.href;
		if (URL.canParse(token)) {
			obj.token = new URLSearchParams(token.split("#")[1]).get("token") as string;
		}

		if (obj.password !== obj.password2) {
			throw new FormError(p2, I18n.localuser.PasswordsNoMatch());
		}
		delete obj.password2;
	});
	d2.show(false);
}
function makeMenu1() {
	const d = new Dialog("");
	d.options.addTitle(I18n.login.recovery());
	const host = recoveryHost();
	if (host) {
		d.options.addText(I18n.recoveryServer(host));
	}
	let area: HTMLElement | undefined = undefined;
	const opt = d.float.options.addForm(
		"",
		(e) => {
			if (Object.keys(e).length === 0) {
				d.hide();
				makeMenu2(email.value);
			} else if ("captcha_sitekey" in e && typeof e.captcha_sitekey === "string") {
				if (area) {
					const hc = (globalThis as typeof globalThis & {hcaptcha?: {reset?: () => void}}).hcaptcha;
					hc?.reset?.();
				} else {
					area = document.createElement("div");
					opt.addHTMLArea(area);
					const capty = document.createElement("div");
					capty.classList.add("h-captcha");

					capty.setAttribute("data-sitekey", e.captcha_sitekey);
					const script = document.createElement("script");
					script.src = "https://js.hcaptcha.com/1/api.js";
					area.append(script);
					area.append(capty);
				}
			}
		},
		{
			fetchURL: info.api + "/auth/forgot",
			method: "POST",
			headers: {
				"Content-Type": "application/json",
			},
		},
	);
	const email = opt.addTextInput(I18n.htmlPages.emailField(), "login");
	opt.addPreprocessor((e) => {
		if (area) {
			try {
				//@ts-expect-error
				e.captcha_key = area.children[1].children[1].value;
			} catch (e) {
				console.error(e);
			}
		}
	});
	d.show(false);
}
if (window.location.pathname.startsWith("/reset")) {
	const parts = window.location.href.split("#");
	const fragmentParams = new URLSearchParams(parts[1] || "");
	if (parts.length == 2 && fragmentParams.has("token")) {
		recoveryToken = fragmentParams.get("token") || undefined;
		history.replaceState(history.state, "", window.location.pathname + window.location.search);
		makeMenu2();
	} else {
		makeMenu1();
	}
}
