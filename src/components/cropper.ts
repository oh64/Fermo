import {I18n} from "../i18n.js";
import {getViewportHeight, getViewportWidth, removeAni} from "../utils/utils.js";
import {applyPalette, GIFEncoder, quantize} from "gifenc";

const MIN_SIZE = 12;
const BUTTON_BAR = 140;
type Handle = "nw" | "ne" | "sw" | "se";
type DragMode = Handle | "move" | "new";

/**
 * An image crop editor shown as a full screen overlay.
 */
export class ImageCropper {
	static async cropGif(
		file: globalThis.File,
		crop: {x: number; y: number; width: number; height: number},
	): Promise<globalThis.File> {
		const decoder = new ImageDecoder({data: await file.arrayBuffer(), type: file.type});
		await decoder.tracks.ready;
		const track = decoder.tracks[0];
		if (!track) throw new Error("The gif has no frames");
		const frameCount = track.frameCount;
		if (!frameCount) throw new Error("The gif has no frames");
		//ImageTrack uses -1 for infinite, gifenc uses -1 for once and 0 for forever
		const sourceRepeat = track.repetitionCount;
		const repeat = sourceRepeat === -1 ? 0 : sourceRepeat === 0 ? -1 : sourceRepeat;
		const canvas = document.createElement("canvas");
		canvas.width = crop.width;
		canvas.height = crop.height;
		const ctx = canvas.getContext("2d", {willReadFrequently: true}) as CanvasRenderingContext2D;
		const gif = GIFEncoder();
		try {
			for (let frame = 0; frame < frameCount; frame++) {
				const {image} = await decoder.decode({frameIndex: frame});
				try {
					ctx.clearRect(0, 0, crop.width, crop.height);
					ctx.drawImage(
						image,
						crop.x,
						crop.y,
						crop.width,
						crop.height,
						0,
						0,
						crop.width,
						crop.height,
					);
					const data = ctx.getImageData(0, 0, crop.width, crop.height);
					//VideoFrame durations are in microseconds, gifs can't go under 20ms
					const delay = Math.max(20, Math.round((image.duration ?? 100000) / 1000));
					const pixels = data.data;
					let hasAlpha = false;
					for (let pixel = 3; pixel < pixels.length; pixel += 4) {
						if (pixels[pixel] !== 255) {
							hasAlpha = true;
							break;
						}
					}
					if (hasAlpha) {
						const format = "rgba4444" as const;
						const palette = quantize(pixels, 256, {format, oneBitAlpha: true});
						const index = applyPalette(pixels, palette, format);
						const transparentIndex = palette.findIndex((color) => color[3] === 0);
						gif.writeFrame(index, crop.width, crop.height, {
							palette,
							delay,
							repeat,
							transparent: transparentIndex >= 0,
							transparentIndex: transparentIndex < 0 ? 0 : transparentIndex,
						});
					} else {
						const palette = quantize(pixels, 256);
						const index = applyPalette(pixels, palette);
						gif.writeFrame(index, crop.width, crop.height, {palette, delay, repeat});
					}
				} finally {
					image.close();
				}
				//Give the browser a tick between frames so the tab doesn't lock up
				await new Promise((res) => setTimeout(res));
			}
		} finally {
			decoder.close();
		}
		gif.finish();
		const bytes = new Uint8Array(gif.bytesView());
		const dot = file.name.lastIndexOf(".");
		const base = dot > 0 ? file.name.slice(0, dot) : file.name;
		return new globalThis.File([bytes], `${base}.gif`, {type: "image/gif"});
	}

	/**
	 * Asks the user to cut a region out of the given image.
	 * @returns the cropped file, the original file if the user chose not to
	 * crop, or null if the user cancelled.
	 */
	static async crop(file: globalThis.File): Promise<globalThis.File | null> {
		const url = URL.createObjectURL(file);
		const img = await new Promise<HTMLImageElement | null>((res) => {
			const loading = new Image();
			loading.onload = () => res(loading);
			loading.onerror = () => res(null);
			loading.src = url;
		});
		const natW = img?.naturalWidth || 0;
		const natH = img?.naturalHeight || 0;
		if (!img || !natW || !natH) {
			URL.revokeObjectURL(url);
			return null;
		}

		const background = document.createElement("div");
		background.classList.add("background", "cropBackground");
		background.style.zIndex = "250";
		background.tabIndex = 0;

		const modal = document.createElement("div");
		modal.classList.add("cropModal");

		const area = document.createElement("div");
		area.classList.add("cropArea");
		const shown = document.createElement("img");
		shown.classList.add("cropImg");
		shown.alt = "";
		shown.src = url;
		shown.draggable = false;
		const selection = document.createElement("div");
		selection.classList.add("cropSelection");
		area.append(shown, selection);

		const rect = {x: 0, y: 0, w: 0, h: 0};
		const update = () => {
			selection.style.left = rect.x + "px";
			selection.style.top = rect.y + "px";
			selection.style.width = rect.w + "px";
			selection.style.height = rect.h + "px";
		};
		for (const handle of ["nw", "ne", "sw", "se"] as const) {
			const corner = document.createElement("div");
			corner.classList.add("cropHandle", "cropHandle-" + handle);
			corner.dataset.mode = handle;
			selection.append(corner);
		}

		const fit = (oldWidth = 0, oldHeight = 0) => {
			const scale = Math.min(
				(getViewportWidth() - 32) / natW,
				(getViewportHeight() - BUTTON_BAR) / natH,
				1,
			);
			area.style.width = Math.max(1, Math.round(natW * scale)) + "px";
			area.style.height = Math.max(1, Math.round(natH * scale)) + "px";
			const width = area.clientWidth;
			const height = area.clientHeight;
			if (oldWidth && oldHeight && (oldWidth !== width || oldHeight !== height)) {
				rect.x = (rect.x / oldWidth) * width;
				rect.y = (rect.y / oldHeight) * height;
				rect.w = (rect.w / oldWidth) * width;
				rect.h = (rect.h / oldHeight) * height;
			}
			rect.x = Math.min(rect.x, Math.max(0, width - MIN_SIZE));
			rect.y = Math.min(rect.y, Math.max(0, height - MIN_SIZE));
			rect.w = Math.min(rect.w || width, width - rect.x);
			rect.h = Math.min(rect.h || height, height - rect.y);
			update();
		};
		fit();
		const onResize = () => fit(area.clientWidth, area.clientHeight);
		window.addEventListener("resize", onResize);

		let mode: DragMode | null = null;
		let startX = 0;
		let startY = 0;
		const startRect = {...rect};
		const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));
		area.addEventListener("pointerdown", (e) => {
			e.preventDefault();
			const bounds = area.getBoundingClientRect();
			const px = e.clientX - bounds.left;
			const py = e.clientY - bounds.top;
			mode = ((e.target as HTMLElement).dataset.mode as DragMode) || "move";
			if (
				mode === "move" &&
				(px < rect.x || px > rect.x + rect.w || py < rect.y || py > rect.y + rect.h)
			) {
				mode = "new";
			}
			if (mode === "new") {
				rect.x = startX = px;
				rect.y = startY = py;
				rect.w = rect.h = 0;
			} else {
				startX = px;
				startY = py;
				startRect.x = rect.x;
				startRect.y = rect.y;
				startRect.w = rect.w;
				startRect.h = rect.h;
			}
			update();
			area.setPointerCapture(e.pointerId);
		});
		area.addEventListener("pointermove", (e) => {
			if (!mode) return;
			const bounds = area.getBoundingClientRect();
			const px = clamp(e.clientX - bounds.left, area.clientWidth);
			const py = clamp(e.clientY - bounds.top, area.clientHeight);
			if (mode === "new") {
				rect.x = Math.min(startX, px);
				rect.y = Math.min(startY, py);
				rect.w = Math.abs(px - startX);
				rect.h = Math.abs(py - startY);
			} else if (mode === "move") {
				rect.x = clamp(startRect.x + px - startX, area.clientWidth - rect.w);
				rect.y = clamp(startRect.y + py - startY, area.clientHeight - rect.h);
			} else {
				const right = startRect.x + startRect.w;
				const bottom = startRect.y + startRect.h;
				const west = mode.includes("w");
				const north = mode.includes("n");
				rect.x = west ? Math.min(px, right - MIN_SIZE) : startRect.x;
				rect.y = north ? Math.min(py, bottom - MIN_SIZE) : startRect.y;
				rect.w = west ? right - rect.x : Math.max(MIN_SIZE, px - startRect.x);
				rect.h = north ? bottom - rect.y : Math.max(MIN_SIZE, py - startRect.y);
				if (!west) rect.w = Math.min(rect.w, area.clientWidth - rect.x);
				if (!north) rect.h = Math.min(rect.h, area.clientHeight - rect.y);
			}
			update();
		});
		const endDrag = () => {
			mode = null;
			if (rect.w < MIN_SIZE || rect.h < MIN_SIZE) {
				rect.x = rect.y = 0;
				rect.w = area.clientWidth;
				rect.h = area.clientHeight;
				update();
			}
		};
		area.addEventListener("pointerup", endDrag);
		area.addEventListener("pointercancel", endDrag);

		let finish: (file: globalThis.File | null) => void;
		const done = new Promise<globalThis.File | null>((res) => (finish = res));
		let closed = false;
		const close = (result: globalThis.File | null) => {
			if (closed) return;
			closed = true;
			URL.revokeObjectURL(url);
			window.removeEventListener("resize", onResize);
			removeAni(background);
			finish(result);
		};

		const buttons = document.createElement("div");
		buttons.classList.add("cropButtons");
		const cancel = document.createElement("button");
		cancel.textContent = I18n.cancel();
		cancel.onclick = () => close(null);
		const skip = document.createElement("button");
		skip.textContent = I18n.crop.noCrop();
		skip.onclick = () => close(file);
		const confirm = document.createElement("button");
		confirm.textContent = I18n.crop.confirm();
		confirm.classList.add("cropConfirm");
		confirm.onclick = async () => {
			const scale = natW / (area.clientWidth || natW);
			const x = clamp(Math.round(rect.x * scale), natW);
			const y = clamp(Math.round(rect.y * scale), natH);
			const width = clamp(Math.round(rect.w * scale), natW - x);
			const height = clamp(Math.round(rect.h * scale), natH - y);
			if (!width || !height) {
				close(file);
				return;
			}
			if (file.type === "image/gif" && "ImageDecoder" in globalThis) {
				try {
					close(await ImageCropper.cropGif(file, {x, y, width, height}));
				} catch {
					close(file);
				}
				return;
			}
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			canvas.getContext("2d")?.drawImage(img, x, y, width, height, 0, 0, width, height);
			const type =
				file.type === "image/jpeg" || file.type === "image/webp" ? file.type : "image/png";
			canvas.toBlob(
				(blob) => {
					if (!blob) return close(file);
					const dot = file.name.lastIndexOf(".");
					const base = dot > 0 ? file.name.slice(0, dot) : file.name;
					const ext = type === "image/jpeg" ? "jpg" : type.slice("image/".length);
					close(new globalThis.File([blob], `${base}.${ext}`, {type}));
				},
				type,
				0.92,
			);
		};
		buttons.append(cancel, skip, confirm);
		modal.append(area, buttons);
		background.append(modal);
		document.body.append(background);
		background.focus();
		background.onkeydown = (e) => {
			if (e.key !== "Escape") return;
			e.stopImmediatePropagation();
			close(null);
		};
		return done;
	}
}
