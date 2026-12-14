// The 3D curve against the real engine in the suite's Electron program, each kind made in its dialog with the mouse where a user would:
//   intersection  the side of a cylinder and the top of a box it stands in: a half circle on the top
//   projection    a line of an upright sketch laid onto the cylinder along the sketch's normal: both sides are hit, two parts
//   edges         two edges of the box in the order clicked: one curve of their lengths
//   points        three corners of the box: one smooth curve through them, closed on demand
//   along         a pipe whose path is a 3D curve clicked in the view; Undo, the browser folder "3D curves" with its eye, the timeline
// The scene: the box 40 x 40 x 20 (x -20..20, y 20..60, z 0..20) and a cylinder of radius 10 and height 30 around (20, 40), half in the box.
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../support/fixtures.ts";
import { box, must, openFromMenu, openMain, snapshot } from "../support/block4.ts";
import { bodies, modelSettled } from "../support/block5.ts";
import { answers, along, clickThe, frameFree, type V3 } from "../support/construction-more.ts";

const CYL = { x: 20, y: 40, r: 10, h: 30 } as const;
const POINTS: V3[] = [
  [-20, 20, 0],
  [20, 60, 20],
  [30, 30, 30],
  [-20, 0, 25],
  [30, 0, 25],
];

interface CurveAnswer {
  featureId: string;
  state: string;
  problem?: { code: string; reason?: string };
  curve?: { pieces: { name: string; points: { x: number; y: number; z: number }[] }[]; chains: number; closed: boolean; length: number };
}

interface Scene {
  box: { body: string; feature: string };
  cylinder: { body: string; feature: string };
}

async function buildScene(page: Page, withSketch = false): Promise<Scene & { sketch?: string; line?: string }> {
  const b = await box(page, { w: 40, d: 40, h: 20, x: 0, y: 40 });
  const c = await must(page, "cylinder.create", { plane: "xy", diameter: { value: 2 * CYL.r, unit: "mm" }, height: { value: CYL.h, unit: "mm" }, centerX: CYL.x, centerY: CYL.y });
  let sketch: string | undefined;
  let line: string | undefined;
  if (withSketch) {
    // An upright sketch on XZ (its x is the world's x, its y the world's z): one line at height 25 across the cylinder, in front of everything.
    await must(page, "sketch.create", { plane: "xz" });
    const l = await must(page, "sketch.line.add", { start: { x: 14, y: 25 }, end: { x: 26, y: 25 } });
    sketch = (await must(page, "sketch.finish", {})).sketch as string;
    line = (l.added as { lines: string[] }).lines[0];
  }
  await expect.poll(async () => (await bodies(page)).length, { message: "both bodies are in the shown model" }).toBe(2);
  await modelSettled(page);
  return { box: b, cylinder: { body: c.body as string, feature: c.feature as string }, ...(sketch ? { sketch, line: line! } : {}) };
}

const dialog = (page: Page): Locator => page.getByTestId("curve3d-dialog");
const field = (page: Page, key: string): Locator => page.getByTestId(`curve3d-${key}`);

async function startCurve(page: Page): Promise<void> {
  // The tool is an entry of the menu of the group "Konstruktion" (the row has no room for a button of its own).
  await openFromMenu(page, "construct", "curve3d");
  await expect(dialog(page)).toBeVisible();
  await frameFree(page, POINTS);
}

/** OK of the dialog; the id of the new step. */
async function confirmCurve(page: Page): Promise<string> {
  const before = new Set((await snapshot(page)).timeline.map((f) => f.id as string));
  await expect(page.getByTestId("curve3d-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("curve3d-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  let id = "";
  await expect
    .poll(async () => {
      const added = (await snapshot(page)).timeline.filter((f) => !before.has(f.id as string));
      id = (added.at(-1)?.id as string | undefined) ?? "";
      return added.length;
    })
    .toBeGreaterThan(0);
  await modelSettled(page);
  return id;
}

async function curveOf(page: Page, id: string): Promise<NonNullable<CurveAnswer["curve"]>> {
  let found: CurveAnswer | undefined;
  await expect
    .poll(async () => {
      found = ((await answers(page)) as unknown as CurveAnswer[]).find((s) => s.featureId === id);
      return found?.state;
    })
    .toBe("ok");
  expect(found?.curve, JSON.stringify(found)).toBeDefined();
  return found!.curve!;
}

const sideFace = (s: Scene) => ({ kind: "face", body: s.cylinder.body }) as const;
const boxFace = (s: Scene) => ({ kind: "face", body: s.box.body }) as const;
/** Points on the cylinder's side above the box (z 22..28), on the side towards the camera. */
const sidePoints = (): V3[] => [-60, -40, -20, -80, 0].flatMap((a) => [24, 27].map((z) => [CYL.x + CYL.r * Math.cos((a * Math.PI) / 180), CYL.y + CYL.r * Math.sin((a * Math.PI) / 180), z] as V3));
/** Points on the box top away from the cylinder. */
const topPoints = (): V3[] => [[-10, 30, 20], [-12, 50, 20], [0, 25, 20], [-15, 40, 20]];
const edge = (s: Scene, name: string) => ({ kind: "edge", body: s.box.body, name: `${s.box.feature}:edge:${name}` }) as const;
const vertex = (s: Scene, name: string) => ({ kind: "vertex", body: s.box.body, name: `${s.box.feature}:vertex:${name}` }) as const;

test("an intersection curve from two clicks: the cylinder side and the box top meet in a half circle; the dialog, the tree, the timeline, Undo", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page);
  await startCurve(page);
  // The kind bar starts on Intersection; OK waits for both faces; the second says "None yet" until the first is chosen.
  await expect(page.getByTestId("curve3d-kind-intersection")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("curve3d-ok")).toBeDisabled();
  await expect(field(page, "second")).toContainText("None yet");
  await expect(page.getByTestId("curve3d-hint")).toHaveText("The curve lies where the two cut each other. Faces or whole bodies are possible.");
  await clickThe(page, sideFace(scene), sidePoints());
  await expect(field(page, "first")).toHaveAttribute("data-chosen", "true");
  await expect(field(page, "second")).toHaveAttribute("data-active", "true");
  await clickThe(page, boxFace(scene), topPoints());
  await expect(field(page, "second")).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("status-selection")).toContainText("(preview) · OK creates it · Esc cancels");
  const id = await confirmCurve(page);

  const curve = await curveOf(page, id);
  expect(curve.chains).toBe(1);
  expect(curve.closed).toBe(false);
  expect(curve.length).toBeCloseTo(Math.PI * CYL.r, 3);
  for (const p of curve.pieces.flatMap((q) => q.points)) {
    expect(p.z).toBeCloseTo(20, 6);
    expect(Math.hypot(p.x - CYL.x, p.y - CYL.y)).toBeCloseTo(CYL.r, 3);
  }
  const doc = await snapshot(page);
  expect(doc.timeline.at(-1)).toMatchObject({ type: "curve3d", name: "Intersection curve 1", definition: { kind: "intersection" } });

  // The browser folder "3D curves" holds it with its eye; the timeline shows the step.
  const folder = page.getByTestId("tree-row-folder:curves3d");
  await expect(folder).toBeVisible();
  await expect(page.getByTestId(`tree-row-datum:${id}`)).toBeVisible();
  await expect(page.getByTestId(`timeline-step-${id}`)).toHaveAttribute("data-state", "ok");

  await page.getByTestId("undo").click();
  await expect(page.getByTestId(`timeline-step-${id}`)).toHaveCount(0);
  await expect(folder).toHaveCount(0);
  await page.getByTestId("redo").click();
  await expect(page.getByTestId(`timeline-step-${id}`)).toBeVisible();
  expect(app.errors).toEqual([]);
});

test("a projection: a line of an upright sketch laid onto the cylinder along the sketch's normal hits both sides", async ({ app }) => {
  test.setTimeout(150_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page, true);
  await startCurve(page);
  await page.getByTestId("curve3d-kind-projection").click();
  await expect(page.getByTestId("curve3d-direction-sketch")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("curve3d-hint")).toHaveText("The curve follows the face. If the sketch or the face changes, it follows.");
  await clickThe(page, { kind: "sketch", sketch: scene.sketch!, entity: Number(scene.line!.slice(1)) }, along([14, 0, 25], [26, 0, 25], 9));
  await expect(field(page, "curves")).toHaveAttribute("data-chosen", "true");
  await clickThe(page, sideFace(scene), sidePoints());
  await expect(field(page, "faces")).toHaveAttribute("data-chosen", "true");
  const id = await confirmCurve(page);
  const curve = await curveOf(page, id);
  expect(curve.chains).toBe(2);
  for (const p of curve.pieces.flatMap((q) => q.points)) {
    expect(p.z).toBeCloseTo(25, 4);
    expect(Math.hypot(p.x - CYL.x, p.y - CYL.y)).toBeCloseTo(CYL.r, 3);
  }
  expect((await snapshot(page)).timeline.at(-1)).toMatchObject({ name: "Projection 1", definition: { kind: "projection", direction: "sketch" } });
  expect(app.errors).toEqual([]);
});

test("an edge chain from two box edges in the order clicked, and a curve through three corners, open and closed", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page);

  await startCurve(page);
  await page.getByTestId("curve3d-kind-edges").click();
  await expect(field(page, "edges")).toContainText("No edge chosen");
  await clickThe(page, edge(scene, "top-front"), along([-20, 20, 20], [20, 20, 20]));
  await clickThe(page, edge(scene, "top-left"), along([-20, 20, 20], [-20, 60, 20]));
  const chain = await confirmCurve(page);
  const c = await curveOf(page, chain);
  expect(c.chains).toBe(1);
  expect(c.length).toBeCloseTo(80, 6);
  expect(c.pieces.map((p) => p.name)).toEqual([`${chain}:e:${scene.box.feature}:edge:top-front`, `${chain}:e:${scene.box.feature}:edge:top-left`]);

  await startCurve(page);
  await page.getByTestId("curve3d-kind-points").click();
  await clickThe(page, vertex(scene, "top-front-left"), [[-20, 20, 20]]);
  await clickThe(page, vertex(scene, "top-front-right"), [[20, 20, 20]]);
  await clickThe(page, vertex(scene, "bottom-front-left"), [[-20, 20, 0]]);
  await expect(field(page, "points")).toContainText("3");
  await page.getByTestId("curve3d-closed").click();
  const through = await confirmCurve(page);
  const t = await curveOf(page, through);
  expect(t.closed).toBe(true);
  expect(t.chains).toBe(1);
  expect((await snapshot(page)).timeline.at(-1)).toMatchObject({ name: "Space curve 2", definition: { kind: "points", closed: true } });
  expect(app.errors).toEqual([]);
});

test("a pipe along a 3D curve clicked in the view: the curve is its path, taken whole", async ({ app }) => {
  test.setTimeout(180_000);
  const page = await openMain(app, "en");
  const scene = await buildScene(page);
  await startCurve(page);
  // One straight edge: the pipe has no corner to turn.
  await page.getByTestId("curve3d-kind-edges").click();
  await clickThe(page, edge(scene, "top-front"), along([-20, 20, 20], [20, 20, 20]));
  const curve = await confirmCurve(page);

  await page.getByTestId("toolgroup-create-menu").click();
  await page.getByTestId("toolmenu-pipe").click();
  await expect(page.getByTestId("pipe-dialog")).toBeVisible();
  // The curve is picked where it runs (half way along its first edge), as a construction item of its step.
  await clickThe(page, { kind: "construction", step: curve }, along([-20, 20, 20], [20, 20, 20], 9));
  await expect(page.getByTestId("pipe-path")).toHaveAttribute("data-chosen", "true");
  await expect(page.getByTestId("pipe-path")).toContainText("Edge curve 1");
  await expect(page.getByTestId("pipe-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("pipe-ok").click();
  await expect(page.getByTestId("pipe-dialog")).toHaveCount(0);
  await modelSettled(page);
  const pipe = (await snapshot(page)).timeline.at(-1) as { id: string; type: string; path: unknown[] };
  expect(pipe.type).toBe("pipe");
  expect(pipe.path).toEqual([{ kind: "curve3d", step: curve }]);
  const state = ((await answers(page)) as unknown as CurveAnswer[]).find((s) => s.featureId === pipe.id);
  expect(state?.state, JSON.stringify(state)).toBe("ok");
  expect(app.errors).toEqual([]);
});
