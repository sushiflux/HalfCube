// Edge lines and silhouettes on meshes the engine really makes (tests/fixtures/meshes, written by engine/tests/unit/mesh_fixtures_test.cpp
// from OCCT shapes through meshBody: cylinder, sphere, torus, cone, rounded rectangle, slot, arcs, plate with a hole, fillets). The unit tests
// (tests/unit/viewport/real-mesh-edges.test.ts) check the lines as data; here the pixels are checked, in the real program:
//   - nothing but the expected lines is drawn (no seam, no doubled line, nothing at a pole or a cone tip) and every expected line is drawn,
//   - the lines hold on faces at grazing angles, in the shaded styles, with a see-through body, at rest and while orbiting,
//   - the dashes of a curved outline behind a face run on evenly,
//   - the same in light and dark themes and in every view of the multi-view.
// Runs with WebGPU when available and with the WebGL2 fallback.
import type { Page } from "@playwright/test";
import { MESH_NAMES, loadMesh, type MeshFixture, type MeshName } from "../../fixtures/meshes/meshes.ts";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import { cameraBasis, type ViewState } from "../../../app/src/viewport/camera.ts";
import { graphicsForQuality, type GraphicsQuality } from "../../../app/src/viewport/graphics.ts";
import type { DisplayStyle } from "../../../app/src/viewport/types.ts";
import { defaultContents } from "../../../app/src/viewport/view-layout.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import {
  changedOutside, changedPixels, compareLines, demoTarget, expectedLines, lineMask, paneTarget, projectSegments, silhouetteCandidates, viewerOf, visibleLineContinuity,
  type LineTarget,
} from "../support/edge-lines.ts";
import { pixelAt } from "../support/png.ts";
import { demo, idle, openDemo, setViewAndProjection } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "WebGPU when available" : "WebGL2 forced");
const noErrors = (app: AppUnderTest) => expect(app.errors, "no console errors").toEqual([]);

/** The shapes the WebGL2 fallback and the theme checks run on: seams, a pole, a tip, tangent faces, holes, fillets. */
const SOME: readonly MeshName[] = ["cylinder", "sphere", "cone", "rounded-rectangle", "plate-hole", "box-fillet-all"];

/** From above, from the side, from below, along the axis, and two orthographic ones. The distance is set per shape. */
const VIEWS: readonly Omit<ViewState, "target" | "distance">[] = [
  { azimuth: 0.5, elevation: 0.5 },
  { azimuth: Math.PI / 2, elevation: 0.15 },
  { azimuth: 2.4, elevation: -0.6 },
  { azimuth: 0.3, elevation: 1.5 },
  { azimuth: 1.0, elevation: 0.4, projection: "orthographic" },
  { azimuth: 3.7, elevation: 0.9, projection: "orthographic" },
];
/** Elevations that skim the faces: every face is seen at a grazing angle, which is where a line fights its own face. */
const GRAZING: readonly Omit<ViewState, "target" | "distance">[] = [0.02, 0.05, 0.1, 0.25].map((elevation, i) => ({ azimuth: 0.4 + i * 1.1, elevation }));

function framing(mesh: MeshFixture): { target: [number, number, number]; size: number } {
  const bb = mesh.result.bbox;
  return { target: [(bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2], size: Math.hypot(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) };
}

/** The demo page with nothing but the bodies: no grid, origin, sketches or preview. */
async function openBodies(app: AppUnderTest, options: { renderer?: Renderer; theme?: string; mode?: "light" | "dark" } = {}): Promise<void> {
  await openDemo(app, { panel: false, ...(options.renderer === "webgl2" ? { renderer: "webgl2" as const } : {}), ...(options.theme ? { theme: options.theme } : {}), ...(options.mode ? { mode: options.mode } : {}) });
  await app.page.evaluate(() => {
    const d = (window as unknown as { __viewportDemo: { viewport: { setGridVisible(v: boolean): void; setOriginVisible(v: boolean): void; setSketches(s: unknown[]): void; setPreview(p: null): void } } }).__viewportDemo;
    d.viewport.setGridVisible(false);
    d.viewport.setOriginVisible(false);
    d.viewport.setSketches([]);
    d.viewport.setPreview(null);
  });
  await idle(app.page);
}

async function showBodies(page: Page, bodies: unknown[]): Promise<void> {
  await page.evaluate((b) => (window as unknown as { __viewportDemo: { viewport: { setBodies(x: unknown[]): void } } }).__viewportDemo.viewport.setBodies(b), bodies);
  await idle(page);
}

const setStyle = async (page: Page, style: DisplayStyle): Promise<void> => {
  await demo<void>(page, "viewport.setDisplayStyle", [style]);
  await idle(page);
};

const setView = (page: Page, view: ViewState): Promise<ViewState> => setViewAndProjection(page, view);

for (const renderer of renderers) {
  test(`every line the view draws is an edge or an outline, and every one of them is drawn: real meshes, see-through wireframe (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openBodies(app, { renderer });
    await setStyle(page, "wireframe");
    const target = demoTarget(page);
    let checked = 0, segments = 0;
    for (const name of renderer === "auto" ? MESH_NAMES : SOME) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [mesh.body]);
      for (const [i, v] of VIEWS.entries()) {
        const view = await setView(page, { ...v, target: centre, distance: size * 2.4 });
        const expected = expectedLines(mesh.body, candidates, viewerOf(view));
        const result = await compareLines(target, expected, { complete: true });
        checked++;
        segments += expected.segments.length;
        // Nothing but the expected lines: a few stray pixels at most (the anti-aliased end of a line), never a stroke.
        expect(result.falseInk, `${name}, view ${i}: line pixels where no edge or outline is (${result.where.join(" ")})`).toBeLessThanOrEqual(4);
        expect(result.missing, `${name}, view ${i}: expected lines that are not drawn (${result.missingKinds.join("; ")})`).toBe(0);
        expect(result.ink, `${name}, view ${i}: something is drawn`).toBeGreaterThan(50);
      }
    }
    test.info().annotations.push({ type: `lines (${renderer})`, description: `${checked} views, ${segments} expected segments compared with the pixels` });
    noErrors(app);
  });

  test(`the hidden-line styles draw nothing besides the same lines: real meshes (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(300_000);
    const { page } = app;
    await openBodies(app, { renderer });
    const target = demoTarget(page);
    for (const name of renderer === "auto" ? MESH_NAMES : SOME) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [mesh.body]);
      for (const style of ["wireframeVisible", "wireframeHidden"] as const) {
        await setStyle(page, style);
        for (const [i, v] of VIEWS.slice(0, 3).entries()) {
          const view = await setView(page, { ...v, target: centre, distance: size * 2.4 });
          const result = await compareLines(target, expectedLines(mesh.body, candidates, viewerOf(view)), { complete: false });
          expect(result.falseInk, `${name}, ${style}, view ${i}: line pixels where no edge or outline is (${result.where.join(" ")})`).toBeLessThanOrEqual(4);
        }
      }
    }
    noErrors(app);
  });
}

test("lines hold on their faces: every visible line is drawn along its whole length at grazing angles, opaque and see-through (real meshes)", async ({ app }) => {
  test.setTimeout(600_000);
  const { page } = app;
  await openBodies(app);
  const target = demoTarget(page);
  let tested = 0;
  const cases: { opacity: number; styles: DisplayStyle[]; names: readonly MeshName[] }[] = [
    { opacity: 1, styles: ["shadedEdges", "shadedHidden"], names: MESH_NAMES },
    { opacity: 0.95, styles: ["shadedEdges"], names: SOME },
    { opacity: 0.5, styles: ["shadedEdges"], names: SOME },
    { opacity: 0.1, styles: ["shadedEdges"], names: SOME },
  ];
  for (const c of cases) {
    for (const name of c.names) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [c.opacity < 1 ? { ...mesh.body, opacity: c.opacity } : mesh.body]);
      for (const style of c.styles) {
        await setStyle(page, style);
        for (const [i, v] of [...GRAZING, VIEWS[0]!, VIEWS[5]!].entries()) {
          const view = await setView(page, { ...v, target: centre, distance: size * 2.2 });
          const viewer = viewerOf(view);
          const result = await visibleLineContinuity(target, mesh.body, expectedLines(mesh.body, candidates, viewer), viewer);
          tested += result.tested;
          expect(result.tested, `${name}, ${style}, opacity ${c.opacity}, view ${i}: visible lines were looked at`).toBeGreaterThan(5);
          expect(result.missing, `${name}, ${style}, opacity ${c.opacity}, view ${i}: points on a visible line with no line drawn (${result.where.join("; ")})`).toBe(0);
        }
      }
    }
  }
  test.info().annotations.push({ type: "continuity", description: `${tested} points along visible lines, every one with its line drawn` });
  noErrors(app);
});

test("no flicker: a body at rest draws the same frame twice, and a hair's turn changes lines only (opaque and see-through bodies)", async ({ app }) => {
  test.setTimeout(300_000);
  const { page } = app;
  await openBodies(app);
  const target = demoTarget(page);
  const worst: string[] = [];
  for (const opacity of [1, 0.5, 0.1]) {
    for (const name of SOME) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [opacity < 1 ? { ...mesh.body, opacity } : mesh.body]);
      for (const style of ["shadedEdges", "shadedHidden"] as const) {
        await setStyle(page, style);
        for (const elevation of [0.03, 0.4, 1.2]) {
          const base: ViewState = { target: centre, azimuth: 0.7, elevation, distance: size * 2.2 };
          let view = await setView(page, base);
          const first = await target.capture();
          await new Promise((r) => setTimeout(r, 120));
          const second = await target.capture();
          expect(changedPixels(first.image, second.image, 3), `${name}, ${style}, opacity ${opacity}, elevation ${elevation}: a standing view changes`).toBe(0);
          // Eight steps of 0.002 rad: between two of them the faces and the background may not change, only the lines move.
          let previous = second;
          let previousMask = lineMask(await projectSegments(target, expectedLines(mesh.body, candidates, viewerOf(view)).segments, second), second.image, 5);
          for (let k = 1; k <= 8; k++) {
            view = await setView(page, { ...base, azimuth: base.azimuth + k * 0.002 });
            const shot = await target.capture();
            const mask = lineMask(await projectSegments(target, expectedLines(mesh.body, candidates, viewerOf(view)).segments, shot), shot.image, 5);
            const off = changedOutside(previous.image, shot.image, previousMask, mask, 40);
            if (off > 0) worst.push(`${name} ${style} opacity ${opacity} elevation ${elevation} step ${k}: ${off}`);
            previous = shot;
            previousMask = mask;
          }
        }
      }
    }
  }
  expect(worst, "pixels that changed away from every line").toEqual([]);
  noErrors(app);
});

// The program does not draw with the demo's bare look: ground shadow, environment light, ambient occlusion, tone curve and the smoothed rest
// image are on by default (Hoch), and Maximal draws at twice the resolution. Lines go through the same passes.
for (const quality of ["standard", "high", "maximum"] as const satisfies readonly GraphicsQuality[]) {
  test(`lines hold on real meshes at the graphics level ${quality}: whole along visible lines, nothing missing or extra`, async ({ app }) => {
    test.setTimeout(420_000);
    const { page } = app;
    await openBodies(app);
    await demo<void>(page, "viewport.setGraphics", [graphicsForQuality(quality)]);
    await idle(page);
    const target = demoTarget(page);
    let tested = 0;
    for (const name of ["cylinder", "rounded-rectangle", "sphere", "plate-hole"] as const) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [mesh.body]);
      for (const style of ["shadedEdges", "shadedHidden"] as const) {
        await setStyle(page, style);
        for (const [i, v] of [GRAZING[1]!, GRAZING[3]!, VIEWS[0]!, VIEWS[5]!].entries()) {
          const view = await setView(page, { ...v, target: centre, distance: size * 2.2 });
          const viewer = viewerOf(view);
          const result = await visibleLineContinuity(target, mesh.body, expectedLines(mesh.body, candidates, viewer), viewer);
          tested += result.tested;
          expect(result.missing, `${name}, ${style}, view ${i}: points on a visible line with no line drawn (${result.where.join("; ")})`).toBe(0);
        }
      }
      await setStyle(page, "wireframe");
      for (const [i, v] of VIEWS.slice(0, 3).entries()) {
        const view = await setView(page, { ...v, target: centre, distance: size * 2.4 });
        const result = await compareLines(target, expectedLines(mesh.body, candidates, viewerOf(view)), { complete: true });
        expect(result.falseInk, `${name}, view ${i}: line pixels where no edge or outline is (${result.where.join(" ")})`).toBeLessThanOrEqual(4);
        expect(result.missing, `${name}, view ${i}: expected lines that are not drawn (${result.missingKinds.join("; ")})`).toBe(0);
      }
    }
    test.info().annotations.push({ type: `graphics ${quality}`, description: `${tested} points along visible lines, every one with its line drawn` });
    noErrors(app);
  });
}

for (const [theme, mode] of [["praezision", "dark"], ["graphit", "dark"], ["blaupause", "light"]] as const) {
  test(`lines hold on faces in the theme ${theme}, ${mode}: whole along visible lines on real meshes`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openBodies(app, { theme, mode });
    const target = demoTarget(page);
    for (const name of ["cylinder", "rounded-rectangle", "sphere"] as const) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [mesh.body]);
      for (const style of ["shadedEdges", "shadedHidden"] as const) {
        await setStyle(page, style);
        for (const [i, v] of [GRAZING[1]!, VIEWS[0]!].entries()) {
          const view = await setView(page, { ...v, target: centre, distance: size * 2.2 });
          const viewer = viewerOf(view);
          const result = await visibleLineContinuity(target, mesh.body, expectedLines(mesh.body, candidates, viewer), viewer);
          expect(result.tested, `${name}, ${style}, view ${i}: visible lines were looked at`).toBeGreaterThan(5);
          expect(result.missing, `${name}, ${style}, view ${i}: points on a visible line with no line drawn (${result.where.join("; ")})`).toBe(0);
        }
      }
    }
    noErrors(app);
  });
}

/** The dashes of the outline of a sphere behind a wall: run lengths along its circle, in CSS pixels. */
async function dashRuns(page: Page, name: "sphere" | "sphere-tilted"): Promise<{ dashes: number[]; gaps: number[] }> {
  const mesh = loadMesh(name);
  const centre = name === "sphere" ? [0, 0, 0] : [3, -2, 5];
  const radius = 15;
  // A wall 120 x 120 mm across the view, 10 mm thick, in front of the sphere seen from the front: all of the sphere's outline lies behind it.
  await showBodies(page, [mesh.body, boxBody("wall", [-60, -40, -60], [60, -30, 60])]);
  await setStyle(page, "shadedHidden");
  const view = await setView(page, { target: [centre[0]!, centre[1]!, centre[2]!], azimuth: 0.15, elevation: 0.2, distance: 200, projection: "orthographic" });
  const target = demoTarget(page);
  const shot = await target.capture();
  const basis = cameraBasis(view);
  const rim = [centre[0]! + basis.right[0] * radius, centre[1]! + basis.right[1] * radius, centre[2]! + basis.right[2] * radius];
  const [c, r] = await target.project([centre, rim]);
  const toImage = (p: { x: number; y: number }) => ({ x: (p.x - shot.rect.left) * shot.scale, y: (p.y - shot.rect.top) * shot.scale });
  const middle = toImage(c!), edge = toImage(r!);
  const R = Math.hypot(edge.x - middle.x, edge.y - middle.y);
  const luminance = (x: number, y: number) => {
    const p = pixelAt(shot.image, Math.round(x), Math.round(y));
    return 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2];
  };
  // Walk round the circle in steps of half an image pixel; a step is ink when the darkest pixel next to it is clearly darker than the wall.
  const steps = Math.round((2 * Math.PI * R) / 0.5);
  const runs: { ink: boolean; n: number }[] = [];
  for (let k = 0; k < steps; k++) {
    const a = (k / steps) * 2 * Math.PI;
    const x = middle.x + R * Math.cos(a), y = middle.y + R * Math.sin(a);
    let darkest = 999;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) darkest = Math.min(darkest, luminance(x + dx, y + dy));
    const ink = darkest < 150;
    if (runs.length > 0 && runs[runs.length - 1]!.ink === ink) runs[runs.length - 1]!.n++;
    else runs.push({ ink, n: 1 });
  }
  // The first and the last run are one when they have the same kind (the circle was cut open at angle 0).
  if (runs.length > 2 && runs[0]!.ink === runs[runs.length - 1]!.ink) {
    runs[0]!.n += runs[runs.length - 1]!.n;
    runs.pop();
  }
  const css = (n: number) => (n * 0.5) / shot.scale;
  return { dashes: runs.filter((x) => x.ink).map((x) => css(x.n)), gaps: runs.filter((x) => !x.ink).map((x) => css(x.n)) };
}

for (const [name, renderer] of [["sphere", "auto"], ["sphere-tilted", "auto"], ["sphere", "webgl2"]] as const) {
  test(`the dashes of a curved outline behind a face run on evenly: ${name} (${label(renderer)})`, async ({ app }) => {
    const { page } = app;
    await openBodies(app, { renderer });
    const { dashes, gaps } = await dashRuns(page, name);
    // The pattern is 5 pixels of dash and 4 of gap; the anti-aliased ends make a dash about 6 and a gap about 2 to 3 to the eye. What
    // breaks it up is a dash cut short to a dot or two dashes run together, where the phase of the neighbouring segments did not match.
    const irregular = dashes.filter((d) => d < 3.5 || d > 8).length;
    test.info().annotations.push({ type: `dash runs (${name})`, description: `${dashes.length} dashes, ${irregular} irregular, shortest ${Math.min(...dashes).toFixed(1)}, longest ${Math.max(...dashes).toFixed(1)}, longest gap ${Math.max(...gaps).toFixed(1)} CSS px` });
    expect(dashes.length, "the outline is dashed").toBeGreaterThan(40);
    expect(irregular / dashes.length, `dashes that are dots or merged (of ${dashes.length})`).toBeLessThanOrEqual(0.12);
    noErrors(app);
  });
}

for (const [theme, mode] of [["praezision", "dark"], ["graphit", "light"], ["graphit", "dark"], ["blaupause", "light"]] as const) {
  test(`lines on real meshes in the theme ${theme}, ${mode}: nothing missing, nothing extra`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await openBodies(app, { theme, mode });
    await setStyle(page, "wireframe");
    const target = demoTarget(page);
    for (const name of SOME) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await showBodies(page, [mesh.body]);
      for (const [i, v] of VIEWS.slice(0, 4).entries()) {
        const view = await setView(page, { ...v, target: centre, distance: size * 2.4 });
        const result = await compareLines(target, expectedLines(mesh.body, candidates, viewerOf(view)), { complete: true });
        expect(result.falseInk, `${name}, view ${i}: line pixels where no edge or outline is (${result.where.join(" ")})`).toBeLessThanOrEqual(4);
        expect(result.missing, `${name}, view ${i}: expected lines that are not drawn (${result.missingKinds.join("; ")})`).toBe(0);
      }
    }
    noErrors(app);
  });
}

// --- multi-view: the same lines in every view ---------------------------------------------------------------------------------------

interface Group {
  setBodies(bodies: unknown[]): void;
  setOriginVisible(visible: boolean): void;
  setGridVisible(visible: boolean): void;
  setDisplayStyle(style: string): void;
  setLayoutKind(kind: string): void;
  paneCount(): number;
  paneViewport(slot: number): unknown;
  whenIdle(): Promise<void>;
}
type GroupWindow = { __halfcube: { viewport: Group | null } };
/** The view of the layout of four that is free to turn and has the projection the user chose; the other three are standard views, always orthographic. */
const FREE_SLOT = defaultContents.four.indexOf("perspective");

for (const renderer of renderers) {
  test(`every view of the multi-view shows the same edges and outlines: four views, real meshes (${label(renderer)})`, async ({ app }) => {
    test.setTimeout(240_000);
    const { page } = app;
    await app.open(`?screen=main&lang=en${renderer === "webgl2" ? "&renderer=webgl2" : ""}`);
    await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await page.waitForFunction(() => Boolean((window as unknown as Partial<GroupWindow>).__halfcube?.viewport), undefined, { timeout: 60_000 });
    await page.evaluate(async () => {
      const g = (window as unknown as GroupWindow).__halfcube.viewport!;
      g.setLayoutKind("four");
      g.setOriginVisible(false);
      g.setGridVisible(false);
      await g.whenIdle();
    });
    await expect.poll(() => page.evaluate(() => (window as unknown as GroupWindow).__halfcube.viewport!.paneCount()), { timeout: 30_000 }).toBe(4);
    for (const [name, free] of (["rounded-rectangle", "sphere", "plate-hole"] as const).flatMap((n) => (["orthographic", "perspective"] as const).map((p) => [n, p] as const))) {
      const mesh = loadMesh(name);
      const candidates = silhouetteCandidates(mesh.body);
      const { target: centre, size } = framing(mesh);
      await page.evaluate(async ([b, c, d, p, f]: [unknown, number[], number, string, number]) => {
        const g = (window as unknown as GroupWindow).__halfcube.viewport!;
        g.setBodies([b]);
        g.setDisplayStyle("wireframe");
        // Every view keeps its own direction (three standard views and a free one) and looks at the body from the same distance; the free view in the projection of this round.
        for (let slot = 0; slot < g.paneCount(); slot++) {
          const pane = g.paneViewport(slot) as { getView(): { projection?: string }; setView(v: object, animate: boolean): void; setProjection(p: string, animate: boolean): void };
          if (slot === f) pane.setProjection(p, false);
          pane.setView({ ...pane.getView(), target: c, distance: d }, false);
        }
        await g.whenIdle();
      }, [mesh.body, centre, size * 2.4, free, FREE_SLOT] as [unknown, number[], number, string, number]);
      for (let slot = 0; slot < 4; slot++) {
        const target: LineTarget = paneTarget(page, slot);
        await expect.poll(() => page.evaluate(async (s) => {
          const g = (window as unknown as GroupWindow).__halfcube.viewport!;
          const pane = g.paneViewport(s) as { whenIdle(): Promise<void> } | null;
          await pane?.whenIdle();
          return pane !== null;
        }, slot)).toBe(true);
        const view = await target.view();
        expect(view.projection ?? "perspective", `${name}, view ${slot}: the projection`).toBe(slot === FREE_SLOT ? free : "orthographic");
        const result = await compareLines(target, expectedLines(mesh.body, candidates, viewerOf(view)), { complete: true });
        expect(result.falseInk, `${name}, view ${slot}: line pixels where no edge or outline is (${result.where.join(" ")})`).toBeLessThanOrEqual(4);
        expect(result.missing, `${name}, view ${slot}: expected lines that are not drawn (${result.missingKinds.join("; ")})`).toBe(0);
        expect(result.ink, `${name}, view ${slot}: something is drawn`).toBeGreaterThan(50);
      }
    }
    noErrors(app);
  });
}
