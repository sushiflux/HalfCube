// Shared building blocks of the specs that capture the figures of the user manual (docs/handbuch/<lang>/bilder): opening the main window in
// the look of the manual, capturing a part of the page through the DevTools protocol at 1280 x 800 CSS pixels and device scale 2 (the 3D
// surface comes out complete and sharp this way, proved by a probe image of the 3D view), orange frames and numbered badges, composed
// sheets (row, column, grid with captions), mouse states (a drag held in the middle) and the wait for the finished rest image.
//
// The specs run only when HALFCUBE_MANUAL_SHOTS is set (the value 1 writes into the manual folders, any other value is the target folder).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Locator, Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { resizeWindow } from "./electron-app.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { settleMotion } from "./layout.ts";
import { repoRoot } from "./paths.ts";

export const languages = ["de", "en"] as const;
export type Lang = (typeof languages)[number];

/** The value of HALFCUBE_MANUAL_SHOTS; undefined or empty means the specs are skipped. */
export const manualOut = process.env.HALFCUBE_MANUAL_SHOTS;
export const manualDisabled = manualOut === undefined || manualOut === "";

export const targetDir = (lang: Lang): string => (manualOut === "1" ? join(repoRoot, "docs", "handbuch", lang, "bilder") : join(manualOut ?? "", lang));

/** Writes `name`.png into the figure folder of `lang` (created on first use) and returns the saver. */
export function saver(lang: Lang): (name: string, body: Buffer) => void {
  const dir = targetDir(lang);
  mkdirSync(dir, { recursive: true });
  return (name, body) => writeFileSync(join(dir, `${name}.png`), body);
}

/** The colour of the frames and badges; not a theme colour, so it stays visible on every surface. */
export const MARK = "#F97316";
export const VIEWPORT = { width: 1280, height: 800 } as const;
export const SESSION_KEY = "halfcube.session.document.2";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Point = { x: number; y: number };
/** What a mark is put on: an element, or a page point. */
export type Target = Locator | Point;

// ---- the window ---------------------------------------------------------------------------------------------------------------

const settingsInstalled = new WeakSet<Page>();

/**
 * What the program does before each page: stores the settings the address names in `e2e-set=key:value;key:value` (a setting key of
 * app/src/prefs/settings.ts, for example `updateCheck:manual` or `sketchFill:fill`) in the local storage as the settings dialog would.
 * The page is shared by the tests of a worker and an init script cannot be removed again, so it only acts on an address that asks for it.
 */
export async function installSettings(page: Page): Promise<void> {
  if (settingsInstalled.has(page)) return;
  settingsInstalled.add(page);
  await page.addInitScript(() => {
    const wanted = /[?&]e2e-set=([^&]*)/.exec(location.search)?.[1];
    if (!wanted) return;
    for (const pair of decodeURIComponent(wanted).split(";")) {
      const at = pair.indexOf(":");
      if (at > 0) localStorage.setItem(`halfcube.settings.${pair.slice(0, at)}`, pair.slice(at + 1));
    }
  });
}

export interface OpenOptions {
  /** The update-check setting: "manual" (default, automatic checks off) or "start". */
  check?: "manual" | "start";
  /** More settings, stored before the page starts (key and stored text of app/src/prefs/settings.ts). */
  set?: Record<string, string>;
  /** A document the window starts with (the session document), as the program stores it. */
  doc?: string;
  /** Wait for the rest image of the 3D view before returning (default: no). */
  rest?: boolean;
  /** The colour mode of the look (default: light; the review pictures of the designer also come in dark). */
  mode?: "light" | "dark";
}

/**
 * Opens the main window in `lang`, in the look of the manual (theme "Präzision", light, the installed Windows program's look with the version
 * "(α)"), with the 1280 x 800 viewport at scale 2 and the pointer out of the picture.
 */
export async function openMain(app: AppUnderTest, cdp: CDPSession, lang: Lang, search: string, options: OpenOptions = {}): Promise<void> {
  const { page } = app;
  await installSettings(page);
  const settings = { updateCheck: options.check ?? "manual", ...options.set };
  const set = Object.entries(settings)
    .map(([k, v]) => `${k}:${v}`)
    .join(";");
  const url = `?screen=main&lang=${lang}&theme=praezision&mode=${options.mode ?? "light"}&updates-look=windows&e2e-set=${encodeURIComponent(set)}${search === "" ? "" : `&${search}`}`;
  if (options.doc === undefined) {
    await app.open(url);
  } else {
    // The same start as app.open, with the document placed in the session storage before the page loads.
    await app.leave();
    await page.evaluate(
      ([key, text]) => {
        localStorage.clear();
        sessionStorage.clear();
        sessionStorage.setItem(key!, text!);
      },
      [SESSION_KEY, options.doc],
    );
    await resizeWindow(app.electron, 1440, 900);
    await page.goto(app.url(`/index.html${url}`));
  }
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("status-early")).toBeVisible({ timeout: 30_000 });
  await page.mouse.move(2, 2);
  if (options.rest) {
    await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
    await restImageDone(page);
  }
}

/** The document of the window, serialised the way the program stores it (to start another page with it, see OpenOptions.doc). */
export async function documentText(page: Page): Promise<string> {
  const snapshot = await page.evaluate(() => (window as unknown as { __halfcube: { model: { document: { getSnapshot(): unknown } } } }).__halfcube.model.document.getSnapshot());
  return serializeDocument(snapshot as HalfCubeDocument);
}

/** Waits until fonts are loaded and two frames were drawn, so dialogs and marks are in their final state. */
export async function settle(page: Page): Promise<void> {
  await settleMotion(page);
}

// ---- the 3D view (test hooks of the dev channel) ------------------------------------------------------------------------------

export type Vec3 = [number, number, number];
export interface CameraPose {
  target: Vec3;
  eye: Vec3;
  [key: string]: unknown;
}
export interface ViewportHooks {
  whenIdle(): Promise<void>;
  requestRender(): void;
  restInfo(): { pipeline: boolean; frames: number; samplesDone: number; moving: boolean; lastFrame: string; waiting: boolean };
  setGraphics(options: Record<string, unknown>): void;
  setDisplayStyle(style: string): void;
  setCameraPose(pose: CameraPose, animate?: boolean): void;
  getCameraPose(): CameraPose;
  showStandardView(name: "right" | "left" | "back" | "front" | "top" | "bottom", animate?: boolean): void;
  goHome(animate?: boolean): void;
  worldToClient(p: Vec3): { x: number; y: number } | null;
  backend: { backend: string };
}
export interface AppHooks {
  model: unknown;
  editor: SketchEditorHooks | null;
  layer: { toScreen(u: number, v: number): Point } | null;
  viewport: ViewportHooks | null;
}
export interface SketchEditorHooks {
  getView(): SketchViewHooks;
  addLine(a: unknown, b: unknown, opts?: unknown): Promise<{ ok: boolean }>;
  addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>;
  addCircle(center: unknown, diameter: unknown): Promise<{ ok: boolean }>;
  addConstraint(kind: string, refs: string[]): Promise<{ ok: boolean }>;
  addDimension(kind: string, refs: string[], value: unknown, label: unknown): Promise<{ ok: boolean }>;
}
export interface SketchViewHooks {
  points: { id: string; x: number; y: number }[];
  lines: { id: string; p1: string; p2: string }[];
  circles: { id: string; center: string; radius: number }[];
  constraints: { id: string; kind: string; refs: string[] }[];
  dimensions: { id: string; kind: string; refs: string[]; driving: boolean }[];
  dof: number;
}

/**
 * Waits until the 3D view finished its rest image (the glazing of the anti-aliasing and the ambient occlusion after the camera stopped).
 * After a device-metrics override the view draws the new size by itself; whenIdle waits for the frames, and the rest image has its
 * samples when the view no longer wants more.
 */
export async function restImageDone(page: Page): Promise<void> {
  const idle = () => page.evaluate(() => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.whenIdle());
  await idle();
  await expect
    .poll(
      async () => {
        const info = await page.evaluate(() => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.restInfo());
        return !info.moving && !info.waiting && (!info.pipeline || info.samplesDone >= 16);
      },
      { message: "the rest image of the 3D view never finished", intervals: [150, 250, 500], timeout: 30_000 },
    )
    .toBe(true);
  await idle();
  await settle(page);
}

/** Sets the camera without an animation, then waits for the rest image. */
export async function setCamera(page: Page, pose: CameraPose): Promise<void> {
  await page.evaluate((p) => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.setCameraPose(p, false), pose);
  await restImageDone(page);
}

/** The standard view by name without an animation, then the rest image. */
export async function standardView(page: Page, name: "right" | "left" | "back" | "front" | "top" | "bottom"): Promise<void> {
  await page.evaluate((n) => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.showStandardView(n, false), name);
  await restImageDone(page);
}

export async function goHome(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.goHome(false));
  await restImageDone(page);
}

export const cameraPoseOf = (page: Page): Promise<CameraPose> => page.evaluate(() => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.getCameraPose());

/** The page point of a world point in the 3D view as it is now. */
export async function worldPoint(page: Page, p: Vec3): Promise<Point> {
  const at = await page.evaluate((point) => (window as unknown as { __halfcube: { viewport: ViewportHooks } }).__halfcube.viewport.worldToClient(point), p);
  if (!at) throw new Error(`the world point ${p.join(",")} is not in the view`);
  return { x: at.x, y: at.y };
}

/** The page point of a sketch point (u, v) of the open sketch, from the sketch layer. */
export async function sketchAt(page: Page, u: number, v: number): Promise<Point> {
  return page.evaluate(
    ([a, b]) => {
      const layer = (window as unknown as { __halfcube?: AppHooks }).__halfcube?.layer;
      const host = document.querySelector("[data-testid='viewport']");
      if (!layer || !host) throw new Error("no sketch layer");
      const s = layer.toScreen(a, b);
      const r = host.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    },
    [u, v] as const,
  );
}

// ---- capturing ----------------------------------------------------------------------------------------------------------------

/** The picture of a rectangle of the page in device pixels (scale 2), through the DevTools protocol. */
export async function capture(cdp: CDPSession, rect: Rect): Promise<Buffer> {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip: { ...rect, scale: 1 } });
  return Buffer.from(data, "base64");
}

const boxOf = async (target: Locator): Promise<Rect> => {
  const box = await target.boundingBox();
  if (!box) throw new Error("The element to capture has no box.");
  return box;
};

/** The smallest rectangle holding all given ones. */
export function union(rects: Rect[]): Rect {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.width));
  const bottom = Math.max(...rects.map((r) => r.y + r.height));
  return { x, y, width: right - x, height: bottom - y };
}

/** `rect` grown by `pad` on every side and cut to the page. */
export function padded(rect: Rect, pad: number | { x: number; y: number }): Rect {
  const px = typeof pad === "number" ? pad : pad.x;
  const py = typeof pad === "number" ? pad : pad.y;
  const x = Math.max(0, rect.x - px);
  const y = Math.max(0, rect.y - py);
  return { x, y, width: Math.min(VIEWPORT.width - x, rect.x - x + rect.width + px), height: Math.min(VIEWPORT.height - y, rect.y - y + rect.height + py) };
}

/** A picture of `target` plus `pad` CSS pixels on every side (the surroundings that show where the thing sits). */
export async function around(cdp: CDPSession, target: Locator, pad: number): Promise<Buffer> {
  return capture(cdp, padded(await boxOf(target), pad));
}

/** A picture of the union of several elements (or rectangles) plus `pad`. */
export async function aroundAll(cdp: CDPSession, targets: (Locator | Rect)[], pad: number): Promise<Buffer> {
  const rects = await Promise.all(targets.map((t) => ("boundingBox" in t ? boxOf(t) : Promise.resolve(t))));
  return capture(cdp, padded(union(rects), pad));
}

/** A picture of a rectangle of the page of the given size centred on a page point (cut to the page). */
export async function centred(cdp: CDPSession, at: Point, width: number, height: number): Promise<Buffer> {
  const x = Math.min(Math.max(0, at.x - width / 2), VIEWPORT.width - width);
  const y = Math.min(Math.max(0, at.y - height / 2), VIEWPORT.height - height);
  return capture(cdp, { x, y, width, height });
}

// ---- marks --------------------------------------------------------------------------------------------------------------------

let markCounter = 0;
const MARK_ATTRIBUTE = "data-manual-mark";

async function rectOf(target: Target): Promise<Rect> {
  return "boundingBox" in target ? boxOf(target) : { x: target.x, y: target.y, width: 0, height: 0 };
}

/** Draws a rounded orange frame around `target` (above everything, no pointer events); clearMarks or the next navigation removes it. */
export async function frame(page: Page, target: Locator | Rect, margin = 4): Promise<void> {
  const box = "boundingBox" in target ? await boxOf(target) : target;
  await page.evaluate(
    ({ b, color, attribute, id, m }) => {
      const el = document.createElement("div");
      el.id = id;
      el.setAttribute(attribute, "frame");
      el.style.cssText = `position:fixed;left:${b.x - m}px;top:${b.y - m}px;width:${b.width + 2 * m}px;height:${b.height + 2 * m}px;border:3px solid ${color};border-radius:10px;pointer-events:none;z-index:2147483647;box-sizing:border-box`;
      document.body.appendChild(el);
    },
    { b: box, color: MARK, attribute: MARK_ATTRIBUTE, id: `manual-shot-frame-${markCounter++}`, m: margin },
  );
}

/** A round frame around a page point (a snap point, a corner of an edge): `radius` CSS pixels. */
export async function frameAt(page: Page, at: Point, radius = 12): Promise<void> {
  await page.evaluate(
    ({ p, r, color, attribute, id }) => {
      const el = document.createElement("div");
      el.id = id;
      el.setAttribute(attribute, "frame");
      el.style.cssText = `position:fixed;left:${p.x - r}px;top:${p.y - r}px;width:${2 * r}px;height:${2 * r}px;border:3px solid ${color};border-radius:50%;pointer-events:none;z-index:2147483647;box-sizing:border-box`;
      document.body.appendChild(el);
    },
    { p: at, r: radius, color: MARK, attribute: MARK_ATTRIBUTE, id: `manual-shot-frame-${markCounter++}` },
  );
}

export type Place = "tl" | "t" | "tr" | "l" | "r" | "bl" | "b" | "br" | "c";

/**
 * A numbered badge (orange disc, dark number, white ring) next to `target` or at a page point. `place` says on which side of the target
 * it sits (default: top left, touching the corner); the number is the key of the figure's caption text.
 */
export async function badge(page: Page, target: Target, n: number, place: Place = "tl"): Promise<void> {
  const box = await rectOf(target);
  const size = 24;
  const gap = 4;
  const cx = place.includes("l") ? box.x - size / 2 - gap : place.includes("r") ? box.x + box.width + size / 2 + gap : box.x + box.width / 2;
  const cy = place.includes("t") ? box.y - size / 2 - gap : place.includes("b") ? box.y + box.height + size / 2 + gap : box.y + box.height / 2;
  await page.evaluate(
    ({ x, y, s, label, color, attribute, id }) => {
      const el = document.createElement("div");
      el.id = id;
      el.setAttribute(attribute, "badge");
      el.textContent = String(label);
      el.style.cssText = `position:fixed;left:${x - s / 2}px;top:${y - s / 2}px;width:${s}px;height:${s}px;border-radius:50%;background:${color};color:#111;font:700 14px/${s - 4}px Geist,system-ui,sans-serif;text-align:center;border:2px solid #fff;box-sizing:border-box;box-shadow:0 0 0 1px rgba(0,0,0,.35);pointer-events:none;z-index:2147483647`;
      document.body.appendChild(el);
    },
    { x: cx, y: cy, s: size, label: n, color: MARK, attribute: MARK_ATTRIBUTE, id: `manual-shot-badge-${markCounter++}` },
  );
}

/** Removes every frame and badge. */
export async function clearMarks(page: Page): Promise<void> {
  await page.evaluate((attribute) => {
    for (const el of document.querySelectorAll(`[${attribute}]`)) el.remove();
  }, MARK_ATTRIBUTE);
}

// ---- composed figures -----------------------------------------------------------------------------------------------------------

export interface Piece {
  image: Buffer;
  /** A small caption below the piece. */
  caption?: string;
}

/**
 * Puts pictures on a white sheet laid over the page, in a grid with `columns` columns and a small caption under each piece, and shoots the
 * sheet. Built with DOM calls (the page's content security policy allows no inline style attribute in markup); clearSheet or the next
 * navigation removes it. The sheet must fit the 1280 x 800 viewport.
 */
export async function composeGrid(page: Page, cdp: CDPSession, pieces: Piece[], options: { columns: number; gap: number; fit?: boolean }): Promise<Buffer> {
  await page.evaluate(
    async ({ items, columns, gap, fit, maxWidth, maxHeight }) => {
      const sheet = document.createElement("div");
      sheet.id = "manual-shot-sheet";
      Object.assign(sheet.style, {
        position: "fixed",
        left: "0",
        top: "0",
        zIndex: "2147483647",
        display: "inline-grid",
        gridTemplateColumns: `repeat(${columns}, auto)`,
        gap: `${gap}px`,
        padding: `${gap}px`,
        background: "#fff",
        alignItems: "start",
        justifyItems: "start",
        color: "#1b2733",
        font: "500 13px/16px Geist, system-ui, sans-serif",
      });
      const imgs: HTMLImageElement[] = [];
      for (const item of items) {
        const cell = document.createElement("figure");
        Object.assign(cell.style, { margin: "0", display: "flex", flexDirection: "column", gap: "6px", alignItems: "center" });
        const img = document.createElement("img");
        img.src = item.src;
        img.style.display = "block";
        imgs.push(img);
        cell.appendChild(img);
        if (item.caption) {
          const text = document.createElement("figcaption");
          text.textContent = item.caption;
          cell.appendChild(text);
        }
        sheet.appendChild(cell);
      }
      document.body.appendChild(sheet);
      await Promise.all(imgs.map((i) => i.decode()));
      // The images are device-scale 2 bitmaps; shown at half their pixel size they match the page again.
      for (const i of imgs) i.style.width = `${i.naturalWidth / 2}px`;
      // fit: every piece is scaled by the same factor until the sheet fits the page (the pieces stay sharp: they are device-scale 2 bitmaps).
      for (let round = 0; fit && round < 4; round++) {
        const box = sheet.getBoundingClientRect();
        if (box.width <= maxWidth && box.height <= maxHeight) break;
        const factor = Math.min(maxWidth / box.width, maxHeight / box.height) * 0.97;
        for (const i of imgs) i.style.width = `${i.getBoundingClientRect().width * factor}px`;
      }
    },
    { items: pieces.map((p) => ({ src: `data:image/png;base64,${p.image.toString("base64")}`, caption: p.caption })), columns: options.columns, gap: options.gap, fit: options.fit ?? false, maxWidth: VIEWPORT.width, maxHeight: VIEWPORT.height },
  );
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const box = await page.locator("#manual-shot-sheet").boundingBox();
  if (!box) throw new Error("The composed sheet has no box.");
  if (box.width > VIEWPORT.width || box.height > VIEWPORT.height) throw new Error(`The composed sheet (${box.width} x ${box.height}) does not fit the ${VIEWPORT.width} x ${VIEWPORT.height} viewport.`);
  const shot = await capture(cdp, box);
  await page.evaluate(() => document.getElementById("manual-shot-sheet")?.remove());
  return shot;
}

/** Pictures next to each other (row) or below each other (column) on a white sheet. */
export async function compose(page: Page, cdp: CDPSession, images: Buffer[], direction: "row" | "column", gap: number): Promise<Buffer> {
  return composeGrid(page, cdp, images.map((image) => ({ image })), { columns: direction === "row" ? images.length : 1, gap });
}

// ---- mouse states (a drag held in the middle, the pointer at a sketch point) ----------------------------------------------------

/** Moves the pointer to a page point in a few steps (the view needs the moves to see the pointer). */
export async function pointerTo(page: Page, at: Point, steps = 6): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps });
}

/** Presses the left button at `from` and moves to `via` in steps; the button stays down (release with endDrag). */
export async function holdDrag(page: Page, from: Point, via: Point[], steps = 8): Promise<void> {
  await page.mouse.move(from.x, from.y, { steps: 4 });
  await page.mouse.down();
  for (const p of via) await page.mouse.move(p.x, p.y, { steps });
}

/** Releases a held drag without keeping its effect: Escape first (the gesture is cancelled), then the button, then the pointer leaves. */
export async function endDrag(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** A click with the real mouse, then the pointer leaves the view. */
export async function clickPoint(page: Page, at: Point): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** Types text into whatever has the focus without confirming it (the field stays open). */
export async function typeOnly(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text, { delay: 30 });
}

/** The pointer leaves the picture: needed before a capture that must not show a hover. */
export async function pointerAway(page: Page): Promise<void> {
  await page.mouse.move(2, 2);
  await settle(page);
}

// ---- running the figures of a spec --------------------------------------------------------------------------------------------

/**
 * Runs the figures of one language one after the other. A figure that fails does not stop the others (the rest of the set is still
 * produced); `finish` throws once at the end and names every figure that failed, so the test is red and nothing is hidden.
 */
export function figureRunner(): { run(name: string, work: () => Promise<void>): Promise<void>; finish(): void } {
  const failures: string[] = [];
  return {
    async run(name, work) {
      try {
        await work();
      } catch (e) {
        failures.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    },
    finish() {
      if (failures.length > 0) throw new Error(`${failures.length} figure(s) failed:\n${failures.join("\n---\n")}`);
    },
  };
}

// ---- the open sketch -----------------------------------------------------------------------------------------------------------

/**
 * A picture of a rectangle of `width` x `height` centred on a page point, moved to the left when it would reach into the floating sketch
 * palette (the figures of the drawing show the drawing, not the palette) and cut to the page.
 */
export async function sketchCrop(page: Page, cdp: CDPSession, centre: Point, width: number, height: number): Promise<Buffer> {
  const palette = await page.getByTestId("sketch-palette").boundingBox();
  let x = centre.x - width / 2;
  if (palette && x + width > palette.x - 8) x = palette.x - 8 - width;
  x = Math.max(0, x);
  const y = Math.min(Math.max(0, centre.y - height / 2), VIEWPORT.height - height);
  return capture(cdp, { x, y, width, height });
}

/** Zooms the open sketch with the mouse wheel around a page point (the default wheel setting: wheel up zooms in); waits until the view stood still. */
export async function zoomSketchAt(page: Page, at: Point, notches: number): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 3 });
  for (let i = 0; i < notches; i++) await page.mouse.wheel(0, -100);
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = JSON.stringify([await sketchAt(page, 0, 0), await sketchAt(page, 10, 10)]);
        still = now === last ? still + 1 : 0;
        last = now;
        return still;
      },
      { message: "the sketch view kept zooming", intervals: [120], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
}
