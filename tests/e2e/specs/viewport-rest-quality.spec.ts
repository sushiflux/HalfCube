// "Grafikqualität" in the real program (demo page ?demo=viewport): the rest image (sub-pixel shifted frames averaged
// with equal weights), ambient occlusion and screen-space reflections. The rest frames converge and then the view stops drawing,
// a camera change starts them again, the first rest frame after moving shows the rest image alone, edges are smoother than with MSAA 4x
// alone, ambient occlusion darkens an inner corner and leaves flat faces alone, reflections show a body on the ground, and with all
// three off the picture is exactly the direct one. Runs with WebGPU when available and with the WebGL2 fallback.
import type { Page } from "@playwright/test";
import type { ViewState } from "../../../app/src/viewport/camera.ts";
import { graphicsForQuality, graphicsQualities, type GraphicsOptions } from "../../../app/src/viewport/graphics.ts";
import { getTheme, themeKeys } from "../../../app/src/theme/themes.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, decodePng, hexToRgb, meanColour, pixelAt, type Image, type Rgb } from "../support/png.ts";
import { backendOf, demo, idle, setViewAndProjection, type HostShot } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
type V3 = [number, number, number];
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");
const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);

/**
 * What "calm" means for the theme values: colours that carry meaning (the view colour, body faces away from corners,
 * edge and grid lines) move by at most 4 levels of 255, as for the environment light; the effects stay visible but light.
 */
const CALM = { aoCornerMin: 4, aoCornerMax: 14, mirrorMin: 1, lineShift: 4 } as const;

/** Below this many pixels changing by more than 6 levels from the moving frame to the rest image the mean change says nothing. */
const SMALL_CHANGE_PIXELS = 200;

/** Every option of the rest pipeline off, and the other graphics options as the base look has them. */
const ALL_OFF: Partial<GraphicsOptions> = { toneMapping: false, environment: false, groundShadow: false, resolutionScale: 1, restSamples: 0, ambientOcclusion: false, reflections: false };

interface RestInfo {
  pipeline: boolean;
  frames: number;
  samplesDone: number;
  moving: boolean;
  lastFrame: string;
  passes: Record<string, boolean> | null;
  waiting: boolean;
}

interface Transition {
  kinds: string[];
  samples: number[];
  changed: number;
  total: number;
  steps: number[];
}

interface Box {
  id: string;
  min: V3;
  max: V3;
  color?: string;
}

/** The demo without its panel, grid, origin, sketches and preview: only bodies. */
async function openPlain(app: AppUnderTest, renderer: Renderer, extra: Record<string, string> = {}, keep: { grid?: boolean } = {}): Promise<void> {
  const { page } = app;
  const q = new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", ...extra });
  if (renderer === "webgl2") q.set("renderer", "webgl2");
  await app.open(`?${q.toString()}`);
  await page.waitForFunction(() => (window as unknown as { __viewportDemo?: unknown }).__viewportDemo !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate((k) => {
    const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void } } }).__viewportDemo.viewport;
    v.setGridVisible(k.grid === true);
    v.setOriginVisible(false);
    v.setSketches([]);
    v.setPreview(null);
  }, keep);
  await idle(page);
}

const setView = (page: Page, view: ViewState): Promise<ViewState> => setViewAndProjection(page, view);

async function setGraphics(page: Page, g: Partial<GraphicsOptions>): Promise<void> {
  await demo<void>(page, "viewport.setGraphics", [g]);
  await idle(page);
}

async function setBoxes(page: Page, boxes: Box[]): Promise<void> {
  await demo<void>(page, "setBoxes", [boxes]);
  await idle(page);
}

const restInfo = (page: Page) => demo<RestInfo>(page, "restInfo");
const toClient = (page: Page, p: V3) => demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [p]);

async function pixelOf(page: Page, shot: HostShot, p: V3, half = 1): Promise<Rgb> {
  const c = await toClient(page, p);
  if (!c) throw new Error(`The point ${p.join(", ")} is not on the screen.`);
  const at = shot.at(c);
  return meanColour(shot.image, at.x, at.y, half);
}

/**
 * The canvas exactly as drawn: its own pixels, read back by the view, without the scaling of a page screenshot (the canvas has
 * whole device pixels, the page a fractional CSS height, so a screenshot resamples rows and softens every edge).
 */
async function shootCanvas(page: Page): Promise<HostShot> {
  const c = await demo<{ png: string; width: number; height: number; rect: { left: number; top: number; width: number; height: number } }>(page, "canvasPng");
  const image = decodePng(Buffer.from(c.png, "base64"));
  const sx = c.width / c.rect.width, sy = c.height / c.rect.height;
  return { image, scale: sx, box: { x: c.rect.left, y: c.rect.top, width: c.rect.width, height: c.rect.height }, at: (p) => ({ x: (p.x - c.rect.left) * sx, y: (p.y - c.rect.top) * sy }) };
}

/**
 * The canvas once two pictures in a row are the same to the last level. With several programs on the graphics card the very first picture that is read back
 * can differ from all later ones of the unchanged view by one level in a few hundred smoothed line pixels; a comparison to the last level must not start from it.
 */
async function steadyCanvas(page: Page): Promise<HostShot> {
  let last = await shootCanvas(page);
  for (let i = 0; i < 5; i++) {
    const next = await shootCanvas(page);
    if (Buffer.compare(Buffer.from(last.image.data), Buffer.from(next.image.data)) === 0) return next;
    last = next;
  }
  throw new Error("The unchanged view gave a different picture six times in a row.");
}

/** Frames drawn while the view should stand still for `ms`. */
async function drawsWhileStill(page: Page, ms = 400): Promise<number> {
  const before = await demo<number>(page, "viewport.renderCount");
  await page.waitForTimeout(ms);
  return (await demo<number>(page, "viewport.renderCount")) - before;
}

const darkening = (a: Rgb, b: Rgb) => (a[0] + a[1] + a[2] - b[0] - b[1] - b[2]) / 3;

// --- edge smoothness -------------------------------------------------------------------------------------------------

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

interface EdgeProfile {
  /** Largest jump of the profile between two neighbouring distances (1/40 px apart), share of the contrast. */
  step: number;
  /** Mean deviation of the pixels from the profile smoothed over ±0.15 px, share of the contrast. */
  roughness: number;
  pixels: number;
}

/**
 * The profile across the straight edges of a polygon (image pixels; a face of one colour on a background of one colour). Along a
 * straight edge a pixel's value depends on the distance of its centre from the edge; plotted over that distance it is the edge's
 * profile. MSAA 4x makes it a staircase of five levels (0 to 4 samples covered); averaged shifted frames make it a smooth ramp.
 * Coverage in linear light (0 = background, 1 = face), pixels within 1.2 px of an edge, away from the corners.
 */
function edgeProfile(img: Image, polygon: { x: number; y: number }[], face: Rgb, background: Rgb): EdgeProfile {
  const channel = [0, 1, 2].reduce((best, k) => (Math.abs(face[k]! - background[k]!) > Math.abs(face[best]! - background[best]!) ? k : best), 0);
  const fg = toLinear(face[channel]!), bg = toLinear(background[channel]!);
  let step = 0, rough = 0, count = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!, b = polygon[(i + 1) % polygon.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const points: { d: number; v: number }[] = [];
    const x0 = Math.floor(Math.min(a.x, b.x) - 3), x1 = Math.ceil(Math.max(a.x, b.x) + 3);
    const y0 = Math.floor(Math.min(a.y, b.y) - 3), y1 = Math.ceil(Math.max(a.y, b.y) + 3);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const cx = x + 0.5, cy = y + 0.5;
        const t = ((cx - a.x) * (b.x - a.x) + (cy - a.y) * (b.y - a.y)) / (len * len);
        if (t < 0.12 || t > 0.88) continue;
        const d = ((b.x - a.x) * (cy - a.y) - (b.y - a.y) * (cx - a.x)) / len;
        if (Math.abs(d) > 1.2) continue;
        points.push({ d, v: (toLinear(pixelAt(img, x, y)[channel]!) - bg) / (fg - bg) });
      }
    }
    // Means per 1/40 px of distance, and the largest jump between neighbouring ones.
    const bins = new Map<number, { sum: number; n: number }>();
    for (const p of points) {
      const k = Math.round(p.d * 40);
      const bin = bins.get(k) ?? { sum: 0, n: 0 };
      bin.sum += p.v;
      bin.n++;
      bins.set(k, bin);
    }
    const keys = [...bins.keys()].filter((k) => bins.get(k)!.n >= 3).sort((p, q) => p - q);
    for (let j = 1; j < keys.length; j++) {
      if (keys[j]! - keys[j - 1]! > 2) continue;
      const m0 = bins.get(keys[j - 1]!)!, m1 = bins.get(keys[j]!)!;
      step = Math.max(step, Math.abs(m1.sum / m1.n - m0.sum / m0.n));
    }
    // Deviation from the profile smoothed over ±0.15 px.
    points.sort((p, q) => p.d - q.d);
    let lo = 0, hi = 0, sum = 0;
    for (const p of points) {
      while (hi < points.length && points[hi]!.d <= p.d + 0.15) sum += points[hi++]!.v;
      while (points[lo]!.d < p.d - 0.15) sum -= points[lo++]!.v;
      rough += Math.abs(p.v - sum / (hi - lo));
      count++;
    }
  }
  return { step, roughness: rough / Math.max(1, count), pixels: count };
}

// --- the scenes ----------------------------------------------------------------------------------------------------

/** An L: a slab and an upright block on its left end; the inner corner runs along Y at x = -20, z = 10. */
const L_SHAPE: Box[] = [
  { id: "slab", min: [-40, -20, 0], max: [40, 20, 10] },
  { id: "upright", min: [-40, -20, 10], max: [-20, 20, 50] },
];
const L_VIEW: ViewState = { target: [0, 0, 18], azimuth: 0.75, elevation: 0.55, distance: 240 };
/** Points on the slab's top and the upright's right face next to the corner, and far from it on the same faces. */
const CORNER: V3[] = [[-18.5, -6, 10], [-18.5, 6, 10], [-20, -6, 11.5], [-20, 6, 11.5]];
const FLAT: V3[] = [[28, -6, 10], [28, 6, 10], [-20, -6, 44], [-20, 6, 44]];

const STANDING_BOX: Box[] = [{ id: "box", min: [-20, -20, 0], max: [20, 20, 30] }];
const GROUND_VIEW: ViewState = { target: [0, -10, 8], azimuth: 0, elevation: 0.22, distance: 200 };
/** Ground points just in front of the box (they mirror its front face) and far to the side (nothing to mirror). */
const MIRROR: V3[] = [[-8, -21.5, 0], [0, -21.5, 0], [8, -21.5, 0]];
const BESIDE: V3[] = [[-75, -21.5, 0], [75, -21.5, 0]];

for (const renderer of renderers) {
  test(`the rest image converges, then the view stops drawing; a camera change starts it again at its first sample (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    await setBoxes(page, L_SHAPE);
    await setView(page, L_VIEW);
    // Late work of the page after opening (fonts, layout) settles first.
    await page.waitForTimeout(400);
    await idle(page);
    const notes: string[] = [`backend ${await backendOf(page)}`];
    for (const [name, g] of [
      ["rest image 16", { ...ALL_OFF, restSamples: 16 }],
      ["rest image 32 + occlusion", { ...ALL_OFF, restSamples: 32, ambientOcclusion: true }],
      ["occlusion + reflections, no rest samples", { ...ALL_OFF, ambientOcclusion: true, reflections: true, groundShadow: true }],
    ] as [string, Partial<GraphicsOptions>][]) {
      await setGraphics(page, g);
      const done = await restInfo(page);
      expect(done.pipeline, `${name}: the rest pipeline is on`).toBe(true);
      expect(done.samplesDone, `${name}: every rest frame drawn`).toBe(done.frames);
      expect(done.lastFrame).toBe("rest");
      expect(done.waiting, `${name}: nothing more due`).toBe(false);
      expect(await drawsWhileStill(page), `${name}: no frame while nothing changes`).toBe(0);

      const moved: ViewState = { ...L_VIEW, azimuth: L_VIEW.azimuth + 0.04 };
      const t = await demo<Transition>(page, "restTransition", [moved, 480]);
      await setView(page, L_VIEW);
      const firstRest = t.kinds.indexOf("rest");
      expect(t.kinds[0], `${name}: the camera change draws a moving frame first`).toBe("motion");
      expect(firstRest, `${name}: rest frames follow`).toBeGreaterThan(0);
      expect(t.kinds.slice(firstRest).every((k) => k === "rest"), `${name}: no moving frame between the rest frames`).toBe(true);
      expect(t.samples.slice(firstRest), `${name}: the rest samples in order`).toEqual(Array.from({ length: done.frames }, (_, i) => i));
      notes.push(`${name}: ${firstRest} moving frames, ${t.kinds.length - firstRest} rest frames; ${t.changed} pixels change by ${t.total.toFixed(1)} levels on average from the moving frame to the rest image, largest step between two frames ${Math.max(...t.steps).toFixed(2)} (steps ${t.steps.slice(firstRest - 1, firstRest + 8).map((s) => s.toFixed(1)).join(", ")})`);
      // The first rest frame is the rest image with its full effects: from there on the picture only gets calmer as samples are
      // added. So the change from the moving frame arrives with that one frame, and every later step is small beside it. (With
      // smoothing alone only a few dozen edge pixels change by more than 6 levels and single ones swing from sample to sample.)
      if (t.changed >= SMALL_CHANGE_PIXELS) {
        expect(t.steps[firstRest - 1]!, `${name}: the first rest frame carries the change`).toBeGreaterThanOrEqual(0.75 * t.total);
        expect(Math.max(...t.steps.slice(firstRest)), `${name}: later frames only refine`).toBeLessThan(0.5 * t.total);
      } else expect(t.total, `${name}: only a few edge pixels change, by a few levels`).toBeLessThanOrEqual(16);
      expect(await drawsWhileStill(page), `${name}: settled again`).toBe(0);
    }
    for (const n of notes) test.info().annotations.push({ type: `rest frames (${renderer})`, description: n });
    console.log(notes.join("\n"));
    noErrors(app);
  });

  test(`after the rest frames, edges are smoother than with MSAA 4x alone (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    const box: Box = { id: "plate", min: [-30, -20, 0], max: [30, 20, 10] };
    await setBoxes(page, [box]);
    // Straight down, orthographic and turned: the top face is one even colour with four slanted edges against the view colour.
    const view: ViewState = { target: [0, 0, 10], azimuth: 0.37, elevation: Math.PI / 2 - 1e-3, distance: 150, projection: "orthographic" };
    await setView(page, view);
    const top: V3[] = [[-30, -20, 10], [30, -20, 10], [30, 20, 10], [-30, 20, 10]];
    const measure = async () => {
      const shot = await shootCanvas(page);
      const polygon = await Promise.all(top.map(async (p) => shot.at((await toClient(page, p))!)));
      const face = await pixelOf(page, shot, [0, 0, 10], 3);
      const background = pixelAt(shot.image, 4, 4);
      return edgeProfile(shot.image, polygon, face, background);
    };
    await setGraphics(page, ALL_OFF);
    const msaa = await measure();
    const results: Record<number, EdgeProfile> = {};
    for (const samples of [16, 32, 64]) {
      await setGraphics(page, { restSamples: samples });
      results[samples] = await measure();
    }
    const fmt = (p: EdgeProfile) => `largest step ${p.step.toFixed(3)}, roughness ${p.roughness.toFixed(4)}`;
    const note = `edge profile over ${msaa.pixels} edge pixels (shares of the contrast): MSAA 4x ${fmt(msaa)}; rest image 16: ${fmt(results[16]!)}; 32: ${fmt(results[32]!)}; 64: ${fmt(results[64]!)}`;
    test.info().annotations.push({ type: `edges (${await backendOf(page)})`, description: note });
    console.log(note);
    expect(msaa.pixels).toBeGreaterThan(2000);
    for (const samples of [16, 32, 64]) {
      expect(results[samples]!.step, `${samples} samples: the staircase of MSAA alone is gone`).toBeLessThan(msaa.step * 0.5);
      // The steps are the measure of the staircase; the roughness (left over after a running mean) only has to drop clearly.
      expect(results[samples]!.roughness, `${samples} samples: a smoother edge than MSAA alone`).toBeLessThan(msaa.roughness * 0.75);
    }
    noErrors(app);
  });

  test(`ambient occlusion darkens an inner corner and leaves flat faces as they are (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    await setBoxes(page, L_SHAPE);
    await setView(page, L_VIEW);
    await setGraphics(page, ALL_OFF);
    const off = await shootCanvas(page);
    await setGraphics(page, { ambientOcclusion: true });
    const on = await shootCanvas(page);
    const corner = await Promise.all(CORNER.map(async (p) => darkening(await pixelOf(page, off, p), await pixelOf(page, on, p))));
    const flat = await Promise.all(FLAT.map(async (p) => colourDistance(await pixelOf(page, off, p), await pixelOf(page, on, p))));
    const background = colourDistance(pixelAt(off.image, 4, 4), pixelAt(on.image, 4, 4));
    const note = `corner darkened by ${corner.map((d) => d.toFixed(1)).join(", ")} levels; flat faces changed by ${flat.join(", ")}; view colour ${background}`;
    test.info().annotations.push({ type: `ambient occlusion (${await backendOf(page)})`, description: note });
    console.log(note);
    expect(Math.min(...corner), "the inner corner is darker").toBeGreaterThanOrEqual(4);
    expect(Math.max(...flat), "flat faces away from the corner keep their colour").toBeLessThanOrEqual(2);
    expect(background, "the view colour is untouched").toBeLessThanOrEqual(1);
    noErrors(app);
  });

  test(`reflections show the body on the ground in front of it and nothing where there is nothing to mirror (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    await setBoxes(page, STANDING_BOX);
    // A strong mirror proves the mechanism; the calibration test below checks the theme's own, much fainter values.
    await demo<void>(page, "setLighting", [{ reflectionGround: 0.3, reflectionBody: 0.1 }]);
    await setView(page, GROUND_VIEW);
    await setGraphics(page, ALL_OFF);
    const off = await shootCanvas(page);
    await setGraphics(page, { reflections: true });
    const on = await shootCanvas(page);
    const mirror = await Promise.all(MIRROR.map(async (p) => colourDistance(await pixelOf(page, off, p), await pixelOf(page, on, p))));
    const beside = await Promise.all(BESIDE.map(async (p) => colourDistance(await pixelOf(page, off, p), await pixelOf(page, on, p))));
    const front = colourDistance(await pixelOf(page, off, [0, -20, 20]), await pixelOf(page, on, [0, -20, 20]));
    const note = `ground in front of the box changed by ${mirror.join(", ")} levels; beside it ${beside.join(", ")}; the box's front face ${front}`;
    test.info().annotations.push({ type: `reflections (${await backendOf(page)})`, description: note });
    console.log(note);
    expect(Math.min(...mirror), "the box shows on the ground in front of it").toBeGreaterThanOrEqual(3);
    expect(Math.max(...beside), "no reflection where nothing is mirrored").toBeLessThanOrEqual(1);
    noErrors(app);
  });

  test(`a smooth floor mirrors the body that stands on it, a rough one does not (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    // A block on a slab, seen at a flat angle; only the slab has a look of its own.
    await setBoxes(page, [{ id: "slab", min: [-120, -120, -10], max: [120, 120, 0] }, { id: "block", min: [-20, -20, 0], max: [20, 20, 40], color: "#c02020" }]);
    await demo<void>(page, "setLighting", [{ reflectionBody: 0.3 }]);
    await setView(page, GROUND_VIEW);
    const changes = async (roughness: number): Promise<number> => {
      await page.evaluate((value) => {
        const v = (window as unknown as { __viewportDemo: { viewport: { setBodyLooks(m: Map<string, unknown>): void } } }).__viewportDemo.viewport;
        v.setBodyLooks(new Map([["slab", { body: { color: "#d8d8d4", metalness: 0, roughness: value }, faces: new Map() }]]));
      }, roughness);
      await setGraphics(page, ALL_OFF);
      const off = await shootCanvas(page);
      await setGraphics(page, { reflections: true });
      const on = await shootCanvas(page);
      return Math.max(...(await Promise.all(MIRROR.map(async (p) => colourDistance(await pixelOf(page, off, p), await pixelOf(page, on, p))))));
    };
    const smooth = await changes(0.1), satin = await changes(0.3), rough = await changes(0.8), smoothAgain = await changes(0.1);
    console.log(`the block mirrored in the slab: smooth ${smooth}, satin ${satin}, rough ${rough} levels`);
    expect(smooth, "a smooth slab mirrors the block").toBeGreaterThanOrEqual(3);
    expect(Math.abs(satin - smooth), "a satin one as well").toBeLessThanOrEqual(1);
    expect(rough, "a rough one does not").toBeLessThanOrEqual(1);
    expect(smoothAgain).toBe(smooth);
    noErrors(app);
  });

  test(`with the rest image, occlusion and reflections off the picture is the direct one, and the rest image keeps every flat colour (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shadedEdges" }, { grid: true });
    await setView(page, { target: [0, 0, 10], azimuth: 0.6, elevation: 0.5, distance: 220 });
    await setGraphics(page, ALL_OFF);
    const direct = await steadyCanvas(page);
    await setGraphics(page, { restSamples: 16, ambientOcclusion: true, reflections: true });
    await setGraphics(page, { restSamples: 16, ambientOcclusion: false, reflections: false });
    const rest = await shootCanvas(page);
    await setGraphics(page, ALL_OFF);
    expect((await restInfo(page)).pipeline, "the pipeline is gone").toBe(false);
    const again = await steadyCanvas(page);
    let worst = 0, flatWorst = 0, flatPixels = 0;
    const img = direct.image;
    for (let y = 1; y < img.height - 1; y++) {
      for (let x = 1; x < img.width - 1; x++) {
        worst = Math.max(worst, colourDistance(pixelAt(img, x, y), pixelAt(again.image, x, y)));
        // A flat pixel: its 3 × 3 neighbourhood is one colour in the direct picture (no edge, no line, no grid line through it).
        const c = pixelAt(img, x, y);
        let flat = true;
        for (let dy = -1; dy <= 1 && flat; dy++) for (let dx = -1; dx <= 1; dx++) if (colourDistance(pixelAt(img, x + dx, y + dy), c) > 1) flat = false;
        if (!flat) continue;
        flatPixels++;
        flatWorst = Math.max(flatWorst, colourDistance(c, pixelAt(rest.image, x, y)));
      }
    }
    const note = `off again vs before: largest difference ${worst}; rest image 16 vs direct on ${flatPixels} flat pixels: largest difference ${flatWorst}`;
    test.info().annotations.push({ type: `identity (${await backendOf(page)})`, description: note });
    console.log(note);
    expect(worst, "switched off, the picture is the direct one").toBe(0);
    expect(flatPixels).toBeGreaterThan(img.width * img.height * 0.3);
    expect(flatWorst, "the rest image keeps every flat colour (half-float accumulation: at most 2 levels)").toBeLessThanOrEqual(2);
    noErrors(app);
  });

  test(`frame time of the rest image, occlusion and reflections and of each quality level, on 500 000 triangles and on a normal part (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(900_000);
    const { page } = app;
    const rows: string[] = [];
    for (const [model, extra, view] of [
      ["torus 500 000 triangles", { heavy: "1", display: "shadedEdges" }, { target: [0, 0, 20], azimuth: 0.5, elevation: 0.5, distance: 260 }],
      ["two sample bodies", { display: "shadedEdges" }, { target: [10, 0, 10], azimuth: 0.6, elevation: 0.5, distance: 240 }],
    ] as [string, Record<string, string>, ViewState][]) {
      await openPlain(app, renderer, extra, { grid: true });
      await setView(page, view);
      const refresh = await page.evaluate(() => new Promise<number>((resolve) => {
        const t: number[] = [];
        const tick = (now: number) => { t.push(now); if (t.length < 61) requestAnimationFrame(tick); else resolve((t[60]! - t[0]!) / 60); };
        requestAnimationFrame(tick);
      }));
      const g = await demo<{ pixelRatio: number }>(page, "graphicsInfo");
      rows.push(`${model} (${await backendOf(page)}, pixel ratio ${g.pixelRatio}, screen frame ${refresh.toFixed(2)} ms)`);
      const configs: [string, Partial<GraphicsOptions>][] = [
        ["all off (MSAA 4x)", { ...ALL_OFF }],
        ["rest image 16", { ...ALL_OFF, restSamples: 16 }],
        ["rest image 32", { ...ALL_OFF, restSamples: 32 }],
        ["rest image 64", { ...ALL_OFF, restSamples: 64 }],
        ["occlusion alone", { ...ALL_OFF, ambientOcclusion: true }],
        ["reflections alone", { ...ALL_OFF, reflections: true }],
        ["rest 16 + occlusion", { ...ALL_OFF, restSamples: 16, ambientOcclusion: true }],
        ["rest 32 + occlusion", { ...ALL_OFF, restSamples: 32, ambientOcclusion: true }],
        ["rest 64 + occlusion + reflections", { ...ALL_OFF, restSamples: 64, ambientOcclusion: true, reflections: true }],
        ...graphicsQualities.map((q): [string, Partial<GraphicsOptions>] => [`level ${q}`, graphicsForQuality(q)]),
      ];
      for (const [name, cfg] of configs) {
        await setGraphics(page, cfg);
        const best = async (mode: "motion" | "rest") => {
          const runs: number[] = [];
          for (let r = 0; r < 3; r++) runs.push((await demo<{ msPerFrame: number }>(page, "benchmarkFrames", [40, mode === "motion" ? 3 : 0, mode])).msPerFrame);
          return Math.min(...runs);
        };
        const orbit = await best("motion");
        const info = await restInfo(page);
        const rest = info.pipeline && info.frames > 0 ? await best("rest") : Number.NaN;
        await setView(page, view);
        const converge = await page.evaluate(async (v) => {
          const vp = (window as unknown as { __viewportDemo: { viewport: { whenIdle(): Promise<void>; setView(v: unknown, a: boolean): void } } }).__viewportDemo.viewport;
          const times: number[] = [];
          for (let i = 1; i <= 3; i++) {
            await vp.whenIdle();
            const t0 = performance.now();
            vp.setView({ ...v, azimuth: v.azimuth + 0.01 * i }, false);
            await vp.whenIdle();
            times.push(performance.now() - t0);
          }
          return Math.min(...times);
        }, view);
        await setView(page, view);
        const m = await demo<{ meanMs: number; p95Ms: number }>(page, "measureOrbit", [90, 3]);
        rows.push(`${model} | ${name} | orbit ${orbit.toFixed(2)} ms/frame (screen mean ${m.meanMs.toFixed(1)}, p95 ${m.p95Ms.toFixed(1)}) | rest ${Number.isNaN(rest) ? "-" : `${rest.toFixed(2)} ms/sample × ${info.frames}`} | still until settled ${converge.toFixed(0)} ms`);
      }
    }
    for (const r of rows) test.info().annotations.push({ type: `frame time (${renderer})`, description: r });
    console.log(rows.join("\n"));
    noErrors(app);
  });
}

// --- calibration of the theme values, all seven themes in light and dark -----------------------------------------------

interface Calibration {
  /** Ambient occlusion: darkening next to the inner corner (levels, mean of the points), largest change on flat faces, on the view colour, on edge lines. */
  aoCorner: number;
  aoFlat: number;
  aoBackground: number;
  aoEdges: number;
  /** Reflections: largest change of the plain ground in front of the box, of grid-line pixels there, of body faces and of edge lines. */
  mirrorGround: number;
  mirrorGrid: number;
  mirrorFaces: number;
  mirrorEdges: number;
  /** Rest image 16 against MSAA alone: largest change of edge-line cores and of grid-line cores (pixels of the line's own colour). */
  restEdges: number;
  restGrid: number;
}

/** Inside test for a convex polygon in image pixels. */
function insidePolygon(poly: { x: number; y: number }[], x: number, y: number): boolean {
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
    const s = Math.sign((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x));
    if (s === 0) continue;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

/** Largest change between two pictures over the pixels of a world quad on the screen whose colour in `off` passes `pick`. */
async function changeIn(page: Page, off: HostShot, on: HostShot, quad: V3[], pick: (c: Rgb) => boolean): Promise<number> {
  const poly = await Promise.all(quad.map(async (p) => off.at((await toClient(page, p))!)));
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  let worst = 0;
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
      if (!insidePolygon(poly, x + 0.5, y + 0.5)) continue;
      const c = pixelAt(off.image, x, y);
      if (!pick(c)) continue;
      worst = Math.max(worst, colourDistance(c, pixelAt(on.image, x, y)));
    }
  }
  return worst;
}

/** The pixel within 2 px of a screen point whose colour is nearest to the line colour (the edge line passing there). */
function lineNear(shot: HostShot, at: { x: number; y: number }, line: Rgb): { x: number; y: number } {
  let best = { x: Math.round(at.x), y: Math.round(at.y) }, nearest = Infinity;
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const d = colourDistance(pixelAt(shot.image, at.x + dx, at.y + dy), line);
      if (d < nearest) {
        nearest = d;
        best = { x: Math.round(at.x + dx), y: Math.round(at.y + dy) };
      }
    }
  }
  return best;
}

/** Largest change of the edge-line pixels at these points. */
async function lineShift(page: Page, off: HostShot, on: HostShot, points: V3[], line: Rgb): Promise<number> {
  const shifts = await Promise.all(points.map(async (p) => {
    const q = lineNear(off, off.at((await toClient(page, p))!), line);
    return colourDistance(pixelAt(off.image, q.x, q.y), pixelAt(on.image, q.x, q.y));
  }));
  return Math.max(...shifts);
}

async function calibrate(page: Page, accent: string, edge: Rgb, grid: Rgb[]): Promise<Calibration> {
  // Ambient occlusion on the L, the upright in another colour, edges drawn.
  await demo<void>(page, "viewport.setDisplayStyle", ["shadedEdges"]);
  await demo<void>(page, "viewport.setGridVisible", [false]);
  await setBoxes(page, [L_SHAPE[0]!, { ...L_SHAPE[1]!, color: accent }]);
  await setView(page, L_VIEW);
  await setGraphics(page, ALL_OFF);
  const aoOff = await shootCanvas(page);
  await setGraphics(page, { ambientOcclusion: true });
  const aoOn = await shootCanvas(page);
  const corner = await Promise.all(CORNER.map(async (p) => darkening(await pixelOf(page, aoOff, p), await pixelOf(page, aoOn, p))));
  const flat = await Promise.all(FLAT.map(async (p) => colourDistance(await pixelOf(page, aoOff, p), await pixelOf(page, aoOn, p))));
  // Edge lines: the inner corner edge and the slab's outer top edges, where the line itself is drawn.
  const aoEdges = await lineShift(page, aoOff, aoOn, [[-20, -10, 10], [-20, 10, 10], [40, -10, 10], [10, -20, 10]], edge);
  const aoBackground = colourDistance(pixelAt(aoOff.image, 4, 4), pixelAt(aoOn.image, 4, 4));
  // Reflections between bodies: the slab's top next to the coloured upright mirrors it.
  await setGraphics(page, { ambientOcclusion: false, reflections: true });
  const lMirror = await shootCanvas(page);
  const bodyOnBody = await changeIn(page, aoOff, lMirror, [[-18, -15, 10], [-5, -15, 10], [-5, 15, 10], [-18, 15, 10]], () => true);

  // Reflections: the standing box on the grid, seen low from the front.
  await setGraphics(page, ALL_OFF);
  await demo<void>(page, "viewport.setGridVisible", [true]);
  await setBoxes(page, STANDING_BOX);
  await setView(page, GROUND_VIEW);
  const off = await shootCanvas(page);
  await setGraphics(page, { reflections: true });
  const on = await shootCanvas(page);
  const background = pixelAt(off.image, 4, 4);
  // In front of the box, clear of the thick line of its bottom edge.
  const front: V3[] = [[-30, -45, 0], [30, -45, 0], [30, -24, 0], [-30, -24, 0]];
  const mirrorGround = await changeIn(page, off, on, front, (c) => colourDistance(c, background) <= 2);
  const mirrorGrid = await changeIn(page, off, on, front, (c) => colourDistance(c, background) > 8);
  let mirrorFaces = 0;
  for (const quad of [
    [[-17, -20, 3], [17, -20, 3], [17, -20, 27], [-17, -20, 27]],
    [[-17, -17, 30], [17, -17, 30], [17, 17, 30], [-17, 17, 30]],
  ] as V3[][]) mirrorFaces = Math.max(mirrorFaces, await changeIn(page, off, on, quad, () => true));
  const boxEdges: V3[] = [[-10, -20, 0.5], [10, -20, 0.5], [-10, -20, 30], [20, -20, 15]];
  const mirrorEdges = await lineShift(page, off, on, boxEdges, edge);
  // The rest image itself: the cores of edge and grid lines keep their colour (only their soft borders change).
  await setGraphics(page, { reflections: false, restSamples: 16 });
  const rest = await shootCanvas(page);
  const restEdges = await lineShift(page, off, rest, boxEdges, edge);
  const restGrid = await changeIn(page, off, rest, front, (c) => grid.some((g) => colourDistance(c, g) <= 3));
  await setGraphics(page, ALL_OFF);
  return {
    aoCorner: corner.reduce((s, d) => s + d, 0) / corner.length, aoFlat: Math.max(...flat), aoBackground, aoEdges,
    mirrorGround, mirrorGrid, mirrorFaces: Math.max(mirrorFaces, bodyOnBody), mirrorEdges, restEdges, restGrid,
  };
}

test(`calibration: ambient occlusion and reflections stay calm in all seven themes, light and dark (WebGPU when available)`, async ({ app }) => {
  test.setTimeout(600_000);
  const { page } = app;
  await openPlain(app, "auto", { display: "shadedEdges" });
  const rows: string[] = [];
  const results: { at: string; c: Calibration }[] = [];
  for (const theme of themeKeys) {
    for (const mode of ["light", "dark"] as const) {
      await demo<void>(page, "setTheme", [theme, mode]);
      await idle(page);
      const tokens = getTheme(theme).tokens[mode];
      const c = await calibrate(page, tokens.accent2, hexToRgb(tokens.bodyEdge), [hexToRgb(tokens.gridMajor), hexToRgb(tokens.gridMinor)]);
      results.push({ at: `${theme} ${mode}`, c });
      rows.push(`${theme} ${mode}: occlusion corner -${c.aoCorner.toFixed(1)}, flat ${c.aoFlat}, view colour ${c.aoBackground}, edge lines ${c.aoEdges} | reflections ground ${c.mirrorGround}, grid lines ${c.mirrorGrid}, body faces ${c.mirrorFaces}, edge lines ${c.mirrorEdges} | rest image line cores: edges ${c.restEdges}, grid ${c.restGrid}`);
    }
  }
  for (const r of rows) test.info().annotations.push({ type: `calibration (${await backendOf(page)})`, description: r });
  console.log(rows.join("\n"));
  for (const { at, c } of results) {
    expect(c.aoCorner, `${at}: the inner corner is visibly darker`).toBeGreaterThanOrEqual(CALM.aoCornerMin);
    expect(c.aoCorner, `${at}: but not heavy`).toBeLessThanOrEqual(CALM.aoCornerMax);
    expect(c.aoFlat, `${at}: flat faces keep their colour`).toBeLessThanOrEqual(2);
    expect(c.aoBackground, `${at}: the view colour is untouched`).toBe(0);
    expect(c.aoEdges, `${at}: edge lines keep their colour`).toBeLessThanOrEqual(CALM.lineShift);
    expect(c.mirrorGround, `${at}: the box shows on the ground`).toBeGreaterThanOrEqual(CALM.mirrorMin);
    expect(c.mirrorGrid, `${at}: grid lines shift at most ${CALM.lineShift} levels`).toBeLessThanOrEqual(CALM.lineShift);
    expect(c.mirrorFaces, `${at}: body faces shift at most ${CALM.lineShift} levels`).toBeLessThanOrEqual(CALM.lineShift);
    expect(c.mirrorEdges, `${at}: edge lines keep their colour`).toBeLessThanOrEqual(CALM.lineShift);
    expect(c.restEdges, `${at}: the rest image keeps the colour of edge lines`).toBeLessThanOrEqual(CALM.lineShift);
    expect(c.restGrid, `${at}: the rest image keeps the colour of grid lines`).toBeLessThanOrEqual(CALM.lineShift);
  }
  noErrors(app);
});
