import {I18n} from "../i18n.js";
import {InstanceInfo, Specialuser, adduser, getInstanceUrls} from "../utils/utils.js";
import type {InstanceUrls} from "../utils/utils.js";
import {makeLogin} from "./login.js";
import {MarkDown} from "../app/markdown.js";
import {Dialog, FormError} from "../app/settings.js";
import {trimTrailingSlashes} from "../utils/netUtils";
export async function makeRegister(
	trasparentBg = false,
	instance = "",
	handle?: (user: Specialuser) => void,
) {
	const dialog = new Dialog("");
	const opt = dialog.options;
	opt.addTitle(I18n.htmlPages.createAccount());
	let selectedInstance: InstanceInfo | undefined;
	const picker = opt.addInstancePicker(
		(info) => {
			selectedInstance = info;
			form.fetchURL = trimTrailingSlashes(info.api) + "/auth/register";
			tosLogic(md, info);
		},
		{instance},
	);
	dialog.show(trasparentBg).parentElement!.style.zIndex = "200";
	const invite = new URLSearchParams(window.location.search).get("invite");

	const form = opt.addForm(
		"",
		(res) => {
			if ("token" in res && typeof res.token == "string") {
				const u = adduser({
					serverurls: submittedUrls ?? selectedInstance ?? getInstanceUrls(),
					email: submittedEmail ?? email.value,
					token: res.token,
				});
				u.username = submittedName ?? user.value;
				if (handle) {
					dialog.hide();
					handle(u);
					return;
				}
				const redir = new URLSearchParams(window.location.search).get("goback");
				let target: string | undefined;
				if (redir && !invite && URL.canParse(redir, location.href)) {
					const resolved = new URL(redir, location.href);
					if (resolved.origin === location.origin) target = resolved.href;
				}
				window.location.href = target ?? "/channels/@me";
			}
		},
		{
			submitText: I18n.htmlPages.createAccount(),
			method: "POST",
			headers: {
				"Content-type": "application/json; charset=UTF-8",
				Referrer: window.location.href,
			},
			vsmaller: true,
		},
	);
	const button = form.button.deref();
	picker.giveButton(button);
	button?.classList.add("createAccount");

	const email = form.addTextInput(I18n.htmlPages.emailField(), "email");
	const user = form.addTextInput(I18n.htmlPages.userField(), "username");
	const p1 = form.addTextInput(I18n.htmlPages.pwField(), "password", {password: true});
	const p2 = form.addTextInput(I18n.htmlPages.pw2Field(), "password2", {password: true});

	form.addDateInput(I18n.htmlPages.dobField(), "date_of_birth");
	let submittedEmail: string | undefined;
	let submittedName: string | undefined;
	let submittedUrls: InstanceUrls | null | undefined;
	form.addPreprocessor((e) => {
		if (p1.value !== p2.value) {
			throw new FormError(p2, I18n.localuser.PasswordsNoMatch());
		}
		//@ts-expect-error it's there
		delete e.password2;
		//@ts-expect-error it's allowed
		e.invite = invite;
		if (!check.checked) throw new FormError(checkbox, I18n.register.tos());
		//@ts-expect-error it's there
		e.consent = check.checked;
		submittedEmail = email.value;
		submittedName = user.value;
		submittedUrls = selectedInstance ?? getInstanceUrls();
	});
	const toshtml = document.createElement("div");
	const md = document.createElement("span");
	const check = document.createElement("input");
	check.type = "checkbox";

	toshtml.append(md, check);
	const checkbox = form.addHTMLArea(toshtml);
	form.addCaptcha();
	const a = document.createElement("a");
	a.onclick = () => {
		dialog.hide();
		makeLogin(trasparentBg, picker.input.value, handle);
	};
	a.textContent = I18n.htmlPages.alreadyHave();
	form.addHTMLArea(a);
}
async function tosLogic(
	box: HTMLElement,
	instanceInfo: InstanceUrls | null = getInstanceUrls(),
) {
	if (!instanceInfo?.api) {
		console.warn("[register] No instance stored");
		return;
	}
	const apiurl = new URL(instanceInfo.api);
	const urlstr = apiurl.toString();
	const response = await fetch(urlstr + (urlstr.endsWith("/") ? "" : "/") + "ping");
	const data = await response.json();
	const tosPage = data.instance.tosPage;
	if (!box) return;
	if (tosPage) {
		box.innerHTML = "";
		box.append(new MarkDown(I18n.register.agreeTOS(tosPage)).makeHTML());
	} else {
		box.textContent = I18n.register.noTOS();
	}
	console.log(tosPage);
}
if (window.location.pathname.startsWith("/register")) {
	await I18n.done;
	makeRegister();
}
