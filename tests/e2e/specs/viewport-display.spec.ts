// Display styles of the 3D view (demo page ?demo=viewport): faces drawn or not, hidden edges dashed behind faces, silhouettes of
// curved faces in both projections and after orbiting, circles tessellated for the zoom, and the frame time on a heavy body.
// Runs in the Electron program, with WebGPU when available and with the WebGL2 fallback.
import type { Page } from "@playwright/test";
import { cameraBasis, type ViewState } from "../../../app/src/viewport/camera.ts";
import { getTheme } from "../../../app/src/theme/themes.ts";
import type { DisplayStyle } from "../../../app/src/viewport/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { colourDistance, hexToRgb, meanColour, pixelAt, type Rgb } from "../support/png.ts";
import { inkAlong, lineKind } from "../support/line-kind.ts";
import { inkWidthAt } from "../support/outline-ink.ts";
import { demo, idle, openDemo, setViewAndProjection, shootHost, type HostShot, type Measurement } from "../support/viewport.ts";

const light = getTheme("praezision").tokens.light;
const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);

type Renderer = "auto" | "webgl2";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");

interface DisplayDemoOptions {
  renderer: Renderer;
  mode?: "light" | "dark";
  /** Keep only the body with this id. */
  only?: string;
  heavy?: boolean;
}

/** The demo with nothing but the bodies: no grid, no origin, no sketches, no preview, no control panel. */
async function openBodies(app: AppUnderTest, o: DisplayDemoOptions): Promise<void> {
  const { page } = app;
  if (o.heavy) {
    const q = new URLSearchParams({ demo: "viewport", lang: "en", heavy: "1", panel: "0" });
    if (o.renderer === "webgl2") q.set("renderer", "webgl2");
    await app.open(`?${q.toString()}`);
    await page.waitForFunction(() => (window as unknown as { __viewportDemo?: unknown }).__viewportDemo !== undefined, undefined, { timeout: 60_000 });
  } else {
    await openDemo(app, { renderer: o.renderer, panel: false, ...(o.mode ? { mode: o.mode } : {}) });
  }
  await page.evaluate((only) => {
    const d = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void; setBodies(b: unknown[]): void }; scene: { bodies: { id: string }[] } } }).__viewportDemo;
    d.viewport.setGridVisible(false);
    d.viewport.setOriginVisible(false);
    d.viewport.setSketches([]);
    d.viewport.setPreview(null);
    if (only) d.viewport.setBodies(d.scene.bodies.filter((b) => b.id === only));
  }, o.only ?? null);
  await idle(page);
}

async function setDisplay(page: Page, style: DisplayStyle): Promise<void> {
  await demo<void>(page, "viewport.setDisplayStyle", [style]);
  await idle(page);
}

/** Sets the view without a transition (the projection included) and waits for the frame. */
const setView = (page: Page, view: ViewState): Promise<ViewState> => setViewAndProjection(page, view);

const toClient = (page: Page, p: [number, number, number]) => demo<{ x: number; y: number }>(page, "viewport.worldToClient", [p]);

/**
 * Ink stretches along a horizontal scan (image pixels) against a reference colour; returns the middle x of each stretch, client px.
 * Two neighbouring pixels are added up: a line about a pixel wide can share its ink between them, whatever the scale of the display.
 */
function inkRunsOnRow(shot: HostShot, clientY: number, x0: number, x1: number, background: Rgb): number[] {
  const y = shot.at({ x: x0, y: clientY }).y;
  const from = shot.at({ x: x0, y: clientY }).x, to = shot.at({ x: x1, y: clientY }).x;
  const runs: number[] = [];
  let start = -1;
  for (let x = from; x <= to; x++) {
    const ink = colourDistance(pixelAt(shot.image, x, y), background) + colourDistance(pixelAt(shot.image, x + 1, y), background) > 40;
    if (ink && start < 0) start = x;
    if (!ink && start >= 0) {
      runs.push(shot.box.x + (start + x) / 2 / shot.scale);
      start = -1;
    }
  }
  if (start >= 0) runs.push(shot.box.x + (start + to) / 2 / shot.scale);
  return runs;
}

// The sample box spans x -40..40, y -25..25, z 0..20. Seen from the front and a little above, its back-bottom edge lies behind the front face.
const boxView: ViewState = { target: [0, 0, 10], azimuth: 0, elevation: 0.35, distance: 190 };

const expectations: Record<DisplayStyle, { faces: boolean; hiddenEdge: "none" | "dashed" | "solid" }> = {
  shaded: { faces: true, hiddenEdge: "none" },
  shadedHidden: { faces: true, hiddenEdge: "dashed" },
  shadedEdges: { faces: true, hiddenEdge: "none" },
  wireframe: { faces: false, hiddenEdge: "solid" },
  wireframeHidden: { faces: false, hiddenEdge: "dashed" },
  wireframeVisible: { faces: false, hiddenEdge: "none" },
};

for (const renderer of renderers) {
  test(`every display style draws faces and hidden edges as its menu entry says (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, { renderer });
    await setView(page, boxView);
    const background = hexToRgb(light.viewport);
    const front = await toClient(page, [0, -25, 10]);
    const a = await toClient(page, [-40, 25, 0]), b = await toClient(page, [40, 25, 0]);
    expect(await demo<DisplayStyle>(page, "viewport.getDisplayStyle"), "start value").toBe("shadedEdges");
    for (const style of Object.keys(expectations) as DisplayStyle[]) {
      await setDisplay(page, style);
      const shot = await shootHost(page);
      const at = shot.at(front);
      const face = meanColour(shot.image, at.x, at.y, 3);
      const want = expectations[style];
      const faceDistance = colourDistance(face, background);
      // Faces drawn: clearly not the background; no faces: the background shows (within the anti-aliasing noise).
      const faces = faceDistance > 20 ? true : faceDistance < 12 ? false : null;
      expect(faces, `${style}: front face (colour distance ${faceDistance} from the background)`).toBe(want.faces);
      const ink = inkAlong(shot, a, b);
      test.info().annotations.push({ type: `${style} (${renderer})`, description: `hidden back-bottom edge: ${(ink.inked * 100).toFixed(0)} % inked, ${ink.runs} stretches` });
      expect(lineKind(ink), `${style}: the back-bottom edge behind the front face`).toBe(want.hiddenEdge);
    }
    noErrors(app);
  });

  test(`switching the display style is instant and uploads nothing (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, { renderer, heavy: true });
    const ms = await page.evaluate(() => {
      const v = (window as unknown as { __viewportDemo: { viewport: { setDisplayStyle(s: string): void } } }).__viewportDemo.viewport;
      const out: number[] = [];
      for (const s of ["shaded", "shadedHidden", "wireframe", "wireframeHidden", "wireframeVisible", "shadedEdges"]) {
        const t0 = performance.now();
        v.setDisplayStyle(s);
        out.push(performance.now() - t0);
      }
      return Math.max(...out);
    });
    test.info().annotations.push({ type: `switch (${renderer})`, description: `slowest setDisplayStyle on 500 000 triangles: ${ms.toFixed(2)} ms` });
    expect(ms).toBeLessThan(5);
    await idle(page);
    noErrors(app);
  });
}

/** Where the outline of the sample cylinder (axis at x 75, y 0, radius 18) lies at height z, seen from this view. */
function tangentPoints(view: ViewState, z: number): [number, number, number][] {
  const c = [75, 0] as const, r = 18;
  const basis = cameraBasis(view);
  let phis: number[];
  if (view.projection === "orthographic") {
    const d = Math.atan2(basis.forward[1], basis.forward[0]);
    phis = [d + Math.PI / 2, d - Math.PI / 2];
  } else {
    const theta = Math.atan2(basis.eye[1] - c[1], basis.eye[0] - c[0]);
    const off = Math.acos(r / Math.hypot(basis.eye[0] - c[0], basis.eye[1] - c[1]));
    phis = [theta + off, theta - off];
  }
  return phis.map((p) => [c[0] + r * Math.cos(p), c[1] + r * Math.sin(p), z]);
}

for (const renderer of renderers) {
  for (const projection of ["perspective", "orthographic"] as const) {
    test(`silhouettes outline the cylinder from every side, ${projection} (${label(renderer)})`, async ({ app }) => {
      const { page } = app;
      await openBodies(app, { renderer, only: "cylinder" });
      await setDisplay(page, "wireframeVisible");
      // Several directions: the outline is computed per frame, so it follows the orbit.
      for (const azimuth of [0, 0.9, 2.4, -1.3]) {
        const view: ViewState = { target: [75, 0, 15], azimuth, elevation: 0.2, distance: 150, ...(projection === "orthographic" ? { projection } : {}) };
        await setView(page, view);
        const shot = await shootHost(page);
        const expected = await Promise.all(tangentPoints(view, 15).map((p) => toClient(page, p)));
        const y = (expected[0]!.y + expected[1]!.y) / 2;
        const xs = expected.map((e) => e.x).sort((p, q) => p - q);
        const span = xs[1]! - xs[0]!;
        const background = pixelAt(shot.image, shot.at({ x: xs[0]! - span * 0.4, y }).x, shot.at({ x: xs[0]! - span * 0.4, y }).y);
        const runs = inkRunsOnRow(shot, y, xs[0]! - span * 0.3, xs[1]! + span * 0.3, background);
        test.info().annotations.push({ type: `azimuth ${azimuth} (${renderer}, ${projection})`, description: `outline expected at ${xs.map((x) => x.toFixed(1)).join(", ")}, drawn at ${runs.map((x) => x.toFixed(1)).join(", ")}` });
        // Without faces and without B-rep edges at mid-height, the two outlines are the only lines on the row.
        expect(runs.length, `azimuth ${azimuth}: two outlines`).toBe(2);
        for (let i = 0; i < 2; i++) expect(Math.abs(runs[i]! - xs[i]!), `azimuth ${azimuth}: outline ${i} in place`).toBeLessThan(4);
      }
      // With shaded faces the outline is drawn too, in the silhouette colour; with "shaded" (no edges) it is not.
      const view: ViewState = { target: [75, 0, 15], azimuth: 0.5, elevation: 0.2, distance: 150, ...(projection === "orthographic" ? { projection } : {}) };
      await setView(page, view);
      const left = (await Promise.all(tangentPoints(view, 15).map((p) => toClient(page, p)))).sort((p, q) => p.x - q.x)[0]!;
      await setDisplay(page, "shaded");
      const plain = await shootHost(page);
      await setDisplay(page, "shadedEdges");
      const outlined = await shootHost(page);
      let changed = 0;
      for (let dy = -20; dy <= 20; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const p = plain.at({ x: left.x + dx, y: left.y + dy });
          if (colourDistance(pixelAt(plain.image, p.x, p.y), pixelAt(outlined.image, p.x, p.y)) > 25) changed++;
        }
      }
      expect(changed, "the outline is drawn over the shaded faces").toBeGreaterThan(20);
      noErrors(app);
    });
  }
}

// The outline is a line of the style's width wherever it is seen from. It is drawn at the depth of the outline, where the body's own faces
// beside it come towards the eye, and from some sides they used to hide the inner half of the line (0.5 to 0.8 of the width). Measured as
// ink: how far the pixels moved from what the view shows without the line towards the line's colour, added up across the line.
const widthAzimuths = [0, 0.3, 0.6, 0.9, 1.2, 2.4, -0.6, -0.9, -1.3];
for (const renderer of renderers) {
  for (const mode of ["light", "dark"] as const) {
    test(`the outline of a curved face is as wide as its line style from every side, ${mode} (${label(renderer)})`, async ({ app }) => {
      test.setTimeout(120_000);
      const { page } = app;
      await openBodies(app, { renderer, only: "cylinder", mode });
      const theme = getTheme("praezision");
      const want = theme.weights.silhouette;
      const colour = hexToRgb(theme.tokens[mode].silhouette);
      const worst: string[] = [];
      for (const projection of ["perspective", "orthographic"] as const) {
        for (const azimuth of widthAzimuths) {
          const base: ViewState = { target: [75, 0, 15], azimuth, elevation: 0.2, distance: 150, ...(projection === "orthographic" ? { projection } : {}) };
          const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
          const aloneWidths: number[][] = [[], []], shadedWidths: number[][] = [[], []];
          // In the orthographic view the outline is exactly upright, so every row of pixels cuts it alike and four samples per pixel can only say
          // 1.00 or 1.25 for a line of 1.1. Measured at places spread over the distance of two samples (a quarter of a pixel), that averages out;
          // in perspective the line leans and its own rows do it.
          for (const shift of projection === "orthographic" ? [0, 1 / 16, 2 / 16, 3 / 16] : [0]) {
            await setView(page, base);
            const { right } = cameraBasis(base);
            const beside = (mm: number): [number, number, number] => [75 + right[0] * mm, right[1] * mm, 15 + right[2] * mm];
            const [from, to] = [await toClient(page, beside(0)), await toClient(page, beside(10))];
            const view: ViewState = { ...base, target: beside((shift * 10) / Math.hypot(to.x - from.x, to.y - from.y)) };
            await setView(page, view);
            // The line alone over faces that only hide (the wireframe that shows visible edges), and over shaded faces against the same view without lines.
            await setDisplay(page, "wireframeVisible");
            const alone = await shootHost(page);
            await setDisplay(page, "shaded");
            const without = await shootHost(page);
            await setDisplay(page, "shadedEdges");
            const shaded = await shootHost(page);
            const low = await Promise.all(tangentPoints(view, 6).map((p) => toClient(page, p)));
            const high = await Promise.all(tangentPoints(view, 24).map((p) => toClient(page, p)));
            for (let side = 0; side < 2; side++) {
              const direction = { x: high[side]!.x - low[side]!.x, y: high[side]!.y - low[side]!.y };
              const rows = Array.from({ length: 7 }, (_, k) => {
                const t = k / 6;
                return { x: low[side]!.x + direction.x * t, y: low[side]!.y + direction.y * t };
              });
              aloneWidths[side]!.push(mean(rows.map((at) => inkWidthAt(alone, at, direction, colour))));
              shadedWidths[side]!.push(mean(rows.map((at) => inkWidthAt(shaded, at, direction, colour, { without }))));
            }
          }
          for (let side = 0; side < 2; side++) {
            const aloneWidth = mean(aloneWidths[side]!), shadedWidth = mean(shadedWidths[side]!);
            worst.push(`${projection} ${azimuth} side ${side}: alone ${aloneWidth.toFixed(2)}, shaded ${shadedWidth.toFixed(2)}`);
            // Line width 1.1 reads 1.06 to 1.17 here; a line that lost its inner half reads 0.5 to 0.8.
            for (const [what, width] of [["over depth-only faces", aloneWidth], ["over shaded faces", shadedWidth]] as const) {
              expect(width, `${projection}, azimuth ${azimuth}, outline ${side}, ${what}: ink width, nominal ${want} px`).toBeGreaterThan(want * 0.85);
              expect(width, `${projection}, azimuth ${azimuth}, outline ${side}, ${what}: ink width, nominal ${want} px`).toBeLessThan(want * 1.2);
            }
          }
        }
      }
      test.info().annotations.push({ type: `outline width (${renderer}, ${mode})`, description: worst.join("; ") });
      noErrors(app);
    });
  }
}

test("circles are tessellated for the zoom: finer when zooming in, unchanged while orbiting", async ({ app }) => {
  const { page } = app;
  await openDemo(app, { panel: false });
  // The demo's "profile" sketch has a circle of radius 15 at x -25 on the plane z = 40. Perspective: zooming in refines.
  const far: ViewState = { target: [-25, 0, 40], azimuth: 0.4, elevation: 0.6, distance: 400 };
  await setView(page, far);
  const p0 = await demo<number | null>(page, "arcLevel", ["profile"]);
  expect(p0).not.toBeNull();
  await setView(page, { ...far, distance: 40 });
  expect((await demo<number | null>(page, "arcLevel", ["profile"]))!, "zooming in refines (perspective)").toBeGreaterThan(p0!);
  // Orthographic (the scale is the same everywhere, so the steps are exact): orbiting keeps the tessellation, zooming in refines,
  // zooming out a little keeps the finer one (no flicker at a boundary), far out it is coarsened again.
  const start: ViewState = { ...far, projection: "orthographic" };
  await setView(page, start);
  const level0 = await demo<number | null>(page, "arcLevel", ["profile"]);
  await setView(page, { ...start, azimuth: 1.6, elevation: 0.9 });
  expect(await demo<number | null>(page, "arcLevel", ["profile"]), "orbiting keeps the tessellation").toBe(level0);
  await setView(page, { ...start, distance: 40 });
  const level1 = await demo<number | null>(page, "arcLevel", ["profile"]);
  expect(level1!, "zooming in refines").toBeGreaterThan(level0!);
  await setView(page, { ...start, distance: 60 });
  expect(await demo<number | null>(page, "arcLevel", ["profile"]), "a small zoom out keeps it").toBe(level1);
  await setView(page, start);
  expect(await demo<number | null>(page, "arcLevel", ["profile"]), "far out it is coarsened").toBeLessThan(level1!);
  test.info().annotations.push({ type: "arc levels", description: `perspective ${p0}; orthographic far ${level0}, near ${level1}` });
  noErrors(app);
});

for (const renderer of renderers) {
  test(`frame time on a body of 500 000 triangles (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(180_000);
    const { page } = app;
    await openBodies(app, { renderer, heavy: true });
    await setView(page, { target: [0, 0, 20], azimuth: 0.5, elevation: 0.5, distance: 260 });
    const uploadMs = await demo<number>(page, "reloadBodiesMs");
    await idle(page);
    const results: string[] = [`bodies handed over (silhouette candidates and upload): ${uploadMs.toFixed(0)} ms`];
    for (const style of ["shaded", "shadedEdges", "wireframeHidden"] as const) {
      await setDisplay(page, style);
      await demo<Measurement>(page, "measureOrbit", [30, 3]);
      const m = await demo<Measurement>(page, "measureOrbit", [180, 3]);
      results.push(`${style}: mean ${m.meanMs.toFixed(1)} ms, p95 ${m.p95Ms.toFixed(1)} ms, max ${m.maxMs.toFixed(1)} ms, CPU per frame ${m.meanCpuMs.toFixed(2)} ms`);
      expect(m.frames).toBeGreaterThan(100);
      expect(m.meanMs, `${style}: usable while orbiting`).toBeLessThan(100);
    }
    for (const r of results) test.info().annotations.push({ type: `frame time (${renderer})`, description: r });
    noErrors(app);
  });
}
