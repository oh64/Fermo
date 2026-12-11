import {InstanceInfo, Specialuser, adduser, getInstanceUrls} from "../utils/utils.js";
import type {InstanceUrls} from "../utils/utils.js";
import {I18n} from "../i18n.js";
import {Dialog, Form, FormError} from "../app/settings.js";
import {makeRegister} from "./register.js";
import {trimTrailingSlashes} from "../utils/netUtils";
function generateRecArea(recover = document.getElementById("recover")) {
	if (!recover) return;
	recover.innerHTML = "";
	const can = localStorage.getItem("canRecover");
	if (can) {
		const a = document.createElement("a");
		a.textContent = I18n.login.recover();
		a.href = "/reset" + window.location.search;
		recover.append(a);
	}
}
const recMap = new Map<string, Promise<boolean>>();
async function recover(e: InstanceInfo, recover = document.getElementById("recover")) {
	const prom = new Promise<boolean>(async (res) => {
		if (!recover) {
			res(false);
			return;
		}
		recover.innerHTML = "";
		try {
			if (!(await recMap.get(e.api))) {
				if (recMap.has(e.api)) {
					throw Error("can't recover");
				}
				recMap.set(e.api, prom);
				const json = (await (await fetch(e.api + "/policies/instance/config")).json()) as {
					can_recover_account: boolean;
				};
				if (!json || !json.can_recover_account) throw Error("can't recover account");
			}
			res(true);
			localStorage.setItem("canRecover", "true");
			generateRecArea(recover);
		} catch {
			res(false);
			localStorage.removeItem("canRecover");
			generateRecArea(recover);
		} finally {
			res(false);
		}
	});
}

export async function makeLogin(
	trasparentBg = false,
	instance = "",
	handle?: (user: Specialuser) => void,
) {
	const dialog = new Dialog("");
	const opt = dialog.options;
	let form: Form;
	let rec: HTMLDivElement;
	let pendingInstance: InstanceInfo | undefined;
	const applyInstance = (info: InstanceInfo) => {
		if (!form || !rec) {
			pendingInstance = info;
			return;
		}
		form.fetchURL = trimTrailingSlashes(info.api) + "/auth/login";
		recover(info, rec);
	};
	opt.addTitle(I18n.login.login());
	opt.addHTMLArea(() => {
		const notice = document.createElement("div");
		notice.classList.add("verify");
		notice.textContent = I18n.login.explorerNotice();
		return notice;
	});
	const picker = opt.addInstancePicker(applyInstance, {
		instance,
	});
	opt.deleteElm(picker as never);
	dialog.show(trasparentBg).parentElement!.style.zIndex = "200";

	form = opt.addForm(
		"",
		(res) => {
			if ("token" in res && typeof res.token == "string") {
				const u = adduser({
					serverurls: submittedUrls ?? getInstanceUrls(),
					email: submittedName ?? email.value,
					token: res.token,
				});
				u.username = submittedName ?? email.value;
				if (handle) {
					handle(u);
					dialog.hide();
					return;
				}
				const redir = new URLSearchParams(window.location.search).get("goback");
				let target: string | undefined;
				if (redir && URL.canParse(redir, location.href)) {
					const resolved = new URL(redir, location.href);
					if (resolved.origin === location.origin) target = resolved.href;
				}
				window.location.href = target ?? "/channels/@me";
			} else {
				//@ts-ignore
				//TODO just type this to get rid of the ignore :P
				const message = res.errors.at(0)._errors[0].message;
				throw new FormError(password, message);
			}
		},
		{
			submitText: I18n.login.login(),
			method: "POST",
			headers: {
				"Content-type": "application/json; charset=UTF-8",
			},
			vsmaller: true,
		},
	);
	const button = form.button.deref();
	picker.giveButton(button);
	button?.classList.add("createAccount");
	opt.addHTMLArea(() => {
		const details = document.createElement("details");
		details.classList.add("loginAdvanced");
		const summary = document.createElement("summary");
		summary.textContent = "Advanced";
		details.append(summary, picker.generateHTML());
		return details;
	});
	opt.addHTMLArea(() => {
		const status = document.createElement("div");
		status.classList.add("verify", "loginInstanceStatus");
		const label = document.createElement("span");
		label.textContent = I18n.htmlPages.instanceField() + " ";
		const host = document.createElement("span");
		host.classList.add("loginInstanceHost");
		picker.hostDisplay = host;
		status.append(label, host, picker.verify);
		picker.updateHostDisplay();
		return status;
	});

	const email = form.addTextInput(I18n.htmlPages.emailField(), "login");
	const password = form.addTextInput(I18n.htmlPages.pwField(), "password", {password: true});
	let submittedName: string | undefined;
	let submittedUrls: InstanceUrls | null | undefined;
	form.addPreprocessor(() => {
		submittedName = email.value;
		submittedUrls = getInstanceUrls();
	});
	form.addCaptcha();
	const a = document.createElement("a");
	a.onclick = () => {
		dialog.hide();
		makeRegister(trasparentBg, picker.input.value, handle);
	};
	a.textContent = I18n.htmlPages.noAccount();
	rec = document.createElement("div");
	form.addHTMLArea(rec);
	form.addHTMLArea(a);
	if (pendingInstance) {
		applyInstance(pendingInstance);
		pendingInstance = undefined;
	}
}
await I18n.done;
if (window.location.pathname.startsWith("/login")) {
	makeLogin();
}
