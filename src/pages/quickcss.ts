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

		const paintToggle = document.createElement("label");
		paintToggle.classList.add("flexltr", "devToolsToggleRow");
		const paintCheck = document.createElement("input");
		paintCheck.type = "checkbox";
		let openerPaints = false;
		try {
			openerPaints = !!window.opener?.document.getElementById("fermoDebugOutlines");
		} catch {}
		if (openerPaints && !debugPaintOn()) setDebugPaint(true);
		paintCheck.checked = debugPaintOn();
		const paintText = document.createElement("span");
		paintText.textContent = I18n.devTools.elementOutlines();
		paintCheck.onchange = () => setDebugPaint(paintCheck.checked);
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
