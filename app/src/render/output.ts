// How good and how large a picture gets. Both belong to the user and not to the document: they are remembered with the settings of the program. What the
// document stores (the shape of the picture) is in document/render-setup.ts.
import { ASPECT_RATIO, type RenderAspect } from "../document/render-setup.ts";
import type { RenderMessage, RenderSize } from "./generated/protocol.ts";

export const RENDER_QUALITIES = ["draft", "standard", "fine", "veryFine", "ultra"] as const;
export type RenderQuality = (typeof RENDER_QUALITIES)[number];

export const RENDER_SIZES = ["small", "fullHd", "wqhd", "4k"] as const;
export type RenderSizeName = (typeof RENDER_SIZES)[number];

/** The shorter side of each size in pixels; the longer one follows from the shape of the picture. */
const SHORT_SIDE: Readonly<Record<RenderSizeName, number>> = { small: 720, fullHd: 1080, wqhd: 1440, "4k": 2160 };

/** The pixels of a picture of this size and shape. */
export function pixelsOf(size: RenderSizeName, aspect: RenderAspect): RenderSize {
  const short = SHORT_SIDE[size];
  const [w, h] = ASPECT_RATIO[aspect];
  return w >= h ? { width: Math.round((short * w) / h), height: short } : { width: short, height: Math.round((short * h) / w) };
}

/** The next smaller size, what to try when the memory did not do; null for the smallest. */
export const smallerSize = (size: RenderSizeName): RenderSizeName | null => RENDER_SIZES[RENDER_SIZES.indexOf(size) - 1] ?? null;

/**
 * What a quality asks of the picture program: at most so many samples per pixel, and when a pixel is good enough. Every step was measured closer to a
 * reference than the one before in glass, fine grilles, strong blur and small highlights; plain matte parts already look the same from "standard" on.
 * The denoiser smooths fine detail away, so the best quality does without it and calculates until there is no noise left to see.
 */
export const QUALITY: Readonly<Record<RenderQuality, Pick<RenderMessage, "samples" | "noiseThreshold" | "denoise">>> = {
  draft: { samples: 64, noiseThreshold: 0.1, denoise: true },
  standard: { samples: 512, noiseThreshold: 0.01, denoise: true },
  fine: { samples: 1024, noiseThreshold: 0.005, denoise: true },
  veryFine: { samples: 4096, noiseThreshold: 0.0025, denoise: true },
  ultra: { samples: 16384, noiseThreshold: 0.001, denoise: false },
};

/** What calculates: "auto" leaves it to the picture program (the best that works), "cpu" always takes the processor. */
export const RENDER_DEVICE_CHOICES = ["auto", "cpu"] as const;
export type RenderDeviceChoice = (typeof RENDER_DEVICE_CHOICES)[number];
