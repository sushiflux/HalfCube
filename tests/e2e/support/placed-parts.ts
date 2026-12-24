// Helpers for parts at several places on the demo page (app/src/dev/placed-parts.ts): scenes, and a counter of what is uploaded to the graphics card.
import type { Page } from "@playwright/test";

export interface Part {
  id: string;
  shape: string;
  move: [number, number, number];
  turn: [number, number, number, number];
  color?: string;
  opacity?: number;
}

/** A turn by `angle` (radians) around an axis of any length. */
export function turnOf([x, y, z]: readonly [number, number, number], angle: number): [number, number, number, number] {
  const n = Math.hypot(x, y, z), s = Math.sin(angle / 2) / n;
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
}

/**
 * Counts every vertex and index buffer that is made or written from now on (uniforms are not counted: they are the placements themselves). For both ways to the
 * card; nothing is changed, only looked at.
 */
export const watchUploads = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { __uploads?: { count: number; bytes: number } };
    if (w.__uploads) return;
    const seen = (w.__uploads = { count: 0, bytes: 0 });
    const note = (bytes: number) => {
      seen.count++;
      seen.bytes += bytes;
    };
    const wrap = (owner: object, name: string, look: (args: unknown[]) => void) => {
      const methods = owner as Record<string, (...args: unknown[]) => unknown>;
      const original = methods[name]!;
      methods[name] = function (this: unknown, ...args: unknown[]) {
        look(args);
        return original.apply(this, args);
      };
    };
    const size = (x: unknown) => (typeof x === "number" ? x : ((x as ArrayBufferView | null)?.byteLength ?? 0));
    // GPUBufferUsage.INDEX and VERTEX.
    const geometry = 0x10 | 0x20;
    if (typeof GPUDevice !== "undefined") {
      wrap(GPUDevice.prototype, "createBuffer", ([d]) => {
        const { usage, size: bytes } = d as GPUBufferDescriptor;
        if ((usage & geometry) !== 0) note(bytes);
      });
      wrap(GPUQueue.prototype, "writeBuffer", ([buffer, , data, , bytes]) => {
        if (((buffer as GPUBuffer).usage & geometry) !== 0) note(bytes === undefined ? size(data) : Number(bytes));
      });
    }
    const gl = WebGL2RenderingContext.prototype;
    const isGeometry = (target: unknown) => target === gl.ARRAY_BUFFER || target === gl.ELEMENT_ARRAY_BUFFER;
    wrap(gl, "bufferData", ([target, data]) => {
      if (isGeometry(target)) note(size(data));
    });
    wrap(gl, "bufferSubData", ([target, , data]) => {
      if (isGeometry(target)) note(size(data));
    });
  });

/** What was uploaded since the last call. */
export const takeUploads = (page: Page): Promise<{ count: number; bytes: number }> =>
  page.evaluate(() => {
    const seen = (window as unknown as { __uploads: { count: number; bytes: number } }).__uploads;
    const out = { ...seen };
    seen.count = 0;
    seen.bytes = 0;
    return out;
  });

const COLOURS = ["#c0392b", "#2255aa", "#e8e8e4", "#4a9f5a", "#d8a020"];

/** `count` parts in a raster, each turned its own way; `shapeOf` names their shapes. */
export function rasterOf(count: number, shapeOf: (i: number) => string, spacing = 62): Part[] {
  const columns = Math.ceil(Math.sqrt(count * 1.6));
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    shape: shapeOf(i),
    move: [((i % columns) - (columns - 1) / 2) * spacing, (Math.floor(i / columns) - 2) * spacing, 20 + (i % 3) * 12] as [number, number, number],
    turn: turnOf([1 + (i % 3), (i % 5) - 2, 1], i * 0.83),
    color: COLOURS[i % COLOURS.length]!,
  }));
}
