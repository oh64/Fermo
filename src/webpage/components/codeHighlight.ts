/**
 * syntax highlighting for markdown code blocks
 */
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import graphql from "highlight.js/lib/languages/graphql";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import less from "highlight.js/lib/languages/less";
import lua from "highlight.js/lib/languages/lua";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import nginx from "highlight.js/lib/languages/nginx";
import perl from "highlight.js/lib/languages/perl";
import php from "highlight.js/lib/languages/php";
import plaintext from "highlight.js/lib/languages/plaintext";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import shell from "highlight.js/lib/languages/shell";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import {I18n} from "../i18n.js";

const LANGUAGES = {
	bash,
	c,
	cpp,
	csharp,
	css,
	diff,
	dockerfile,
	go,
	graphql,
	ini,
	java,
	javascript,
	json,
	kotlin,
	less,
	lua,
	makefile,
	markdown,
	nginx,
	perl,
	php,
	plaintext,
	powershell,
	python,
	r,
	ruby,
	rust,
	scss,
	shell,
	sql,
	swift,
	typescript,
	xml,
	yaml,
};

for (const [name, language] of Object.entries(LANGUAGES)) {
	hljs.registerLanguage(name, language);
}

const ALIASES: {[key: string]: string} = {
	js: "javascript",
	jsx: "javascript",
	mjs: "javascript",
	cjs: "javascript",
	node: "javascript",
	ts: "typescript",
	tsx: "typescript",
	html: "xml",
	htm: "xml",
	xhtml: "xml",
	svg: "xml",
	vue: "xml",
	jsonc: "json",
	json5: "json",
	py: "python",
	python3: "python",
	sh: "bash",
	zsh: "bash",
	console: "bash",
	shellsession: "bash",
	yml: "yaml",
	md: "markdown",
	mkd: "markdown",
	"c++": "cpp",
	cc: "cpp",
	hpp: "cpp",
	hxx: "cpp",
	"c#": "csharp",
	cs: "csharp",
	h: "c",
	hh: "cpp",
	golang: "go",
	rs: "rust",
	rb: "ruby",
	kt: "kotlin",
	kts: "kotlin",
	ps1: "powershell",
	pwsh: "powershell",
	docker: "dockerfile",
	containerfile: "dockerfile",
	make: "makefile",
	toml: "ini",
	conf: "ini",
	cfg: "ini",
	pl: "perl",
	text: "plaintext",
	txt: "plaintext",
};

function resolveLanguage(lang: string | undefined): string | undefined {
	if (!lang) return;
	const lower = lang.trim().toLowerCase();
	if (!lower) return;
	const name = ALIASES[lower] ?? lower;
	return hljs.getLanguage(name) ? name : undefined;
}

function label(path: string, fallback: string): string {
	try {
		return I18n.getTranslation(path);
	} catch {
		return fallback;
	}
}

async function copyText(text: string) {
	try {
		await navigator.clipboard.writeText(text);
	} catch {
		const area = document.createElement("textarea");
		area.value = text;
		area.style.position = "fixed";
		area.style.top = "-1000px";
		area.style.opacity = "0";
		document.body.append(area);
		area.select();
		try {
			document.execCommand("copy");
		} catch {
			// nvm
		}
		area.remove();
	}
}

function makeCopyButton(code: string): HTMLButtonElement {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "copyCode";
	button.textContent = label("codeBlock.copy", "Copy");
	button.onclick = (event) => {
		event.preventDefault();
		event.stopPropagation();
		void copyText(code).then(() => {
			button.textContent = label("codeBlock.copied", "Copied!");
			button.classList.add("copied");
			window.setTimeout(() => {
				button.textContent = label("codeBlock.copy", "Copy");
				button.classList.remove("copied");
			}, 1500);
		});
	};
	return button;
}

const MAX_AUTO_HIGHLIGHT = 10000;

/**
 * Finds every not-yet-processed `<pre>` inside `root`
 */
export function enhanceCodeBlocks(root: ParentNode) {
	const blocks = Array.from(root.querySelectorAll<HTMLPreElement>("pre:not([data-codeblock])"));
	for (const pre of blocks) {
		if (pre.closest(".replytext")) continue;
		pre.dataset.codeblock = "";
		const raw = pre.textContent ?? "";
		if (!raw.trim()) continue;

		const requested = resolveLanguage(pre.dataset.lang);
		let html: string;
		let used: string;
		if (requested) {
			html = hljs.highlight(raw, {language: requested, ignoreIllegals: true}).value;
			used = requested;
		} else if (raw.length > MAX_AUTO_HIGHLIGHT) {
			html = hljs.highlight(raw, {language: "plaintext"}).value;
			used = "plaintext";
		} else {
			const result = hljs.highlightAuto(raw);
			html = result.value;
			used = result.language ?? "plaintext";
		}

		const code = document.createElement("code");
		code.className = "hljs";
		code.innerHTML = html;

		pre.textContent = "";
		pre.append(code);

		const langLabel = document.createElement("span");
		langLabel.className = "codeBlockLang";
		langLabel.textContent = used;
		pre.append(langLabel);
		pre.append(makeCopyButton(raw));
		pre.classList.add("codeBlock");
	}
}
