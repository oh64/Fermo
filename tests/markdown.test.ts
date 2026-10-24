import {describe, it, expect, beforeAll, afterAll, vi} from "vitest";
import type {MarkDown as MarkDownType} from "../src/webpage/app/markdown.js";

vi.mock("../src/webpage/app/localuser.js", () => ({Localuser: class {}}));
vi.mock("../src/webpage/app/channel.js", () => ({Channel: class {}}));
vi.mock("../src/webpage/app/emoji.js", () => ({Emoji: class {}}));
vi.mock("../src/webpage/app/settings.js", () => ({Dialog: class {}}));
vi.mock("../src/webpage/components/contextmenu.js", () => ({
	Contextmenu: class {
		addButton() {
			return this;
		}
		// eslint-disable-next-line @typescript-eslint/no-empty-function
		bindContextmenu() {}
	},
}));
vi.mock("../src/webpage/i18n.js", () => ({
	I18n: new Proxy(
		{},
		{
			get: (_target, prop) => {
				if (prop === "lang") return "en";
				return (..._args: unknown[]) => "";
			},
		},
	),
}));

let MarkDown: typeof MarkDownType;

type ParsedLink = {
	text: string;
	title: string;
	href: string | null;
};

beforeAll(async () => {
	({MarkDown} = await import("../src/webpage/app/markdown.js"));
});

afterAll(() => {
	vi.unstubAllGlobals();
});

function links(src: string): ParsedLink[] {
	const html = new MarkDown(src).makeHTML();
	return Array.from(html.querySelectorAll("a")).map((a) => {
		const el = a as HTMLAnchorElement;
		return {text: el.textContent ?? "", title: el.title, href: el.getAttribute("href")};
	});
}

describe("Markdown link parsing", () => {
	it("parses [text](url)", () => {
		const [link] = links("[text](https://example.com)");
		expect(link.text).toBe("text");
		// Untrusted host
		expect(link.title).toContain("https://example.com");
		expect(link.href).toBeNull();
	});

	it("parses [text]（url） with full-width parentheses", () => {
		const [link] = links("[text]（https://example.com）");
		expect(link.text).toBe("text");
		expect(link.title).toContain("https://example.com");
	});

	it("parses CJK labels with full-width parentheses", () => {
		const [link] = links("[加入 Fermo 官方公會]（https://example.com/projects/fermo/）");
		expect(link.text).toBe("加入 Fermo 官方公會");
		expect(link.title).toContain("https://example.com/projects/fermo/");
	});

	it("sets href for trusted hosts", () => {
		MarkDown.trustedDomains.add("example.com");
		const html = new MarkDown("[x](https://example.com/path)").makeHTML();
		const a = html.querySelector("a") as HTMLAnchorElement;
		expect(a?.getAttribute("href")).toBe("https://example.com/path");
		MarkDown.trustedDomains.delete("example.com");
	});

	it("autolink does not swallow a trailing full-width close paren", () => {
		const html = new MarkDown("（https://thisisalink.com）").makeHTML();
		const a = html.querySelector("a") as HTMLAnchorElement;
		expect(a).toBeTruthy();
		expect(a.textContent).toBe("https://thisisalink.com");
		expect(html.textContent?.endsWith("）")).toBe(true);
	});

	it("does not create a link for dangerous schemes", () => {
		expect(links("[x](javascript:alert(1))")).toEqual([]);
		expect(links("[x](data:text/html,hi)")).toEqual([]);
	});

	it("keeps untrusted destination behind the confirm (no href)", () => {
		expect(links("[x](https://untrusted-host.invalid)")[0].href).toBeNull();
	});

	it("renders non-link text as-is", () => {
		const html = new MarkDown("no link here [broken").makeHTML();
		expect(html.textContent).toBe("no link here [broken");
	});
});
