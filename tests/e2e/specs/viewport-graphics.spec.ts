// In the real program (demo page ?demo=viewport): parts far from the origin stay steady and pickable, coplanar faces,
// edges, sketches and the grid do not fight over depth, translucent bodies show what lies behind them without popping while
// orbiting, the ground shadow comes and goes with its option and is not rendered again while orbiting, the tone curve keeps the
// theme colours, and the frame time of each graphics option on a body of 500 000 triangles.
// Runs in the Electron program, with WebGPU when available and with the WebGL2 fallback.
import type { Page } from "@playwright/test";
import type { ViewState } from "../../../app/src/viewport/camera.ts";
import type { GraphicsOptions } from "../../../app/src/viewport/graphics.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, hexToRgb, meanColour, pixelAt, type Image, type Rgb } from "../support/png.ts";
import { backendOf, demo, idle, setViewAndProjection, shootHost, type HostShot, type Measurement } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
type V3 = [number, number, number];
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");
const light = getTheme("praezision").tokens.light;
const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);

interface Box {
  id: string;
  min: V3;
  max: V3;
  color?: string;
  opacity?: number;
}

interface GraphicsInfo {
  reversedDepth: boolean;
  ground: { center: number[]; half: number } | null;
  shadowRenders: number;
  renderOrigin: number[];
  pixelRatio: number;
}

interface PickResult {
  ref: { kind: string; bodyId?: string; faceId?: number; edgeId?: number };
  point: V3;
}

/** The demo without its panel, grid, origin, sketches and preview: only bodies. Extra URL parameters go through `extra`. */
async function openPlain(app: AppUnderTest, renderer: Renderer, extra: Record<string, string> = {}, keep: { grid?: boolean; sketches?: boolean } = {}): Promise<void> {
  const { page } = app;
  const q = new URLSearchParams({ demo: "viewport", lang: "en", panel: "0", ...extra });
  if (renderer === "webgl2") q.set("renderer", "webgl2");
  await app.open(`?${q.toString()}`);
  await page.waitForFunction(() => (window as unknown as { __viewportDemo?: unknown }).__viewportDemo !== undefined, undefined, { timeout: 60_000 });
  await page.evaluate((k) => {
    const v = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void } } }).__viewportDemo.viewport;
    v.setGridVisible(k.grid === true);
    v.setOriginVisible(false);
    if (k.sketches !== true) v.setSketches([]);
    v.setPreview(null);
  }, keep);
  await idle(page);
}

const setView = (page: Page, view: ViewState): Promise<ViewState> => setViewAndProjection(page, view);

async function setBoxes(page: Page, boxes: Box[]): Promise<void> {
  await demo<void>(page, "setBoxes", [boxes]);
  await idle(page);
}

async function setGraphics(page: Page, g: Partial<GraphicsOptions>): Promise<void> {
  await demo<void>(page, "viewport.setGraphics", [g]);
  await idle(page);
}

const info = (page: Page) => demo<GraphicsInfo>(page, "graphicsInfo");
const toClient = (page: Page, p: V3) => demo<{ x: number; y: number } | null>(page, "viewport.worldToClient", [p]);

async function pixelOf(page: Page, shot: HostShot, p: V3): Promise<Rgb> {
  const c = await toClient(page, p);
  if (!c) throw new Error(`The point ${p.join(", ")} is not on the screen.`);
  const at = shot.at(c);
  return meanColour(shot.image, at.x, at.y, 1);
}

const corners = (b: { min: V3; max: V3 }): V3[] =>
  Array.from({ length: 8 }, (_, i) => [(i & 1 ? b.max : b.min)[0], (i & 2 ? b.max : b.min)[1], (i & 4 ? b.max : b.min)[2]] as V3);

/** Bounding box (image pixels) of everything inside `rect` that differs from the background by more than `tolerance`. */
function inkBox(img: Image, rect: { x0: number; y0: number; x1: number; y1: number }, background: Rgb, tolerance: number) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = Math.max(0, Math.floor(rect.y0)); y < Math.min(img.height, Math.ceil(rect.y1)); y++) {
    for (let x = Math.max(0, Math.floor(rect.x0)); x < Math.min(img.width, Math.ceil(rect.x1)); x++) {
      if (colourDistance(pixelAt(img, x, y), background) <= tolerance) continue;
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x + 1);
      y1 = Math.max(y1, y + 1);
    }
  }
  return { x0, y0, x1, y1 };
}

function median(colours: Rgb[]): Rgb {
  const channel = (k: 0 | 1 | 2) => colours.map((c) => c[k]).sort((a, b) => a - b)[Math.floor(colours.length / 2)]!;
  return [channel(0), channel(1), channel(2)];
}

for (const renderer of renderers) {
  test(`a small box 500 000 and 5 000 000 mm from the origin stays where the 64-bit projection puts it while orbiting and zooming (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    const notes: string[] = [];
    for (const far of [500_000, 5_000_000]) {
      const box: Box = { id: "tiny", min: [far - 2, -1.5, 0], max: [far + 2, 1.5, 2] };
      await setBoxes(page, [box]);
      let worst = 0;
      for (let i = 0; i < 12; i++) {
        // Small steps: the naive float32 path would make the box jump by the float32 step of the coordinate (1/32 mm, 0.5 mm).
        await setView(page, { target: [far + 0.0007 * i, 0, 1], azimuth: 0.4 + i * 0.013, elevation: 0.45 + i * 0.004, distance: 14 - i * 0.25 });
        const shot = await shootHost(page);
        const pts = await Promise.all(corners(box).map((c) => toClient(page, c)));
        const px = pts.map((p) => shot.at(p!));
        const want = { x0: Math.min(...px.map((p) => p.x)), y0: Math.min(...px.map((p) => p.y)), x1: Math.max(...px.map((p) => p.x)), y1: Math.max(...px.map((p) => p.y)) };
        const margin = 30 * shot.scale;
        const background = pixelAt(shot.image, Math.max(0, want.x0 - margin + 2), Math.max(0, want.y0 - margin + 2));
        const got = inkBox(shot.image, { x0: want.x0 - margin, y0: want.y0 - margin, x1: want.x1 + margin, y1: want.y1 + margin }, background, 24);
        const dev = Math.max(Math.abs(got.x0 - want.x0), Math.abs(got.y0 - want.y0), Math.abs(got.x1 - want.x1), Math.abs(got.y1 - want.y1)) / shot.scale;
        worst = Math.max(worst, dev);
      }
      notes.push(`${far} mm: worst deviation ${worst.toFixed(2)} CSS px over 12 frames`);
      expect(worst, `at ${far} mm the drawn box follows the camera`).toBeLessThan(1.6);
    }
    test.info().annotations.push({ type: `far from the origin (${await backendOf(page)})`, description: notes.join("; ") });
    noErrors(app);
  });

  test(`picking a face and an edge 500 000 and 5 000 000 mm from the origin (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shadedEdges" });
    for (const far of [500_000, 5_000_000]) {
      await setBoxes(page, [{ id: "far", min: [far - 20, -10, 0], max: [far + 20, 10, 10] }]);
      await setView(page, { target: [far, 0, 5], azimuth: 0.35, elevation: 0.5, distance: 90 });
      const top = await toClient(page, [far + 3, 1, 10]);
      const face = await demo<PickResult | null>(page, "viewport.pick", [top!.x, top!.y]);
      expect(face?.ref, `top face at ${far}`).toEqual({ kind: "face", bodyId: "far", faceId: 1 });
      expect(Math.abs(face!.point[0] - (far + 3)), `picked point x at ${far}`).toBeLessThan(0.1);
      expect(Math.abs(face!.point[2] - 10), `picked point z at ${far}`).toBeLessThan(0.05);
      const edgeAt = await toClient(page, [far + 5, -10, 10]);
      const edge = await demo<PickResult | null>(page, "viewport.pick", [edgeAt!.x, edgeAt!.y]);
      expect(edge?.ref, `top front edge at ${far}`).toEqual({ kind: "edge", bodyId: "far", edgeId: 4 });
      const front = await toClient(page, [far - 8, -10, 3]);
      expect((await demo<PickResult | null>(page, "viewport.pick", [front!.x, front!.y]))?.ref, `front face at ${far}`).toEqual({ kind: "face", bodyId: "far", faceId: 2 });
      // A pixel just beside the box hits nothing.
      const beside = await toClient(page, [far + 20, -10, 0]);
      expect(await demo<PickResult | null>(page, "viewport.pick", [beside!.x + 25, beside!.y + 25]), `beside the box at ${far}`).toBeNull();
    }
    noErrors(app);
  });

  test(`coplanar faces, edges and a sketch line on a face do not fight over depth, near and far, in both projections (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openPlain(app, renderer, { bodies: "coplanar", display: "shadedEdges" }, { sketches: true });
    const views: { name: string; view: ViewState }[] = [
      { name: "perspective near", view: { target: [30, 10, 6], azimuth: 0.3, elevation: 0.55, distance: 90 } },
      { name: "perspective far", view: { target: [30, 10, 6], azimuth: 0.3, elevation: 0.55, distance: 500 } },
      { name: "orthographic near", view: { target: [30, 10, 6], azimuth: 0.3, elevation: 0.55, distance: 90, projection: "orthographic" } },
      { name: "orthographic far", view: { target: [30, 10, 6], azimuth: 0.3, elevation: 0.55, distance: 500, projection: "orthographic" } },
    ];
    const xs = [23, 26, 29, 32, 35, 37];
    const notes: string[] = [];
    for (const { name, view } of views) {
      for (const az of [0, 0.17, 0.41]) {
        await setView(page, { ...view, azimuth: view.azimuth + az });
        const shot = await shootHost(page);
        for (const [faceName, at, refA, refB] of [
          ["top", (x: number, s: number): V3 => [x, s, 10], (s: number): V3 => [8, s, 10], (s: number): V3 => [52, s, 10]],
          ["front", (x: number, s: number): V3 => [x, 0, s / 2], (s: number): V3 => [8, 0, s / 2], (s: number): V3 => [52, 0, s / 2]],
        ] as const) {
          const side = [3, 6, 14, 17];
          const a = median(await Promise.all(side.map((s) => pixelOf(page, shot, refA(s)))));
          const b = median(await Promise.all(side.map((s) => pixelOf(page, shot, refB(s)))));
          expect(colourDistance(a, b), `${name}: the two boxes differ in colour on the ${faceName} face`).toBeGreaterThan(20);
          const samples = await Promise.all(xs.flatMap((x) => side.map((s) => pixelOf(page, shot, at(x, s)))));
          const nearerA = samples.filter((c) => colourDistance(c, a) < colourDistance(c, b)).length;
          const minority = Math.min(nearerA, samples.length - nearerA);
          expect(minority, `${name}, azimuth +${az}: the ${faceName} overlap shows one box only`).toBe(0);
          const winner = nearerA > 0 ? a : b;
          const off = Math.max(...samples.map((c) => colourDistance(c, winner)));
          expect(off, `${name}, azimuth +${az}: the ${faceName} overlap is one even colour`).toBeLessThan(12);
          if (faceName === "top") {
            // The edges of the boxes that lie in the other box's face (x = 20 and x = 40) and the sketch line at y = 10.
            const lines: [string, V3[]][] = [
              ["edge x = 20", [3, 6, 14, 17].map((s): V3 => [20, s, 10])],
              ["edge x = 40", [3, 6, 14, 17].map((s): V3 => [40, s, 10])],
              ["sketch line", xs.map((x): V3 => [x, 10, 10])],
            ];
            for (const [lineName, points] of lines) {
              let inked = 0;
              for (const p of points) {
                const c = await toClient(page, p);
                const q = shot.at(c!);
                let best = 0;
                for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) best = Math.max(best, colourDistance(pixelAt(shot.image, q.x + dx, q.y + dy), winner));
                if (best > 30) inked++;
              }
              expect(inked, `${name}, azimuth +${az}: the ${lineName} is drawn over the face everywhere`).toBe(points.length);
            }
          }
          if (az === 0) notes.push(`${name} ${faceName}: ${samples.length} samples, all one box, spread ${off}`);
        }
      }
    }
    test.info().annotations.push({ type: `z-fighting (${await backendOf(page)}, reversed depth ${(await info(page)).reversedDepth})`, description: notes.join("; ") });
    noErrors(app);
  });

  test(`the grid at z = 0 does not show through the bottom face of a body standing on it (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { bodies: "coplanar", display: "shaded" });
    const points: V3[] = [];
    for (const x of [3, 6, 9, 11, 14, 17]) for (const y of [3, 6, 9, 11, 14, 17]) points.push([x, y, 0]);
    for (const view of [
      { target: [20, 10, 0], azimuth: 0.3, elevation: -0.6, distance: 110 },
      { target: [20, 10, 0], azimuth: 0.3, elevation: -0.6, distance: 900 },
      { target: [20, 10, 0], azimuth: 0.3, elevation: -0.6, distance: 110, projection: "orthographic" },
    ] as ViewState[]) {
      await setView(page, view);
      await demo<void>(page, "viewport.setGridVisible", [false]);
      await idle(page);
      const without = await shootHost(page);
      const plain = await Promise.all(points.map((p) => pixelOf(page, without, p)));
      await demo<void>(page, "viewport.setGridVisible", [true]);
      await idle(page);
      const withGrid = await shootHost(page);
      const gridded = await Promise.all(points.map((p) => pixelOf(page, withGrid, p)));
      const worst = Math.max(...plain.map((c, i) => colourDistance(c, gridded[i]!)));
      expect(worst, `distance ${view.distance} ${view.projection ?? "perspective"}: grid hidden behind the face`).toBeLessThanOrEqual(4);
    }
    noErrors(app);
  });

  test(`a translucent body shows the body behind it and does not pop while orbiting (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openPlain(app, renderer, { display: "shadedEdges" });
    // Seen from -X the box (x -40 .. 40) stands in front of the cylinder (x 57 .. 93).
    const view: ViewState = { target: [20, 0, 12], azimuth: -Math.PI / 2, elevation: 0.2, distance: 300 };
    await setView(page, view);
    // The cylinder gets a colour of its own: both bodies have the theme's colour and, lit as they are, a face of the box and the cylinder behind it
    // come out nearly the same grey, so a translucent box over the cylinder would look like the opaque one.
    await page.evaluate(() => {
      const d = (window as unknown as { __viewportDemo: { viewport: { setBodies(b: unknown[]): void }; scene: { bodies: { id: string }[] } } }).__viewportDemo;
      d.viewport.setBodies(d.scene.bodies.map((b) => (b.id === "box" ? b : { ...b, color: "#2f5d8a" })));
    });
    await idle(page);
    const cylinderAt = await toClient(page, [75, 0, 10]);
    const opaqueShot = await shootHost(page);
    const opaque = meanColour(opaqueShot.image, opaqueShot.at(cylinderAt!).x, opaqueShot.at(cylinderAt!).y, 1);
    await demo<void>(page, "viewport.setBodyOpacity", ["box", 0.35]);
    await idle(page);
    expect(await demo<number>(page, "viewport.getBodyOpacity", ["box"])).toBe(0.35);
    const seeShot = await shootHost(page);
    const through = meanColour(seeShot.image, seeShot.at(cylinderAt!).x, seeShot.at(cylinderAt!).y, 1);
    expect(colourDistance(through, opaque), "the box is translucent now").toBeGreaterThan(15);
    // Without the cylinder the same pixel shows the background through the box: the cylinder made the difference.
    await page.evaluate(() => {
      const d = (window as unknown as { __viewportDemo: { viewport: { setBodies(b: unknown[]): void }; scene: { bodies: { id: string }[] } } }).__viewportDemo;
      d.viewport.setBodies(d.scene.bodies.filter((b) => b.id === "box").map((b) => ({ ...b, opacity: 0.35 })));
    });
    await idle(page);
    const aloneShot = await shootHost(page);
    const alone = meanColour(aloneShot.image, aloneShot.at(cylinderAt!).x, aloneShot.at(cylinderAt!).y, 1);
    expect(colourDistance(through, alone), "the cylinder shows through the box").toBeGreaterThan(15);
    // Out-of-range values are brought into 0 .. 1.
    await demo<void>(page, "viewport.setBodyOpacity", ["box", 1.7]);
    expect(await demo<number>(page, "viewport.getBodyOpacity", ["box"])).toBe(1);

    // Both translucent, around the whole circle: a tiny orbit step never changes the picture much (no order flip that pops).
    await page.evaluate(() => {
      const d = (window as unknown as { __viewportDemo: { viewport: { setBodies(b: unknown[]): void }; scene: { bodies: unknown[] } } }).__viewportDemo;
      d.viewport.setBodies(d.scene.bodies.map((b) => ({ ...(b as object), opacity: 0.5 })));
    });
    await idle(page);
    let worstShare = 0;
    for (let i = 0; i < 16; i++) {
      const az = -Math.PI + (i / 16) * Math.PI * 2;
      await setView(page, { ...view, azimuth: az });
      const a = await shootHost(page);
      await setView(page, { ...view, azimuth: az + 0.003 });
      const b = await shootHost(page);
      let changed = 0;
      for (let y = 0; y < a.image.height; y += 2) for (let x = 0; x < a.image.width; x += 2) if (colourDistance(pixelAt(a.image, x, y), pixelAt(b.image, x, y)) > 60) changed++;
      worstShare = Math.max(worstShare, changed / ((a.image.width / 2) * (a.image.height / 2)));
    }
    test.info().annotations.push({ type: `transparency (${await backendOf(page)})`, description: `opaque ${opaque.join(",")}, through ${through.join(",")}, box alone ${alone.join(",")}; worst share of pixels changed by a 0.003 rad step: ${(worstShare * 100).toFixed(3)} %` });
    expect(worstShare, "no popping while orbiting").toBeLessThan(0.004);
    noErrors(app);
  });

  test(`the ground shadow comes and goes with its option and is not rendered again while orbiting (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shaded" });
    // From behind and above: the shadow falls towards the back right (+X, +Y), in front of the box's back face.
    const view: ViewState = { target: [10, 0, 10], azimuth: Math.PI, elevation: 0.55, distance: 260 };
    await setView(page, view);
    expect((await info(page)).ground, "off by default").toBeNull();
    const ground: V3[] = [[-10, 29, 0], [0, 29, 0], [10, 29, 0], [20, 29, 0]];
    const before = await shootHost(page);
    const lit = await Promise.all(ground.map((p) => pixelOf(page, before, p)));
    await setGraphics(page, { groundShadow: true });
    const on = await info(page);
    expect(on.ground, "the ground is placed").not.toBeNull();
    expect(on.ground!.center[2], "just below the lowest point (z = 0)").toBeLessThan(0);
    expect(on.ground!.center[2]).toBeGreaterThan(-0.5);
    expect(on.shadowRenders).toBeGreaterThanOrEqual(1);
    const shadowed = await shootHost(page);
    const dark = await Promise.all(ground.map((p) => pixelOf(page, shadowed, p)));
    const darkening = dark.map((c, i) => (lit[i]![0] + lit[i]![1] + lit[i]![2] - c[0] - c[1] - c[2]) / 3);
    expect(Math.min(...darkening), "the ground is darker in the shadow").toBeGreaterThan(8);
    // Away from the shadow the ground stays the view colour.
    const free = await pixelOf(page, shadowed, [-60, 60, 0]);
    expect(colourDistance(free, hexToRgb(light.viewport)), "no tint outside the shadow").toBeLessThanOrEqual(3);
    const renders = (await info(page)).shadowRenders;
    await demo<Measurement>(page, "measureOrbit", [40, 4]);
    expect((await info(page)).shadowRenders, "orbiting renders no new shadow map").toBe(renders);
    await setGraphics(page, { groundShadow: false });
    expect((await info(page)).ground).toBeNull();
    await setView(page, view);
    const after = await shootHost(page);
    const back = await Promise.all(ground.map((p) => pixelOf(page, after, p)));
    expect(Math.max(...back.map((c, i) => colourDistance(c, lit[i]!))), "switched off, the ground is gone").toBeLessThanOrEqual(3);
    test.info().annotations.push({ type: `ground shadow (${await backendOf(page)})`, description: `darkening ${darkening.map((d) => d.toFixed(0)).join(", ")} levels; ground z ${(on.ground?.center[2] ?? Number.NaN).toFixed(4)} mm` });
    noErrors(app);
  });

  test(`the tone curve and the environment keep the body, line and view colours of the theme (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openPlain(app, renderer, { display: "shadedEdges" });
    const view: ViewState = { target: [0, 0, 10], azimuth: 0.6, elevation: 0.5, distance: 220 };
    await setView(page, view);
    // Top, front, right face of the box, a point on a visible edge, and the view colour.
    const faces: V3[] = [[0, 0, 20], [-10, -25, 10], [40, 0, 10]];
    const measure = async () => {
      const shot = await shootHost(page);
      const colours = await Promise.all(faces.map((p) => pixelOf(page, shot, p)));
      const edgeAt = shot.at((await toClient(page, [0, -25, 20]))!);
      let edge: Rgb = [255, 255, 255];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const c = pixelAt(shot.image, edgeAt.x + dx, edgeAt.y + dy);
        if (c[0] + c[1] + c[2] < edge[0] + edge[1] + edge[2]) edge = c;
      }
      return { colours, edge, background: pixelAt(shot.image, 4, Math.floor(shot.image.height / 2)) };
    };
    const base = await measure();
    await setGraphics(page, { toneMapping: true });
    const toned = await measure();
    await setGraphics(page, { toneMapping: true, environment: true });
    const env = await measure();
    const tonedShift = Math.max(...base.colours.map((c, i) => colourDistance(c, toned.colours[i]!)));
    const envShift = Math.max(...base.colours.map((c, i) => colourDistance(c, env.colours[i]!)));
    test.info().annotations.push({ type: `colours (${await backendOf(page)})`, description: `faces ${base.colours.map((c) => c.join(",")).join(" | ")}; tone curve: largest shift ${tonedShift}; with environment ${env.colours.map((c) => c.join(",")).join(" | ")}, largest shift ${envShift}` });
    expect(tonedShift, "the tone curve leaves the face colours of the theme as they are").toBeLessThanOrEqual(3);
    expect(envShift, "the environment light stays close to the theme's face colours").toBeLessThanOrEqual(8);
    for (const m of [toned, env]) {
      expect(colourDistance(m.background, base.background), "the view colour is untouched").toBeLessThanOrEqual(1);
      expect(colourDistance(m.edge, base.edge), "the edge colour is untouched").toBeLessThanOrEqual(3);
    }
    expect(colourDistance(base.background, hexToRgb(light.viewport))).toBeLessThanOrEqual(1);
    noErrors(app);
  });

  test(`frame time of each graphics option on a body of 500 000 triangles (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openPlain(app, renderer, { heavy: "1", display: "shadedEdges" });
    await setView(page, { target: [0, 0, 20], azimuth: 0.5, elevation: 0.5, distance: 260 });
    const configs: [string, Partial<GraphicsOptions>][] = [
      ["base (all off)", { toneMapping: false, environment: false, groundShadow: false, resolutionScale: 1 }],
      ["tone curve", { toneMapping: true }],
      ["+ ground shadow 1024", { groundShadow: true, shadowMapSize: 1024 }],
      ["+ ground shadow 4096", { shadowMapSize: 4096 }],
      ["+ environment", { environment: true, shadowMapSize: 2048 }],
      ["+ resolution x2", { resolutionScale: 2 }],
    ];
    const results: string[] = [];
    const g = await info(page);
    results.push(`backend ${await backendOf(page)}, reversed depth ${g.reversedDepth}, pixel ratio ${g.pixelRatio}`);
    for (const [name, cfg] of configs) {
      await setGraphics(page, cfg);
      await demo<Measurement>(page, "measureOrbit", [30, 3]);
      const m = await demo<Measurement>(page, "measureOrbit", [180, 3]);
      // Back to back without the screen's refresh limit: what a frame costs (best of three runs of 60 frames).
      const bench: number[] = [];
      for (let r = 0; r < 3; r++) bench.push((await demo<{ msPerFrame: number }>(page, "benchmarkFrames", [60, 3])).msPerFrame);
      results.push(`${name}: screen frames mean ${m.meanMs.toFixed(1)} ms, p95 ${m.p95Ms.toFixed(1)} ms, max ${m.maxMs.toFixed(1)} ms; cost per frame ${Math.min(...bench).toFixed(2)} ms (runs ${bench.map((b) => b.toFixed(2)).join(", ")}); CPU ${m.meanCpuMs.toFixed(2)} ms; pixel ratio ${(await info(page)).pixelRatio}`);
      expect(m.frames).toBeGreaterThan(100);
      expect(m.meanMs, `${name}: usable while orbiting`).toBeLessThan(100);
    }
    for (const r of results) test.info().annotations.push({ type: `frame time (${renderer})`, description: r });
    noErrors(app);
  });
}
