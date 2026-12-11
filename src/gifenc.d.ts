//Minimal typings for parts of gifenc we use (https://github.com/mattdesl/gifenc)
//The package doesn't seems to ship them
declare module "gifenc" {
	export function GIFEncoder(opts?: {initialCapacity?: number; auto?: boolean}): {
		writeFrame: (
			index: Uint8Array,
			width: number,
			height: number,
			opts?: {
				palette?: number[][];
				first?: boolean;
				transparent?: boolean;
				transparentIndex?: number;
				delay?: number;
				repeat?: number;
				dispose?: number;
				colorDepth?: number;
			},
		) => void;
		finish: () => void;
		bytes: () => Uint8Array;
		bytesView: () => Uint8Array;
		reset: () => void;
	};
	export function quantize(
		rgba: Uint8Array | Uint8ClampedArray,
		maxColors: number,
		opts?: {
			format?: "rgb565" | "rgb444" | "rgba4444";
			oneBitAlpha?: boolean | number;
			clearAlpha?: boolean;
			clearAlphaThreshold?: number;
			clearAlphaColor?: number;
		},
	): number[][];
	export function applyPalette(
		rgba: Uint8Array | Uint8ClampedArray,
		palette: number[][],
		format?: "rgb565" | "rgb444" | "rgba4444",
	): Uint8Array;
}
