import {I18n} from "../i18n.js";
import {MarkDown} from "../app/markdown.js";
import {Dialog} from "../app/settings.js";

const CHANGELOG_STORAGE_KEY = "fermoChangelogVersion";
const CHANGELOG_IMAGE_PATTERN = /!\[([^\]]*)\]\(([^)]+)\)/g;

/* Increment this when updating CHANGELOG_CONTENT to show the popup again. */
export const CHANGELOG_VERSION = 4;

/**
 * Yo dev. here a smalli guidy
 * Markdown changelog content. Images are supported via ![alt](src):
 * - Remote: ![Screenshot](https://example.com/image.png)
 * - Public: ![Logo](/logo.svg)
 * - Bundled: ![Preview](./changelog/preview.png) -> place files in src/public/assets/changelog/
 */
export const CHANGELOG_CONTENT = `# Fermo 1.1.1
Whoa! It's been a while since the last changelog!
Fermo has improved a lot!

You can now import and manage themes?!
Head over to Fermo's Application Settings, and there you go! You can import, create, and manage your themes, and even customize the layout to make Fermo look and feel exactly the way you want!
![themes](./changelog/themes-settings.webp)

You can also choose to load media from other servers only after clicking on it, if you want some extra privacy (Spacebar doesn't proxy embeds or remote images)!

We've also fixed a lot of things to improve your safety and overall experience.

And for developers who want to work on Fermo or the Spacebar server, head over to **Developer Settings**. You might like the last button! :D

# Fermo 1.0.0

Our first numbered release.

## Updates now reach you
Fermo can now pick up new versions in the background, so you get fixes without a manual refresh.

# Fermooo update!

# the translation system is more powerful than ever!
![translate2](./changelog/2-translate.webp)
![translate](./changelog/1-translate.webp)

## Some animations and more visual improvements soon
![visual](./changelog/1-visual.webp)

## New notification sounds!!
![sounds](./changelog/1-sounds.webp)

## Polls! (be careful using them)
![polls](./changelog/1-poll.webp)
`;

function resolveChangelogImageSrc(src: string): string {
	const trimmed = src.trim();
	if (/^(https?:\/\/|data:|\/)/.test(trimmed)) {
		return trimmed;
	}
	return new URL(trimmed, import.meta.url).href;
}

function renderMarkdownFragment(text: string): HTMLElement {
	const markdown = new MarkDown(text, undefined);
	return markdown.makeHTML();
}

function renderChangelogContent(content: string): HTMLElement {
	const container = document.createElement("div");
	container.classList.add("changelogContent");

	let lastIndex = 0;
	for (const match of content.matchAll(CHANGELOG_IMAGE_PATTERN)) {
		const index = match.index ?? 0;
		const textBefore = content.slice(lastIndex, index);
		if (textBefore.trim()) {
			container.append(renderMarkdownFragment(textBefore));
		}

		const img = document.createElement("img");
		img.src = resolveChangelogImageSrc(match[2]);
		img.alt = match[1];
		img.classList.add("changelogImage");
		img.loading = "lazy";
		container.append(img);

		lastIndex = index + match[0].length;
	}

	const remaining = content.slice(lastIndex);
	if (remaining.trim()) {
		container.append(renderMarkdownFragment(remaining));
	}

	return container;
}

function getStoredChangelogVersion(): string | null {
	return localStorage.getItem(CHANGELOG_STORAGE_KEY);
}

export function shouldShowChangelog(): boolean {
	const stored = getStoredChangelogVersion();
	if (stored === "0") return false;
	return stored !== String(CHANGELOG_VERSION);
}

export function showChangelogPopup({force = false} = {}): void {
	if (!force && !shouldShowChangelog()) return;

	const dialog = new Dialog(I18n.changelog.title(), {noSubmit: true});
	const container = document.createElement("div");
	container.classList.add("changelogBody");
	container.append(renderChangelogContent(CHANGELOG_CONTENT));

	dialog.options.addHTMLArea(container);

	dialog.options.addButtonInput("", I18n.changelog.ok(), () => {
		localStorage.setItem(CHANGELOG_STORAGE_KEY, String(CHANGELOG_VERSION));
		dialog.hide();
	});

	const center = dialog.show(false);
	center.classList.add("changelogDialog");
	const background = center.parentElement;
	if (background) {
		background.classList.remove("solidBackground");
		background.classList.add("changelogBackdrop");
	}
}
