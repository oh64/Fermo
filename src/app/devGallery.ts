import {I18n} from "../i18n.js";
import {Channel} from "./channel.js";
import {Message} from "./message.js";
import {Role} from "./role.js";
import {User} from "./user.js";
import {SnowFlake} from "../ui/snowflake.js";
import {removeAni} from "../utils/utils.js";
import type {Guild} from "./guild.js";
import type {Localuser} from "./localuser.js";
import type {embedjson, filejson, messagejson, rolesjson, userjson} from "../ui/jsontypes.js";

// fake channel rendering ~every kind of message element the client supports

const DEMO_CHANNEL_ID = "fermo-gallery";
const ID_EPOCH = new Date("2024-06-01T12:00:00Z");

let nextIdOffset = 0;
function demoId(): string {
	return (BigInt(SnowFlake.DateToID(ID_EPOCH)) + BigInt(nextIdOffset++)).toString();
}

function svgDataUri(label: string, bg: string, width = 400, height = 240): string {
	const svg =
		`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
		`<rect width="100%" height="100%" fill="${bg}"/>` +
		`<text x="50%" y="50%" fill="#ffffff" font-family="sans-serif" font-size="26" ` +
		`text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
	return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

type Author = {json: userjson};

let hideOpenOverlay: (() => void) | undefined;

export function closeUiGallery(): void {
	hideOpenOverlay?.();
}

export function openUiGallery(localuser: Localuser): void {
	closeUiGallery();

	const view = buildUiGalleryView(localuser);
	showOverlay(view.element, () => view.destroy());
}

export function buildUiGalleryView(localuser: Localuser): {
	element: HTMLElement;
	destroy: () => void;
} {
	const guild = pickGuild(localuser);
	if (!guild) {
		console.error("[UiGallery] No guild available to host the demo channel");
		const error = document.createElement("div");
		error.classList.add("uiGalleryScrollWrap");
		return {element: error, destroy: () => {}};
	}

	const cleanup: (() => void)[] = [];

	const demo = buildDemoChannel(guild);

	const demoRole = buildDemoRole(guild, cleanup);
	const authors = {
		aurora: devUser(localuser, guild, "Aurora", {
			accent_color: 0xe91e63,
			pronouns: "she/her",
		}),
		marcus: devUser(localuser, guild, "Marcus", {accent_color: 0x00bcd4}),
		orbit: devUser(localuser, guild, "Orbit", {bot: true, accent_color: 0x5865f2}),
	};
	cleanup.push(
		...Object.values(authors).map((author) => () => localuser.userMap.delete(author.json.id)),
	);

	const samples = buildSamples(localuser, guild, authors, demoRole);
	const container = renderSamples(demo, samples);

	const scrollWrap = document.createElement("div");
	scrollWrap.classList.add("uiGalleryScrollWrap");
	const scroller = document.createElement("div");
	scroller.classList.add("uiGalleryScroller");
	scroller.append(container);
	scrollWrap.append(scroller);

	return {
		element: scrollWrap,
		destroy: () => {
			for (const fn of cleanup.reverse()) fn();
		},
	};
}

function pickGuild(localuser: Localuser): Guild | undefined {
	return (
		localuser.focusGuild ??
		[...localuser.guildids.values()].find((guild) => guild.id !== "@me") ??
		localuser.guildids.get("@me")
	);
}

function buildDemoChannel(guild: Guild): Channel {
	const channel = new Channel(-1, guild, DEMO_CHANNEL_ID);
	channel.messages = new Map();
	channel.idToPrev = new Map();
	channel.idToNext = new Map();
	channel.setUpInfiniteScroller();

	channel.type = 0;
	channel.name = "ui-showcase";
	channel.topic = "";
	channel.nsfw = false;
	channel.position = 0;
	channel.guild_id = guild.id;
	channel.children = [];
	channel.parent = undefined;
	channel.permission_overwrites = new Map();
	channel.permission_overwritesar = [];
	channel.message_notifications = 3;
	channel.rate_limit_per_user = 0;
	return channel;
}

function buildDemoRole(guild: Guild, cleanup: (() => void)[]): Role {
	const existing = guild.roles?.[0];
	if (existing) return existing;

	const role = new Role(
		{
			id: demoId(),
			name: "Showcase",
			color: 0xeb459e,
			permissions: "0",
			position: 1,
			hoist: false,
			mentionable: true,
		} as unknown as rolesjson,
		guild,
	);
	guild.roleids.set(role.id, role);
	cleanup.push(() => {
		guild.roleids.delete(role.id);
		document.documentElement.style.removeProperty(`--role-${role.id}`);
	});
	return role;
}

function devUser(
	localuser: Localuser,
	guild: Guild,
	username: string,
	extra: Partial<userjson> = {},
): Author {
	const id = demoId();
	const json = {
		id,
		username,
		discriminator: "0",
		public_flags: 0,
		avatar: null,
		accent_color: 0x5865f2,
		bio: "",
		bot: false,
		premium_since: "",
		premium_type: 0,
		badge_ids: [],
		...extra,
	} as unknown as userjson;

	const user = new User(json, localuser);
	user.avatar = "";
	user.members.set(guild, undefined);
	return {json};
}

type Sample = {label?: string; json: messagejson};

function buildSamples(
	localuser: Localuser,
	guild: Guild,
	authors: Record<string, Author>,
	demoRole: Role,
): Sample[] {
	const me = localuser.user;
	const aurora = authors.aurora;
	const marcus = authors.marcus;
	const orbit = authors.orbit;

	let minutes = 90;
	const stamp = (skip = 1) => new Date(Date.now() - (minutes -= skip) * 60000).toISOString();

	const msg = (
		author: Author,
		content: string,
		extra: Record<string, unknown> = {},
		skip = 1,
	): messagejson =>
		({
			id: demoId(),
			channel_id: DEMO_CHANNEL_ID,
			guild_id: guild.id,
			author: author.json,
			content,
			timestamp: stamp(skip),
			edited_timestamp: null,
			tts: false,
			mention_everyone: false,
			mentions: [],
			attachments: [],
			embeds: [],
			nonce: "",
			pinned: false,
			type: 0,
			...extra,
		}) as unknown as messagejson;

	const samples: Sample[] = [];

	//region text & markdown
	samples.push(
		{label: "Text & Markdown", json: msg(aurora, "Hey everyone, welcome to the UI showcase!")},
		{
			json: msg(
				aurora,
				"**bold**, *italic*, __underline__, ~~strike~~, `inline code`, ||a spoiler||\n" +
					"> a quote line\n- first item\n- second item\n[an actual link](https://example.com)",
			),
		},
		{
			json: msg(
				aurora,
				'Here\'s a code block:\n```ts\nconst greeting: string = "hello";\nconsole.log(greeting);\n```',
			),
		},
		{json: msg(marcus, "Grouped message, no avatar repeated.")},
		{json: msg(marcus, "Still grouped, sent a few seconds later.")},
		{
			json: msg(
				marcus,
				"New avatar again: more than 10 minutes passed (also edited).",
				{edited_timestamp: new Date().toISOString()},
				15,
			),
		},
	);
	//endregion

	//region mentions
	samples.push(
		{label: "Mentions", json: msg(marcus, `Hi <@${me.id}>, have you seen this?`)},
		{json: msg(marcus, `Pinging the role <@&${demoRole.id}> right here.`)},
		{json: msg(marcus, "Shouting at @everyone and @here.")},
	);
	//endregion

	//region replies
	const replied = msg(aurora, "The message being replied to.");
	samples.push(
		{label: "Replies", json: replied},
		{
			json: msg(marcus, "A reply to it.", {
				message_reference: {
					guild_id: guild.id,
					channel_id: DEMO_CHANNEL_ID,
					message_id: replied.id,
				},
			}),
		},
	);
	//endregion

	//region system messages
	samples.push(
		{label: "System messages", json: msg(aurora, "", {type: 7})},
		{
			json: msg(aurora, "", {
				type: 6,
				message_reference: {
					guild_id: guild.id,
					channel_id: DEMO_CHANNEL_ID,
					message_id: replied.id,
				},
			}),
		},
	);
	//endregion

	//region embeds
	const banner = svgDataUri("Embed image", "#3ba55d", 500, 280);
	samples.push(
		{label: "Embeds", json: msg(orbit, "Here's a rich embed with everything in it.")},
		{
			json: msg(orbit, "", {
				embeds: [
					{
						type: "rich",
						color: 0x5865f2,
						author: {name: "Orbit", icon_url: svgDataUri("O", "#5865f2", 64, 64)},
						title: "A rich embed title",
						url: "https://example.com",
						description:
							"Supports **markdown**, fields, images, footers and a color bar on the left.",
						fields: [
							{name: "Inline field", value: "value", inline: true},
							{name: "Another inline", value: "value", inline: true},
							{name: "Full width field", value: "spans the whole width", inline: false},
						],
						image: {url: banner, width: 500, height: 280},
						footer: {text: "Footer text", icon_url: svgDataUri("F", "#5865f2", 64, 64)},
						timestamp: new Date().toISOString(),
					} as unknown as embedjson,
				],
			}),
		},
		{
			json: msg(orbit, "", {
				embeds: [
					{
						type: "image",
						url: svgDataUri("Image embed", "#ed4245", 500, 280),
					} as unknown as embedjson,
				],
			}),
		},
		{
			json: msg(orbit, "", {
				embeds: [
					{
						type: "article",
						provider: {name: "Example provider"},
						author: {name: "Article author"},
						title: "Article or video embed",
						url: "https://example.com",
						description: "Title, provider, thumbnail and a click-through link.",
						thumbnail: {
							url: svgDataUri("Thumb", "#faa61a", 160, 160),
							proxy_url: "",
							width: 160,
							height: 160,
						},
					} as unknown as embedjson,
				],
			}),
		},
	);
	//endregion

	//region attachments
	samples.push(
		{label: "Attachments", json: msg(aurora, "An image attachment:")},
		{
			json: msg(aurora, "", {
				attachments: [
					attachment(
						"chart.png",
						"image/png",
						svgDataUri("Attachment", "#3ba55d", 400, 240),
						400,
						240,
					),
				],
			}),
		},
		{
			json: msg(aurora, "And a spoiler one:", {
				attachments: [
					attachment(
						"SPOILER_secret.png",
						"image/png",
						svgDataUri("Spoiler", "#747f8d", 400, 240),
						400,
						240,
					),
				],
			}),
		},
	);
	//endregion

	//region reactions
	samples.push(
		{label: "Reactions", json: msg(marcus, "React to me!")},
		{
			json: msg(marcus, "", {
				reactions: [
					{count: 4, me: true, emoji: {name: "👍", id: null}},
					{count: 12, me: false, emoji: {name: "🔥", id: null}},
					{count: 1, me: false, emoji: {name: "🤌", id: null}},
				],
			}),
		},
	);
	//endregion

	//region poll
	samples.push(
		{label: "Poll", json: msg(aurora, "Don't forget to vote:")},
		{
			json: msg(aurora, "", {
				poll: {
					question: {text: "Favourite element of the UI?"},
					answers: [
						{answer_id: 1, poll_media: {text: "Embeds"}},
						{answer_id: 2, poll_media: {text: "Reactions"}},
						{answer_id: 3, poll_media: {text: "Polls (obviously)"}},
					],
					expiry: new Date(Date.now() + 86400000).toISOString(),
					allow_multiselect: false,
					layout_type: 1,
				},
			}),
		},
	);
	//endregion

	//region components
	const mediaItem = {
		id: demoId(),
		url: svgDataUri("Media gallery", "#00b0f4", 400, 220),
		content_type: "image/svg+xml",
		width: 400,
		height: 220,
	};
	samples.push(
		{label: "Components", json: msg(orbit, "Buttons in every style:")},
		{
			json: msg(orbit, "", {
				components: [
					{
						type: 1,
						components: [
							button("Primary", 1),
							button("Secondary", 2),
							button("Success", 3),
							button("Danger", 4),
						],
					},
					{
						type: 1,
						components: [
							{
								type: 2,
								custom_id: "gallery_link",
								label: "Link button",
								style: 5,
								url: "https://example.com",
							},
							{type: 2, custom_id: "gallery_disabled", label: "Disabled", style: 2, disabled: true},
						],
					},
					{
						type: 3,
						custom_id: "gallery_select",
						placeholder: "Pick an option",
						options: [
							{label: "First option", value: "one", description: "With a description"},
							{label: "Second option", value: "two"},
							{label: "Third option", value: "three"},
						],
					},
				],
			}),
		},
		{label: "Container components", json: msg(orbit, "A container with sections & media:")},
		{
			json: msg(orbit, "", {
				components: [
					{
						type: 17,
						accent_color: 0x5865f2,
						components: [
							{type: 10, content: "**Text display** inside a container."},
							{type: 14, divider: true, spacing: 1},
							{type: 12, items: [{media: mediaItem, description: "Media gallery item"}]},
						],
					},
				],
			}),
		},
	);
	//endregion

	//region misc
	samples.push(
		{label: "Misc", json: msg(orbit, "Bot messages get the bot tag.")},
		{json: msg(aurora, "Only you can see this.", {flags: 1 << 6})},
	);
	//endregion

	return samples;
}

function button(label: string, style: 1 | 2 | 3 | 4 | 5 | 6) {
	return {type: 2, custom_id: `gallery_${label.toLowerCase()}`, label, style};
}

function attachment(
	filename: string,
	contentType: string,
	url: string,
	width?: number,
	height?: number,
): filejson {
	return {
		id: demoId(),
		filename,
		content_type: contentType,
		url,
		size: 0,
		width,
		height,
	};
}

function renderSamples(demo: Channel, samples: Sample[]): HTMLElement {
	const container = document.createElement("div");
	container.classList.add("uiGalleryMessages");

	let previous: Message | undefined;
	for (const sample of samples) {
		if (sample.label) {
			container.append(sectionDivider(sample.label));
			previous = undefined;
		}
		const message = new Message(sample.json, demo, true);
		if (previous && previous.author.id === message.author.id) {
			demo.idToPrev.set(message.id, previous.id);
			demo.idToNext.set(previous.id, message.id);
		}
		demo.messages.set(message.id, message);
		container.append(message.buildhtml(previous));
		previous = message;
	}
	return container;
}

function sectionDivider(label: string): HTMLElement {
	const divider = document.createElement("div");
	divider.classList.add("uiGallerySection");
	const before = document.createElement("hr");
	const span = document.createElement("span");
	span.textContent = label;
	const after = document.createElement("hr");
	divider.append(before, span, after);
	return divider;
}

function showOverlay(
	content: HTMLElement,
	onClose: () => void,
): {background: HTMLElement; close: () => void} {
	const background = document.createElement("div");
	background.id = "uiGalleryBg";
	background.classList.add("background");

	const panel = document.createElement("div");
	panel.classList.add("uiGalleryPanel");

	const header = document.createElement("div");
	header.classList.add("uiGalleryHeader", "flexltr");
	const title = document.createElement("h2");
	title.classList.add("uiGalleryTitle");
	title.textContent = I18n.devSettings.uiGallery();
	const close = document.createElement("button");
	close.classList.add("svg-x", "uiGalleryClose");
	close.setAttribute("aria-label", "Close");
	header.append(title, close);

	const scrollWrap = document.createElement("div");
	scrollWrap.classList.add("uiGalleryScrollWrap");
	const scroller = document.createElement("div");
	scroller.classList.add("uiGalleryScroller");
	scroller.append(content);
	scrollWrap.append(scroller);

	panel.append(header, scrollWrap);
	background.append(panel);
	document.body.append(background);

	const escHandler = (event: KeyboardEvent) => {
		if (event.key === "Escape") hide();
	};
	const hide = () => {
		if (hideOpenOverlay !== hide) return;
		hideOpenOverlay = undefined;
		document.removeEventListener("keydown", escHandler);
		background.removeEventListener("click", outside);
		onClose();
		removeAni(background);
	};
	const outside = (event: MouseEvent) => {
		if (event.target === background) hide();
	};
	close.onclick = hide;
	background.addEventListener("click", outside);
	document.addEventListener("keydown", escHandler);
	hideOpenOverlay = hide;

	return {background, close: hide};
}
