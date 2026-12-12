// The simulator part of the check of the colour theme "Farbsicher": the program as a person with a colour vision deficiency sees it. NOT part of the
// standing suite: it runs only when HALFCUBE_CVD_SHOTS is set ("1" writes into _build/cvd, any other value is the target folder):
//   HALFCUBE_CVD_SHOTS=1 npm run test:e2e -- cvd-shots
// Chromium's own emulation (DevTools Emulation.setEmulatedVisionDeficiency: protanopia, deuteranopia, tritanopia, achromatopsia; the three first are the
// matrices of Machado, Oliveira and Fernandes 2009 at severity 1.0) is switched on for the whole window, and the same scenes are photographed with and
// without it, in the themes "Farbsicher" and (as the reference) "Präzision", light and dark:
//   - the sketch with an under-constrained, a fully constrained and an over-constrained rectangle, a circle, a selected and a hovered line, with the
//     inner band and with the full fill;
//   - three bodies with a selected face, a selected body and a hovered face, the origin axes and the axis navigator;
//   - the curvature map and the draft display (analysis colours are the same in every theme: Farbsicher only).
// Per scene it also writes a contact sheet (the five looks side by side). One more test cross-checks the maths of tests/e2e/support/cvd.ts against real
// pixels of the emulation, so the table of intern/recherche/farbsicher-simulation.md and the pictures speak about the same simulation.
import { mkdirSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { CDPSession, Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { getTheme, type Mode } from "../../../app/src/theme/themes.ts";
import { achromat, CHROMIUM_VALUES, deficiencies, deltaE, emulationName, simulate, simulateRgb, toHex, type Rgb as CvdRgb } from "../support/cvd.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { boxOn, cylinderOn, addAnalysis, documentWith, look, openScene, roundScene, withoutOrigin } from "../support/inspect.ts";
import { restImageDone, SESSION_KEY, VIEWPORT } from "../support/manual-shots.ts";
import { repoRoot } from "../support/paths.ts";
import { decodePng, encodePng, pixelAt, type Image } from "../support/png.ts";
import { dialogSettings } from "../support/settings.ts";
import { at, click, settled } from "../support/sketch-drive.ts";
import type { V3 } from "../support/section.ts";

const requested = process.env.HALFCUBE_CVD_SHOTS ?? "";
const outDir = requested === "" ? "" : requested === "1" ? join(repoRoot, "_build", "cvd") : isAbsolute(requested) ? requested : join(repoRoot, requested);

/** The looks: no deficiency, then the emulations of Chromium. */
const LOOKS = ["none", "protanopia", "deuteranopia", "tritanopia", "achromatopsia"] as const;
type Look = (typeof LOOKS)[number];

const THEMES = ["farbsicher", "praezision"] as const;
const MODES: readonly Mode[] = ["light", "dark"];
const FRONT: V3 = [0.45, -0.75, 0.8];

// ---- one scene, photographed in every look -----------------------------------------------------------------------------------------------------

const twoFrames = (page: Page): Promise<void> => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function setLook(page: Page, cdp: CDPSession, vision: Look): Promise<void> {
  await cdp.send("Emulation.setEmulatedVisionDeficiency", { type: vision });
  await twoFrames(page);
}

/** Crops the picture to a rectangle of CSS pixels and shrinks it by the whole number `by` (mean of the pixels), for the contact sheet. */
function cropShrunk(img: Image, rect: { x: number; y: number; width: number; height: number }, scale: number, by: number): Image {
  const x0 = Math.round(rect.x * scale), y0 = Math.round(rect.y * scale);
  const width = Math.floor((rect.width * scale) / by), height = Math.floor((rect.height * scale) / by);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0];
      for (let j = 0; j < by; j++) for (let i = 0; i < by; i++) pixelAt(img, x0 + x * by + i, y0 + y * by + j).forEach((v, k) => (sum[k]! += v));
      data.set([sum[0]! / (by * by), sum[1]! / (by * by), sum[2]! / (by * by), 255].map(Math.round), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** The five looks of a scene as PNG files, and one sheet: two columns, the 3D view only, one CSS pixel per picture pixel. */
async function photograph(page: Page, cdp: CDPSession, scene: string): Promise<void> {
  mkdirSync(outDir, { recursive: true });
  const host = (await page.getByTestId("viewport-host").boundingBox())!;
  const shots: Image[] = [];
  try {
    for (const vision of LOOKS) {
      await setLook(page, cdp, vision);
      const png = await page.screenshot({ animations: "disabled" });
      writeFileSync(join(outDir, `${scene}-${vision}.png`), png);
      const full = decodePng(png);
      shots.push(cropShrunk(full, host, full.width / VIEWPORT.width, Math.round(full.width / VIEWPORT.width)));
    }
  } finally {
    await setLook(page, cdp, "none");
  }
  const gap = 6, cols = 2, rows = Math.ceil(shots.length / cols);
  const w = shots[0]!.width, h = shots[0]!.height;
  const sheet: Image = { width: cols * w + (cols + 1) * gap, height: rows * h + (rows + 1) * gap, data: new Uint8Array((cols * w + (cols + 1) * gap) * (rows * h + (rows + 1) * gap) * 4).fill(255) };
  shots.forEach((s, i) => {
    const ox = gap + (i % cols) * (w + gap), oy = gap + Math.floor(i / cols) * (h + gap);
    for (let y = 0; y < h; y++) sheet.data.set(s.data.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * sheet.width + ox) * 4);
  });
  writeFileSync(join(outDir, `sheet-${scene}.png`), encodePng(sheet));
}

// ---- the sketch scene --------------------------------------------------------------------------------------------------------------------------

const mm = (value: number) => ({ value, unit: "mm" as const });
interface Pt { id: string; x: number; y: number }

/** A rectangle with the corners left to right, bottom first; ids from `n`: points n..n+3, lines n+4..n+7, constraints from n+8. */
function rectangleAt(n: number, x0: number, y0: number, w: number, h: number) {
  const p = (i: number): string => `p${n + i}`;
  const l = (i: number): string => `l${n + 4 + i}`;
  const points: Pt[] = [{ id: p(0), x: x0, y: y0 }, { id: p(1), x: x0 + w, y: y0 }, { id: p(2), x: x0 + w, y: y0 + h }, { id: p(3), x: x0, y: y0 + h }];
  const lines = [0, 1, 2, 3].map((i) => ({ id: l(i), p1: p(i), p2: p((i + 1) % 4), construction: false }));
  const hv = [
    { id: `k${n + 8}`, kind: "horizontal", refs: [l(0)] },
    { id: `k${n + 9}`, kind: "vertical", refs: [l(1)] },
    { id: `k${n + 10}`, kind: "horizontal", refs: [l(2)] },
    { id: `k${n + 11}`, kind: "vertical", refs: [l(3)] },
  ];
  const dim = (k: number, line: string, value: number) => ({ id: `d${n + k}`, kind: "distance", refs: [line], value: mm(value), driving: true, label: { x: 0, y: 0 } });
  return { points, lines, hv, fix: { id: `k${n + 12}`, kind: "fix", refs: [p(0)] }, width: dim(13, l(0), w), height: dim(14, l(1), h), conflict: dim(15, l(0), w + 25), ids: { p, l } };
}

/**
 * "states": an under-constrained and a fully constrained rectangle, a free and a fully constrained circle and a construction line (closed loops get their
 * band or fill). "over": a fully constrained rectangle and one whose bottom line is given two different lengths (a sketch with a contradiction has no
 * highlighted loops at all, so it is a scene of its own).
 */
function sketchDocument(kind: "states" | "over"): HalfCubeDocument {
  const full = rectangleAt(20, -170, 15, 60, 40);
  const sketch =
    kind === "over"
      ? (() => {
          const left = rectangleAt(1, -170, 15, 60, 40);
          const over = rectangleAt(40, -90, 15, 60, 40);
          return {
            points: [...left.points, ...over.points],
            lines: [...left.lines, ...over.lines],
            circles: [],
            constraints: [...left.hv, left.fix, left.width, left.height, ...over.hv, over.fix, over.width, over.height, over.conflict],
          };
        })()
      : (() => {
          const under = rectangleAt(1, -250, 15, 60, 40);
          return {
            points: [...under.points, ...full.points, { id: "p60", x: -215, y: -45 }, { id: "p61", x: -150, y: -45 }, { id: "p62", x: -100, y: -45 }, { id: "p63", x: -80, y: 35 }],
            lines: [...under.lines, ...full.lines, { id: "l64", p1: "p61", p2: "p62", construction: true }],
            circles: [{ id: "c65", center: "p60", radius: 18, construction: false }, { id: "c66", center: "p63", radius: 18, construction: false }],
            constraints: [
              ...under.hv,
              ...full.hv, full.fix, full.width, full.height,
              { id: "k67", kind: "fix", refs: ["p60"] },
              { id: "d68", kind: "diameter", refs: ["c65"], value: mm(36), driving: true, label: { x: 0, y: 0 } },
            ],
          };
        })();
  return documentWith([{ component: "root", id: "f1", type: "sketch", name: "Sketch", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch }], []);
}

async function openSketchScene(app: AppUnderTest, cdp: CDPSession, theme: string, mode: Mode, kind: "states" | "over", fill: "band" | "fill"): Promise<void> {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: "reduce" });
  const doc = sketchDocument(kind);
  await app.open(`?screen=main&lang=en&theme=${theme}&mode=${mode}&sketch=f1`, dialogSettings({ updateCheck: "manual", sketchFill: fill }), { [SESSION_KEY]: serializeDocument(doc) });
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 2, mobile: false });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("sketch-palette")).toBeVisible({ timeout: 60_000 });
  await settled(page);
}

// ---- the body scene ----------------------------------------------------------------------------------------------------------------------------

async function setSelectionAndHover(page: Page, selection: unknown[], hover: unknown): Promise<void> {
  await page.evaluate(
    ([s, h]) => {
      const vp = (window as unknown as { __halfcube: { viewport: { setSelection(r: unknown[]): void; setHover(r: unknown): void } } }).__halfcube.viewport;
      vp.setSelection(s);
      vp.setHover(h);
    },
    [selection, hover] as const,
  );
}

async function faceAt(page: Page, world: V3): Promise<unknown> {
  return page.evaluate((p) => {
    const vp = (window as unknown as { __halfcube: { viewport: { worldToClient(p: number[]): { x: number; y: number } | null; surfaceAt(x: number, y: number): { bodyId: string; faceId: number } | null } } }).__halfcube.viewport;
    const at = vp.worldToClient(p);
    const hit = at ? vp.surfaceAt(at.x, at.y) : null;
    return hit ? { kind: "face", bodyId: hit.bodyId, faceId: hit.faceId } : null;
  }, world);
}

// ---- the specs ---------------------------------------------------------------------------------------------------------------------------------

test.describe("the program as seen with a colour vision deficiency", () => {
  test.skip(outDir === "", "only when HALFCUBE_CVD_SHOTS is set");
  test.beforeEach(() => test.setTimeout(300_000));
  test.afterEach(({ app }) => expect(app.errors).toEqual([]));

  for (const theme of THEMES) {
    for (const mode of MODES) {
      for (const [kind, fill] of [["states", "band"], ["states", "fill"], ["over", "band"]] as const) {
        test(`sketch ${kind} with selection and hover, ${fill}: ${theme} ${mode}`, async ({ app }) => {
          const { page } = app;
          const cdp = await page.context().newCDPSession(page);
          await openSketchScene(app, cdp, theme, mode, kind, fill);
          // Select the left side of the fully constrained rectangle and hover the left side of the left (states) or over-constrained (over) rectangle; the pointer stays there.
          await click(page, await at(page, -170, 35));
          await expect.poll(() => page.evaluate(() => (window as unknown as { __halfcube: { session: { getState(): { selection: string[] } } } }).__halfcube.session.getState().selection.length)).toBe(1);
          const hover = await at(page, kind === "over" ? -90 : -250, 35);
          await page.mouse.move(hover.x, hover.y, { steps: 4 });
          await twoFrames(page);
          await photograph(page, cdp, `${theme}-${mode}-sketch-${kind}-${fill}`);
        });
      }

      test(`bodies with selection, hover, origin axes and navigator: ${theme} ${mode}`, async ({ app }) => {
        const { page } = app;
        const cdp = await page.context().newCDPSession(page);
        const doc = documentWith(
          [boxOn("f1", "Left box", [-60, 60], [36, 36, 28], { body: "b1" }), cylinderOn("f2", "Cylinder", [0, 60], 36, 34, { body: "b2" }), boxOn("f3", "Right box", [60, 60], [36, 36, 28], { body: "b3" })],
          [{ id: "b1", name: "Left box", createdBy: "f1" }, { id: "b2", name: "Cylinder", createdBy: "f2" }, { id: "b3", name: "Right box", createdBy: "f3" }],
        );
        await openScene(app, cdp, doc, 3, { mode, theme, lang: "en" });
        await look(page, [0, 30, 14], FRONT, 340);
        const selected = await faceAt(page, [-60, 60, 28]);
        const hovered = await faceAt(page, [60, 60, 28]);
        expect(selected).not.toBeNull();
        expect(hovered).not.toBeNull();
        await setSelectionAndHover(page, [selected, { kind: "body", bodyId: "b2" }], hovered);
        await restImageDone(page);
        await photograph(page, cdp, `${theme}-${mode}-bodies`);
      });
    }
  }

  for (const mode of MODES) {
    for (const kind of ["curvatureMap", "draft"] as const) {
      test(`analysis ${kind} with its colour bar: farbsicher ${mode}`, async ({ app }) => {
        const { page } = app;
        const cdp = await page.context().newCDPSession(page);
        await openScene(app, cdp, roundScene(), 3, { mode, theme: "farbsicher", lang: "en" });
        await withoutOrigin(page);
        await look(page, [0, 0, 5], FRONT, 230);
        await addAnalysis(page, kind);
        await restImageDone(page);
        await photograph(page, cdp, `farbsicher-${mode}-analysis-${kind}`);
      });
    }
  }

  test("the simulation of tests/e2e/support/cvd.ts is what Chromium shows (real pixels of the emulation)", async ({ app }) => {
    const { page } = app;
    const cdp = await page.context().newCDPSession(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await app.open("?screen=main&lang=en&theme=farbsicher&mode=light");
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 640, height: 400, deviceScaleFactor: 1, mobile: false });
    // The real token colours of both themes, light and dark, plus the primaries and greys as a base: a fixed layer of swatches on top of the window.
    const colours = new Set<string>(["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#ff00ff", "#00ffff", "#808080", "#ffffff", "#000000", "#e69f00", "#56b4e9", "#009e73", "#f0e442", "#0072b2", "#d55e00", "#cc79a7"]);
    for (const key of THEMES) for (const mode of MODES) for (const name of ["sketchUnder", "sketchFull", "sketchOver", "sketchFullBlue", "selection", "hover", "axisX", "axisY", "axisZ", "error", "warning", "toggleOn", "toggleOff"] as const) colours.add(getTheme(key).tokens[mode][name]);
    const list = [...colours];
    const columns = 16, cell = 16;
    await page.evaluate(
      ([items, cols, size]) => {
        const layer = document.createElement("div");
        layer.id = "cvd-swatches";
        layer.style.cssText = `position:fixed;left:0;top:0;z-index:2147483647;background:#000;width:${cols * size}px;display:flex;flex-wrap:wrap`;
        for (const c of items) {
          const d = document.createElement("div");
          d.style.cssText = `width:${size}px;height:${size}px;background:${c}`;
          layer.appendChild(d);
        }
        document.body.appendChild(layer);
      },
      [list, columns, cell] as const,
    );
    const worst: Record<string, { fullDeltaE: number; chromiumChannel: number; at: string }> = {};
    try {
      for (const vision of ["protanopia", "deuteranopia", "tritanopia", "achromatopsia"] as const) {
        await setLook(page, cdp, vision);
        const img = decodePng(await page.screenshot({ animations: "disabled" }));
        const kind = deficiencies.find((d) => emulationName[d] === vision);
        let fullDeltaE = 0, chromiumChannel = 0, worstAt = "";
        list.forEach((hex, i) => {
          const x = (i % columns) * cell + cell / 2, y = Math.floor(i / columns) * cell + cell / 2;
          const real = toHex(pixelAt(img, x, y));
          const mine = kind ? simulate(hex, kind) : achromat(hex);
          // Chromium's three-decimal matrices, computed here, against the real pixels: the filter's own rounding is all that may be left.
          const theirs: CvdRgb = kind ? simulateRgb([...hexRgb(hex)] as unknown as CvdRgb, kind, CHROMIUM_VALUES) : hexRgb(achromat(hex));
          const channel = Math.max(...theirs.map((v, k) => Math.abs(Math.round(v) - hexRgb(real)[k]!)));
          const e = deltaE(mine, real);
          if (channel > chromiumChannel) chromiumChannel = channel;
          if (e > fullDeltaE) {
            fullDeltaE = e;
            worstAt = `${hex}: model ${mine}, window ${real}`;
          }
        });
        worst[vision] = { fullDeltaE, chromiumChannel, at: worstAt };
      }
    } finally {
      await setLook(page, cdp, "none");
    }
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "cross-check.json"), JSON.stringify({ swatches: list.length, worst }, null, 2));
    for (const [vision, w] of Object.entries(worst)) {
      // The matrices at nine decimals against the three of the filter: a colour difference far below what could be seen (CIEDE2000 1 is the smallest step a trained eye sees).
      expect(w.fullDeltaE, `${vision}: the paper's matrices against the window's pixels (${w.at})`).toBeLessThan(1);
      // The filter's own three-decimal matrices against the window's pixels: only the 8-bit rounding may differ.
      expect(w.chromiumChannel, `${vision}: Chromium's matrices against the window's pixels`).toBeLessThanOrEqual(2);
    }
  });
});

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
