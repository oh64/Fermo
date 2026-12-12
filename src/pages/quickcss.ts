import {I18n} from "../i18n.js";
import {
	getQuickCSS,
	parseThemeMeta,
	refreshQuickCSS,
	refreshThemes,
	saveTheme,
	setQuickCSS,
} from "../services/themes.js";
import {debugPaintOn, setDebugPaint} from "../app/devtools/toolsTab.js";
import type {DebugPaint} from "../app/devtools/toolsTab.js";

function getDebugPaint(): DebugPaint {
	const resolve = (): DebugPaint => {
		try {
			const opener = window.opener;
			if (opener?.document) {
				const api = opener.fermoDebugPaint;
				if (api) return api;
				const openerDoc = opener.document;
				return {
					set: (on) => setDebugPaint(on, openerDoc),
					on: () => debugPaintOn(openerDoc),
				};
			}
		} catch {}
		return {set: (on) => setDebugPaint(on), on: () => debugPaintOn()};
	};
	return {
		set: (on) => resolve().set(on),
		on: () => resolve().on(),
	};
}

if (window.location.pathname.startsWith("/quickcss"))
	(async () => {
		await I18n.done;
		const openerDoc = window.opener?.document ?? document;

		const editor = document.getElementById("quickcsseditor") as HTMLTextAreaElement;
		const nameInput = document.getElementById("quickcssname") as HTMLInputElement;
		const saveBtn = document.getElementById("quickcsssave") as HTMLButtonElement;

		document.title = I18n.localuser.quickCSS();
		nameInput.placeholder = I18n.localuser.themeName();
		saveBtn.textContent = I18n.localuser.saveAsTheme();

		editor.value = await getQuickCSS();
		await refreshQuickCSS(openerDoc);

		const paint = getDebugPaint();

		const paintToggle = document.createElement("label");
		paintToggle.classList.add("flexltr", "devToolsToggleRow");
		const paintCheck = document.createElement("input");
		paintCheck.type = "checkbox";
		paintCheck.checked = paint.on();
		const paintText = document.createElement("span");
		paintText.textContent = I18n.devTools.elementOutlines();
		paintCheck.onchange = () => paint.set(paintCheck.checked);
		paintToggle.append(paintCheck, paintText);
		editor.before(paintToggle);

		const getStyleEl = (id: string): HTMLStyleElement => {
			let el = openerDoc.getElementById(id) as HTMLStyleElement | null;
			if (!el) {
				el = openerDoc.createElement("style") as HTMLStyleElement;
				el.id = id;
				openerDoc.head.append(el);
			}
			return el;
		};

		editor.oninput = () => {
			getStyleEl("fermoQuickCSS").textContent = editor.value;
			void setQuickCSS(editor.value);
		};

		saveBtn.onclick = async () => {
			const css = editor.value;
			if (!css.trim()) return;
			const meta = parseThemeMeta(css, {name: nameInput.value.trim() || undefined});
			meta.name = nameInput.value.trim() || meta.name;
			await saveTheme({...meta, css, enabled: true});
			await refreshThemes(openerDoc);
			nameInput.value = "";
		};
	})();
