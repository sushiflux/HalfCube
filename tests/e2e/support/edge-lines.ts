// Compares what the 3D view really draws with what it should draw, for a body from the engine (tests/fixtures/meshes): the B-rep edge lines
// (BodyData.edges) and the silhouettes the viewer sees (silhouette.ts, the same test the GPU makes). The expected lines are projected with
// the viewport's own worldToClient and set against the pixels of its canvas, so a line that is missing, a line that is not expected (a seam,
// a doubled line, a line at a pole) and a line with a gap all show up. Works on the demo page (one view) and on every pane of the main
// window's multi-view.
import type { Page } from "@playwright/test";
import type { ViewState } from "../../../app/src/viewport/camera.ts";
import { isSilhouetteEdge, silhouetteCandidates, viewerOf, type SilhouetteCandidates, type SilhouetteViewer } from "../../../app/src/viewport/silhouette.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";
import { colourDistance, decodePng, pixelAt, type Image } from "./png.ts";

export type Point = { x: number; y: number };
export interface CanvasShot {
  image: Image;
  /** Where the canvas is on the page, CSS pixels. */
  rect: { left: number; top: number; width: number; height: number };
  /** Image pixels per CSS pixel. */
  scale: number;
}

/** One 3D view the checks can look at. */
export interface LineTarget {
  view(): Promise<ViewState>;
  /** Client coordinates of 3D points, null where a point has no place on the screen. */
  project(points: number[][]): Promise<(Point | null)[]>;
  /** The canvas as drawn. */
  capture(): Promise<CanvasShot>;
}

type DemoWindow = { __viewportDemo: { viewport: Record<string, (...a: unknown[]) => unknown> } };
type GroupWindow = { __halfcube: { viewport: { paneViewport(slot: number): Record<string, unknown> } } };

function shotOf(png: string, rect: CanvasShot["rect"]): CanvasShot {
  const image = decodePng(Buffer.from(png, "base64"));
  return { image, rect, scale: image.width / rect.width };
}

/** The viewport of the demo page (?demo=viewport). */
export function demoTarget(page: Page): LineTarget {
  return {
    view: () => page.evaluate(() => (window as unknown as DemoWindow).__viewportDemo.viewport.getView!() as ViewState),
    project: (points) => page.evaluate((p) => p.map((q) => (window as unknown as DemoWindow).__viewportDemo.viewport.worldToClient!(q) as Point | null), points),
    async capture() {
      const r = await page.evaluate(async () => {
        const v = (window as unknown as DemoWindow).__viewportDemo.viewport as unknown as { capture(n: number): Promise<Uint8Array | null>; canvas: HTMLCanvasElement };
        const bytes = (await v.capture(1 << 15)) ?? new Uint8Array();
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const box = v.canvas.getBoundingClientRect();
        return { png: btoa(binary), rect: { left: box.left, top: box.top, width: box.width, height: box.height } };
      });
      return shotOf(r.png, r.rect);
    },
  };
}

/** One pane of the multi-view in the main window (window.__halfcube.viewport). */
export function paneTarget(page: Page, slot: number): LineTarget {
  return {
    view: () => page.evaluate((s) => ((window as unknown as GroupWindow).__halfcube.viewport.paneViewport(s) as unknown as { getView(): ViewState }).getView(), slot),
    project: (points) =>
      page.evaluate(([s, p]: [number, number[][]]) => p.map((q) => ((window as unknown as GroupWindow).__halfcube.viewport.paneViewport(s) as unknown as { worldToClient(q: number[]): Point | null }).worldToClient(q)), [slot, points] as [number, number[][]]),
    async capture() {
      const r = await page.evaluate(async (s) => {
        const v = (window as unknown as GroupWindow).__halfcube.viewport.paneViewport(s) as unknown as { capture(n: number): Promise<Uint8Array | null>; canvas: HTMLCanvasElement };
        const bytes = (await v.capture(1 << 15)) ?? new Uint8Array();
        let binary = "";
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const box = v.canvas.getBoundingClientRect();
        return { png: btoa(binary), rect: { left: box.left, top: box.top, width: box.width, height: box.height } };
      }, slot);
      return shotOf(r.png, r.rect);
    },
  };
}

/** The lines a body should show from this view: its B-rep edge polylines and the outline segments the viewer sees. */
export interface ExpectedLines {
  /** x0 y0 z0 x1 y1 z1 per segment. */
  segments: number[][];
  /** How many of them (the first ones) are B-rep edge segments. */
  edgeSegments: number;
}

export function expectedLines(body: BodyData, candidates: SilhouetteCandidates, viewer: SilhouetteViewer): ExpectedLines {
  const segments: number[][] = [];
  const e = body.edges;
  if (e) {
    for (let i = 0; i < e.ids.length; i++) {
      for (let v = e.offsets[i]!; v + 1 < e.offsets[i + 1]!; v++) segments.push(Array.from(e.positions.subarray(v * 3, v * 3 + 6)));
    }
  }
  const edgeSegments = segments.length;
  for (let i = 0; i < candidates.count; i++) if (isSilhouetteEdge(candidates, i, viewer)) segments.push(Array.from(candidates.positions.subarray(i * 6, i * 6 + 6)));
  return { segments, edgeSegments };
}

/** The pixel position (image pixels) of both ends of every segment; null where an end is not on the screen. */
export async function projectSegments(target: LineTarget, segments: number[][], shot: CanvasShot): Promise<({ a: Point; b: Point } | null)[]> {
  const points = segments.flatMap((s) => [[s[0]!, s[1]!, s[2]!], [s[3]!, s[4]!, s[5]!]]);
  const projected = await target.project(points);
  const toImage = (p: Point): Point => ({ x: (p.x - shot.rect.left) * shot.scale, y: (p.y - shot.rect.top) * shot.scale });
  return segments.map((_, i) => {
    const a = projected[i * 2], b = projected[i * 2 + 1];
    return a && b ? { a: toImage(a), b: toImage(b) } : null;
  });
}

/** True where the pixel differs clearly from the background (a plain colour: nothing but lines on it). */
const isInk = (img: Image, x: number, y: number, background: readonly [number, number, number]): boolean => colourDistance(pixelAt(img, x, y), background) > 30;

/** A mask (one byte per image pixel) of everything within `radius` image pixels of a segment. */
export function lineMask(projected: ({ a: Point; b: Point } | null)[], img: Image, radius: number): Uint8Array {
  const mask = new Uint8Array(img.width * img.height);
  const mark = (x: number, y: number) => {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const px = Math.round(x + dx), py = Math.round(y + dy);
        if (px >= 0 && py >= 0 && px < img.width && py < img.height && dx * dx + dy * dy <= radius * radius) mask[py * img.width + px] = 1;
      }
    }
  };
  for (const p of projected) {
    if (!p) continue;
    const len = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
    const n = Math.max(1, Math.ceil(len / 0.5));
    for (let k = 0; k <= n; k++) mark(p.a.x + ((p.b.x - p.a.x) * k) / n, p.a.y + ((p.b.y - p.a.y) * k) / n);
  }
  return mask;
}

export interface LineComparison {
  /** Pixels that show a line. */
  ink: number;
  /** Line pixels farther than the tolerance from every expected segment. */
  falseInk: number;
  /** Where the first false pixels are (image pixels), for the message. */
  where: string[];
  /** Expected segments (long enough to test, on the canvas) without a line pixel at their middle. */
  missing: number;
  tested: number;
  /** Which kind (edge or outline) the first missing segments are, for the message. */
  missingKinds: string[];
}

/**
 * Draws the expected segments into a mask (a few pixels wide) and compares it with the ink on the canvas: ink outside the mask is a line
 * nobody expected, and with `complete` every expected segment must have ink at its middle. Needs a canvas with nothing but lines on a plain
 * colour: the see-through wireframe (all lines visible), or the hidden-line styles (faces draw no colour) for the first check only.
 */
export async function compareLines(target: LineTarget, expected: ExpectedLines, options: { complete: boolean }): Promise<LineComparison> {
  const shot = await target.capture();
  const img = shot.image;
  const background = pixelAt(img, 2, 2);
  const projected = await projectSegments(target, expected.segments, shot);
  const mask = lineMask(projected, img, Math.ceil(2 + shot.scale));
  let ink = 0, falseInk = 0;
  const where: string[] = [];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (!isInk(img, x, y, background)) continue;
      ink++;
      if (mask[y * img.width + x]) continue;
      falseInk++;
      if (where.length < 4) where.push(`${x},${y}`);
    }
  }
  let missing = 0, tested = 0;
  const missingKinds: string[] = [];
  if (options.complete) {
    projected.forEach((p, i) => {
      if (!p) return;
      const mx = (p.a.x + p.b.x) / 2, my = (p.a.y + p.b.y) / 2;
      if (mx < 4 || my < 4 || mx > img.width - 5 || my > img.height - 5) return;
      tested++;
      let found = false;
      for (let dy = -2; dy <= 2 && !found; dy++) for (let dx = -2; dx <= 2 && !found; dx++) found = isInk(img, mx + dx, my + dy, background);
      if (found) return;
      missing++;
      if (missingKinds.length < 4) missingKinds.push(`${i < expected.edgeSegments ? "edge" : "outline"} segment ${i} at ${mx.toFixed(0)},${my.toFixed(0)}`);
    });
  }
  return { ink, falseInk, where, missing, tested, missingKinds };
}

// --- lines on faces: is every visible line drawn along its whole length? ----------------------------------------------------------

const luminance = (img: Image, x: number, y: number): number => {
  const o = (Math.min(img.height - 1, Math.max(0, Math.round(y))) * img.width + Math.min(img.width - 1, Math.max(0, Math.round(x)))) * 4;
  return 0.3 * img.data[o]! + 0.59 * img.data[o + 1]! + 0.11 * img.data[o + 2]!;
};

/**
 * A line is under (x, y) when a pixel next to it differs strongly from the median of the pixels in a window round it (faces shade smoothly,
 * lines do not). The window is 2 * radius + 1 pixels wide: wide enough that a line is a small part of it, whatever the pixel density.
 */
function hasLine(img: Image, x: number, y: number, radius: number): boolean {
  const around: number[] = [];
  for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) around.push(luminance(img, x + dx, y + dy));
  around.sort((a, b) => a - b);
  const median = around[Math.floor(around.length / 2)]!;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(luminance(img, x + dx, y + dy) - median) > 18) return true;
  return false;
}

/** Moeller-Trumbore: does the ray from o along the unit vector d meet a triangle of the body before distance tMax? */
function rayHitsBefore(pos: ArrayLike<number>, idx: Uint32Array, o: number[], d: number[], tMax: number): boolean {
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const e1 = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!];
    const e2 = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!];
    const p = [d[1]! * e2[2]! - d[2]! * e2[1]!, d[2]! * e2[0]! - d[0]! * e2[2]!, d[0]! * e2[1]! - d[1]! * e2[0]!];
    const det = e1[0]! * p[0]! + e1[1]! * p[1]! + e1[2]! * p[2]!;
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0]! - pos[a]!, o[1]! - pos[a + 1]!, o[2]! - pos[a + 2]!];
    const u = (s[0]! * p[0]! + s[1]! * p[1]! + s[2]! * p[2]!) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1]! * e1[2]! - s[2]! * e1[1]!, s[2]! * e1[0]! - s[0]! * e1[2]!, s[0]! * e1[1]! - s[1]! * e1[0]!];
    const v = (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!) / det;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!) / det;
    if (tt > 1e-6 && tt < tMax) return true;
  }
  return false;
}

/** The diagonal of the box around the points. */
function extentOf(pos: ArrayLike<number>): number {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    low[i % 3] = Math.min(low[i % 3]!, pos[i]!);
    high[i % 3] = Math.max(high[i % 3]!, pos[i]!);
  }
  return Math.hypot(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!);
}

export interface Continuity {
  /** Points along the visible lines that were looked at. */
  tested: number;
  /** Of those, the points with no line under them. */
  missing: number;
  where: string[];
}

/**
 * Walks along every expected line that no face of the body covers (a ray from the eye meets no triangle before it), a point every 6 pixels,
 * and asks whether the canvas shows a line there. A line that flickers against its own face, or breaks up at a grazing angle, leaves points
 * without a line under them.
 */
export async function visibleLineContinuity(target: LineTarget, body: BodyData, expected: ExpectedLines, viewer: SilhouetteViewer): Promise<Continuity> {
  const shot = await target.capture();
  const img = shot.image;
  const projected = await projectSegments(target, expected.segments, shot);
  let tested = 0, missing = 0;
  const where: string[] = [];
  const margin = 8 * shot.scale;
  // Lines that run close together at a grazing angle merge into one band, up to about 2.5 CSS pixels thick.
  // The median in the window must stay a face or the background, so the window is more than twice as wide as such a band: 3 CSS pixels each side.
  const window = Math.max(3, Math.ceil(3 * shot.scale));
  // An orthographic view has no eye: the rays start as far before the point as the eye of a perspective view of this body stands. The tolerance grows with
  // the distance, so a start far away would call a line visible that a face covers from a millimetre or two in front of it.
  const reach = viewer.kind === "perspective" ? 0 : 2.2 * extentOf(body.positions);
  projected.forEach((p, i) => {
    if (!p) return;
    const len = Math.hypot(p.b.x - p.a.x, p.b.y - p.a.y);
    const steps = Math.floor(len / (6 * shot.scale));
    const s = expected.segments[i]!;
    for (let k = 1; k < steps; k++) {
      const f = k / steps;
      const x = p.a.x + (p.b.x - p.a.x) * f, y = p.a.y + (p.b.y - p.a.y) * f;
      if (x < margin || y < margin || x > img.width - margin || y > img.height - margin) continue;
      const w = [s[0]! + (s[3]! - s[0]!) * f, s[1]! + (s[4]! - s[1]!) * f, s[2]! + (s[5]! - s[2]!) * f];
      const origin = viewer.kind === "perspective" ? [...viewer.eye] : [w[0]! - viewer.forward[0] * reach, w[1]! - viewer.forward[1] * reach, w[2]! - viewer.forward[2] * reach];
      const toPoint = [w[0]! - origin[0]!, w[1]! - origin[1]!, w[2]! - origin[2]!];
      const distance = Math.hypot(toPoint[0]!, toPoint[1]!, toPoint[2]!);
      const direction = toPoint.map((c) => c / distance);
      if (rayHitsBefore(body.positions, body.indices, origin, direction, distance - Math.max(0.05, distance * 2e-3))) continue;
      tested++;
      let found = false;
      for (let dy = -1; dy <= 1 && !found; dy++) for (let dx = -1; dx <= 1 && !found; dx++) found = hasLine(img, x + dx, y + dy, window);
      if (found) continue;
      missing++;
      if (where.length < 4) where.push(`${i < expected.edgeSegments ? "edge" : "outline"} segment ${i} at ${x.toFixed(0)},${y.toFixed(0)}`);
    }
  });
  return { tested, missing, where };
}

/**
 * Number of pixels that differ by more than `threshold` levels between two shots of one canvas and lie outside both masks (the lines
 * of both views). Faces and background change very little between two views a hair apart; a face that flickers against its neighbour or
 * against an edge line changes a lot.
 */
export function changedOutside(a: Image, b: Image, maskA: Uint8Array, maskB: Uint8Array, threshold: number): number {
  let count = 0;
  for (let o = 0, i = 0; o < a.data.length; o += 4, i++) {
    if (maskA[i] || maskB[i]) continue;
    const d = Math.max(Math.abs(a.data[o]! - b.data[o]!), Math.abs(a.data[o + 1]! - b.data[o + 1]!), Math.abs(a.data[o + 2]! - b.data[o + 2]!));
    if (d > threshold) count++;
  }
  return count;
}

/** Number of pixels that differ by more than `threshold` levels between two shots. */
export function changedPixels(a: Image, b: Image, threshold: number): number {
  let count = 0;
  for (let o = 0; o < a.data.length; o += 4) {
    const d = Math.max(Math.abs(a.data[o]! - b.data[o]!), Math.abs(a.data[o + 1]! - b.data[o + 1]!), Math.abs(a.data[o + 2]! - b.data[o + 2]!));
    if (d > threshold) count++;
  }
  return count;
}

export { silhouetteCandidates, viewerOf };
