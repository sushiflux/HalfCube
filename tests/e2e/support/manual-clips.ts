// Shared building blocks of the spec that records the short clips of the user manual and of the hover help in the program
// (tests/e2e/specs/manual-clips.spec.ts): opening the main window in the look of the manual, a drawn pointer for the places where the
// screencast would show none, a calm mouse and keyboard, and the recording itself with the page's own screencast.
//
// A clip is one tool doing its thing in the real program, never drawn by hand. The spec records the whole window as a raw WebM into a work
// folder together with a small description (crop rectangle in CSS pixels, seconds to keep); the build step scripts/docs-html/clips.mjs
// crops, scales and encodes it to docs/handbuch/<lang>/clips/<tool id>.webm.
//
// The spec runs only when HALFCUBE_MANUAL_CLIPS is set: the value 1 writes into _build/clips-raw, any other value is the target folder.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { repoRoot } from "./paths.ts";
import { dialogSettings } from "./settings.ts";

export const languages = ["de", "en"] as const;
export type Lang = (typeof languages)[number];

export const clipsOut = process.env.HALFCUBE_MANUAL_CLIPS;
export const clipsDisabled = clipsOut === undefined || clipsOut === "";

/** The window size of every clip, in CSS pixels, at device scale 1: the clips are the same on every monitor. */
export const WINDOW = { width: 1280, height: 800 } as const;
/** The picture of a clip: 16:9, in the format of the build step (scripts/docs-html/clips.mjs). */
export const CLIP_ASPECT = 16 / 9;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}
export type Point = { x: number; y: number };

/** What the spec tells the build step about one recording (written next to the raw video as <id>.json). */
export interface ClipMeta {
  id: string;
  lang: Lang;
  /** The part of the window the clip shows, CSS pixels of the 1280 x 800 window. Always 16:9. */
  crop: Rect;
  /** Seconds of the raw video to skip at the start (the screencast needs a moment) and the most to keep. */
  from: number;
  seconds: number;
  /** Frames per second of the clip (25, or 15 for a calm scene). */
  fps: 25 | 15;
}

export const rawDir = (lang: Lang): string => join(clipsOut === "1" ? join(repoRoot, "_build", "clips-raw") : (clipsOut ?? ""), lang);

/** A 16:9 rectangle of the given width at the given page position, even in size (the encoder wants even numbers). */
export function crop16x9(x: number, y: number, width: number): Rect {
  const w = Math.round(width / 2) * 2;
  return { x: Math.round(x), y: Math.round(y), width: w, height: Math.round((w / CLIP_ASPECT) / 2) * 2 };
}

// ---- the window ---------------------------------------------------------------------------------------------------------------

/**
 * Opens the main window in `lang` in the look of the manual (theme "Präzision", light, no update hint) at 1280 x 800 CSS pixels and device
 * scale 1, with the pointer out of the picture. The 3D view is ready.
 */
export async function openClipWindow(app: AppUnderTest, cdp: CDPSession, lang: Lang): Promise<void> {
  const { page } = app;
  const settings = dialogSettings({ updateCheck: "manual" });
  await app.open(`?screen=main&lang=${lang}&theme=praezision&mode=light&updates-look=windows`, settings);
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...WINDOW, deviceScaleFactor: 1, mobile: false });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { __halfcube?: { viewport?: unknown } }).__halfcube?.viewport)), { timeout: 30_000 }).toBe(true);
  await page.mouse.move(2, 2);
  await installPointer(page);
}

// ---- the pointer ----------------------------------------------------------------------------------------------------------------

const POINTER_ID = "hc-clip-pointer";

/**
 * The screencast shows the page, not the operating system's pointer. This puts a drawn arrow in the page that follows the real mouse events
 * and rings a click in the colour of the brand. The arrow is hidden while the program draws its own pointer over the sketch (the square
 * with the cross: the view carries data-sketch-cursor then), so the clip never shows two pointers. Only the pointer is drawn; what the
 * pointer does is the program's own work.
 */
export async function installPointer(page: Page): Promise<void> {
  await page.evaluate((id) => {
    document.getElementById(id)?.remove();
    const root = document.createElement("div");
    root.id = id;
    Object.assign(root.style, { position: "fixed", left: "0", top: "0", width: "0", height: "0", zIndex: "2147483647", pointerEvents: "none" });
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "24");
    svg.setAttribute("height", "24");
    svg.setAttribute("viewBox", "0 0 24 24");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", "M3.5 2.5 L3.5 18.5 L7.6 14.8 L10.4 21 L13.2 19.8 L10.5 13.8 L16 13.4 Z");
    path.setAttribute("fill", "#111111");
    path.setAttribute("stroke", "#ffffff");
    path.setAttribute("stroke-width", "1.5");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
    Object.assign(svg.style, { position: "absolute", left: "-3px", top: "-2px", display: "none", filter: "drop-shadow(0 1px 1.5px rgba(0,0,0,.35))" });
    root.appendChild(svg);
    document.body.appendChild(root);
    const place = (x: number, y: number): void => {
      root.style.transform = `translate(${x}px, ${y}px)`;
      svg.style.display = document.querySelector("[data-sketch-cursor]") === null ? "block" : "none";
    };
    window.addEventListener("mousemove", (e) => place(e.clientX, e.clientY), true);
    window.addEventListener(
      "mousedown",
      (e) => {
        place(e.clientX, e.clientY);
        const ring = document.createElement("div");
        Object.assign(ring.style, {
          position: "absolute",
          left: "-15px",
          top: "-15px",
          width: "30px",
          height: "30px",
          boxSizing: "border-box",
          borderRadius: "50%",
          border: "3px solid #1F75AE",
          boxShadow: "0 0 0 1.5px #ffffff",
        });
        root.appendChild(ring);
        const animation = ring.animate([{ transform: "scale(0.3)", opacity: 1 }, { transform: "scale(1.15)", opacity: 0 }], { duration: 520, easing: "ease-out" });
        animation.onfinish = () => ring.remove();
      },
      true,
    );
  }, POINTER_ID);
}

// ---- a calm hand ----------------------------------------------------------------------------------------------------------------

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Where the pointer is, as far as this module moved it. */
let here: Point = { x: 2, y: 2 };

/** The pointer is put (not moved) on a page point, before a clip starts. */
export async function parkPointer(page: Page, p: Point): Promise<void> {
  await page.mouse.move(p.x, p.y);
  here = p;
}

/**
 * The pointer travels to a point in `ms` milliseconds with a soft start and stop. The moves follow the clock, so a slow round trip makes
 * fewer, larger steps instead of a longer movement.
 */
export async function glide(page: Page, to: Point, ms = 650): Promise<void> {
  const from = here;
  const start = Date.now();
  for (;;) {
    const t = Math.min(1, (Date.now() - start) / ms);
    const ease = t * t * (3 - 2 * t);
    await page.mouse.move(from.x + (to.x - from.x) * ease, from.y + (to.y - from.y) * ease);
    if (t >= 1) break;
    await wait(8);
  }
  here = to;
}

/** A click with the real mouse: the pointer glides there, rests a moment, presses and releases. */
export async function tap(page: Page, to: Point, ms = 600): Promise<void> {
  await glide(page, to, ms);
  await wait(140);
  await page.mouse.down();
  await wait(70);
  await page.mouse.up();
}

/** Text typed key by key, slowly enough to follow. */
export async function typeSlowly(page: Page, text: string, delay = 170): Promise<void> {
  await page.keyboard.type(text, { delay });
}

/** A pause the viewer needs (to read a value, to see the result): part of the clip, not a wait for the program. */
export const hold = (ms: number): Promise<void> => wait(ms);

// ---- recording ------------------------------------------------------------------------------------------------------------------

/** The longest a clip may run, in seconds (the manual's clips are 3 to 6 s; a little room for a slow program). */
const MAX_SECONDS = 7;
/** Seconds the screencast needs before its first picture is steady; the build step skips them. */
const LEAD_IN_S = 0.2;

/**
 * Records `perform` as one clip: the whole window is recorded as a raw WebM, the description of the crop goes next to it. The pointer
 * rests on `from` first. Nothing here changes the program; the recording only watches.
 */
export async function recordClip(
  page: Page,
  lang: Lang,
  clip: { id: string; crop: Rect; maxSeconds?: number; fps?: 25 | 15; pointerFrom: Point },
  perform: () => Promise<void>,
): Promise<ClipMeta> {
  const dir = rawDir(lang);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${clip.id}.webm`);
  rmSync(file, { force: true });
  await parkPointer(page, clip.pointerFrom);
  await page.screencast.start({ path: file, size: { width: WINDOW.width, height: WINDOW.height } });
  const t0 = Date.now();
  try {
    await hold(450);
    await perform();
    await hold(900);
  } finally {
    await page.screencast.stop();
  }
  const kept = (Date.now() - t0) / 1000 - LEAD_IN_S;
  const longest = clip.maxSeconds ?? MAX_SECONDS;
  // A clip is a few seconds long: a scene that takes longer is cut down in the spec, not cut off in the build step.
  if (kept > longest) throw new Error(`The clip "${clip.id}" (${lang}) runs ${kept.toFixed(1)} s; the longest allowed is ${longest} s. Shorten the scene.`);
  const meta: ClipMeta = { id: clip.id, lang, crop: clip.crop, from: LEAD_IN_S, seconds: Math.round(Math.max(2, kept) * 100) / 100, fps: clip.fps ?? 25 };
  writeFileSync(join(dir, `${clip.id}.json`), `${JSON.stringify(meta, null, 2)}\n`);
  return meta;
}
