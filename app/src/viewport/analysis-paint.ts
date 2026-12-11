// A small picture painted with the 2D canvas and used as a texture: the marks at points, their cards and the numbers on faces.
import * as THREE from "three/webgpu";

/** More device pixels per CSS pixel than this show nothing more on a mark of a few millimetres. */
const MOST_PIXELS = 4;

/**
 * A canvas of this size in CSS pixels painted by `paint`, with `pixelRatio` device pixels for each of them (1 to 4), or null where there is no document
 * (the unit tests).
 */
export function paintCanvas(width: number, height: number, pixelRatio: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const scale = Math.min(MOST_PIXELS, Math.max(1, pixelRatio));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width * scale));
  canvas.height = Math.max(1, Math.ceil(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.scale(scale, scale);
  paint(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
