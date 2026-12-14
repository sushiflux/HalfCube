// Shared building blocks of the specs of the extended construction tools (planes, axes and points made from faces, edges, curves, planes and paths, and the
// user coordinate system): the one scene they all work in, clicking a named face, edge, corner or sketch curve of it in the 3D view, driving the dialog,
// and reading what the engine made (the step's answer in the shown model, the step in the document, the rows of the tree and the steps of the timeline).
// Everything builds on block4.ts and block5.ts and runs in the suite's Electron program with the real engine.
import type { Locator, Page } from "@playwright/test";
import { expect } from "./fixtures.ts";
import { clientNow } from "./faces.ts";
import { box, idle, must, openFromMenu, snapshot, type V3 } from "./block4.ts";
import { bodies, FRONT_RIGHT, lookFrom, modelSettled } from "./block5.ts";
import { frameIn } from "./block5-scenes.ts";

export type { V3 };

/** The twelve extended ways: the toolbar id of each (the entry of the group's menu) and the type of the step it makes. */
export const TOOLS = {
  tangent: { id: "constructionPlane-tangent", type: "constructionPlane" },
  tangentAngle: { id: "constructionPlane-tangentAngle", type: "constructionPlane" },
  normalToCurve: { id: "constructionPlane-normalToCurve", type: "constructionPlane" },
  twoLines: { id: "constructionPlane-twoLines", type: "constructionPlane" },
  planeAlongPath: { id: "constructionPlane-alongPath", type: "constructionPlane" },
  normalToFace: { id: "constructionAxis-normalToFace", type: "constructionAxis" },
  twoPlanes: { id: "constructionAxis-twoPlanes", type: "constructionAxis" },
  at: { id: "constructionPoint-at", type: "constructionPoint" },
  twoCurves: { id: "constructionPoint-twoCurves", type: "constructionPoint" },
  threePlanes: { id: "constructionPoint-threePlanes", type: "constructionPoint" },
  curvePlane: { id: "constructionPoint-curvePlane", type: "constructionPoint" },
  pointAlongPath: { id: "constructionPoint-alongPath", type: "constructionPoint" },
} as const;
export type Method = keyof typeof TOOLS;

/** What the engine says a construction step made (StepStatus of the shown model). */
export interface StepAnswer {
  featureId: string;
  state: string;
  problem?: { code: string; message: string; reason?: string; values?: Record<string, number> };
  datum?: { kind: "plane" | "axis" | "point"; origin: { x: number; y: number; z: number }; direction?: { x: number; y: number; z: number }; crossings?: number };
}

export const answers = (page: Page): Promise<StepAnswer[]> =>
  page.evaluate(() => (window as unknown as { __halfcube: { model: { getModelView(): { steps: unknown[] } } } }).__halfcube.model.getModelView().steps as never);

/** The answer of one step, once the shown model has one for it that is neither pending nor old. */
export async function answerOf(page: Page, id: string): Promise<StepAnswer> {
  await modelSettled(page);
  let found: StepAnswer | undefined;
  await expect
    .poll(async () => {
      found = (await answers(page)).find((s) => s.featureId === id);
      return found?.state;
    }, { message: `the engine answered for step ${id}` })
    .toBeDefined();
  return found!;
}

/** The datum of a step that built (plane, axis or point), as plain numbers. */
export async function datumOf(page: Page, id: string): Promise<{ origin: V3; direction: V3 | null; kind: string; crossings?: number }> {
  const a = await answerOf(page, id);
  expect(a.state === "ok" || a.state === "warning", `step ${id}: ${a.state} ${JSON.stringify(a.problem)}`).toBe(true);
  const d = a.datum!;
  return { origin: [d.origin.x, d.origin.y, d.origin.z], direction: d.direction ? [d.direction.x, d.direction.y, d.direction.z] : null, kind: d.kind, ...(d.crossings !== undefined ? { crossings: d.crossings } : {}) };
}

export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const norm = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => {
  const n = norm(a);
  return [a[0] / n, a[1] / n, a[2] / n];
};
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dist = (a: V3, b: V3): number => norm(sub(a, b));

/** A point is where it was expected (mm). */
export function expectAt(actual: V3, expected: V3, what: string, tolerance = 1e-3): void {
  expect(dist(actual, expected), `${what}: ${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`).toBeLessThanOrEqual(tolerance);
}

/** Two directions lie on one line (either way round). */
export function expectParallel(actual: V3 | null, expected: V3, what: string, tolerance = 1e-6): void {
  expect(actual, `${what}: no direction`).not.toBeNull();
  expect(Math.abs(dot(unit(actual!), unit(expected))), `${what}: ${JSON.stringify(actual)} is not along ${JSON.stringify(expected)}`).toBeGreaterThanOrEqual(1 - tolerance);
}

// ---- the scene ----------------------------------------------------------------------------------------------------------------

/**
 * The scene of the extended construction tools (millimetres):
 *   box     40 x 40 x 20 at (0, 40): x -20..20, y 20..60, z 0..20 (faces top, front, right face the start view's camera)
 *   cylinder  diameter 20, height 30 at (50, 40): its rims are circles at z 0 and z 30
 *   sketch  on the top plane at z = 0, in front of the box: a circle of radius 15 around (0, -30), the line `across` through it (x -30..30 at y -30),
 *           the line `upright` through it (y -50..-10 at x 0), the line `apart` that misses it (x -30..30 at y -52)
 */
export interface Scene {
  box: { body: string; feature: string };
  cylinder: { body: string; feature: string };
  sketch: string;
  circle: string;
  across: string;
  upright: string;
  apart: string;
}

export const BOX = { x0: -20, x1: 20, y0: 20, y1: 60, z0: 0, z1: 20 } as const;
export const CYL = { x: 50, y: 40, r: 10, h: 30 } as const;
export const CIRCLE = { x: 0, y: -30, r: 15 } as const;

/** Every corner the camera frames for the scene's pictures and clicks. */
export const SCENE_POINTS: V3[] = [
  [-30, -55, 0],
  [30, -10, 0],
  [-20, 20, 20],
  [20, 60, 20],
  [20, 20, 0],
  [60, 40, 30],
  [40, 40, 0],
];

const idsOf = (r: Record<string, unknown>, key: "circles" | "points" | "lines"): string[] => (r.added as Record<string, string[]>)[key]!;

/** Builds the scene through the program's own commands and waits until the shown model has its bodies. */
export async function buildScene(page: Page, extras: { sketch?: boolean } = {}): Promise<Scene> {
  const b = await box(page, { w: 40, d: 40, h: 20, x: 0, y: 40 });
  const c = await must(page, "cylinder.create", { plane: "xy", diameter: { value: 20, unit: "mm" }, height: { value: 30, unit: "mm" }, centerX: CYL.x, centerY: CYL.y });
  let sketch = "";
  let circle = "";
  let across = "";
  let upright = "";
  let apart = "";
  if (extras.sketch !== false) {
    await must(page, "sketch.create", { plane: "xy" });
    const ci = await must(page, "sketch.circle.add", { center: { x: CIRCLE.x, y: CIRCLE.y }, diameter: `${CIRCLE.r * 2} mm` });
    const l1 = await must(page, "sketch.line.add", { start: { x: -30, y: -30 }, end: { x: 30, y: -30 } });
    const l2 = await must(page, "sketch.line.add", { start: { x: 0, y: -50 }, end: { x: 0, y: -10 } });
    const l3 = await must(page, "sketch.line.add", { start: { x: -30, y: -52 }, end: { x: 30, y: -52 } });
    const fin = await must(page, "sketch.finish", {});
    sketch = fin.sketch as string;
    circle = idsOf(ci, "circles")[0]!;
    across = idsOf(l1, "lines")[0]!;
    upright = idsOf(l2, "lines")[0]!;
    apart = idsOf(l3, "lines")[0]!;
  }
  await expect.poll(async () => (await bodies(page)).length, { message: "both bodies are in the shown model" }).toBe(2);
  await modelSettled(page);
  return { box: b, cylinder: { body: c.body as string, feature: c.feature as string }, sketch, circle, across, upright, apart };
}

/** The camera on the whole scene, in the part of the view the dialog leaves free. */
export async function frameScene(page: Page): Promise<void> {
  await frameIn(page, SCENE_POINTS);
}

// ---- clicking things of the scene in the view -----------------------------------------------------------------------------

/** What the view's pick finds at a page point, with the name of the face, edge or corner. */
export interface Found {
  kind: string;
  body?: string;
  name?: string;
  sketch?: string;
  entity?: number;
  step?: string;
  plane?: string;
}

export async function foundAt(page: Page, at: { x: number; y: number }): Promise<Found | null> {
  return page.evaluate(({ x, y }) => {
    type Ref = { kind: string; bodyId?: string; faceId?: number; edgeId?: number; vertexId?: number; sketchId?: string; entityId?: number; stepId?: string; plane?: string };
    type Body = { id: string; preview: boolean; faces: { name: string }[]; edges: { name: string }[]; vertices?: { name: string }[] };
    const hooks = (window as unknown as { __halfcube: { viewport: { pick(x: number, y: number): { ref: Ref } | null }; model: { getModelView(): { bodies: Body[] } } } }).__halfcube;
    // The click goes to whatever is on top at that point: it must be the 3D view itself, not a panel over it.
    if (!(document.elementFromPoint(x, y) instanceof HTMLCanvasElement)) return { kind: "covered" };
    const hit = hooks.viewport.pick(x, y);
    if (!hit) return null;
    const r = hit.ref;
    const body = hooks.model.getModelView().bodies.find((b) => b.id === r.bodyId && !b.preview);
    const out: Found = { kind: r.kind };
    if (r.bodyId) out.body = r.bodyId;
    if (r.kind === "face" && body) out.name = body.faces[r.faceId!]?.name;
    if (r.kind === "edge" && body) out.name = body.edges[r.edgeId!]?.name;
    if (r.kind === "vertex" && body) out.name = body.vertices?.[r.vertexId!]?.name;
    if (r.sketchId) out.sketch = r.sketchId;
    if (r.entityId !== undefined) out.entity = r.entityId;
    if (r.stepId) out.step = r.stepId;
    if (r.plane) out.plane = r.plane;
    return out;
  }, at);
}

/** A click with the real mouse, then the pointer leaves the view (no hover is left behind). */
async function press(page: Page, at: { x: number; y: number }): Promise<void> {
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** `n` points along the segment a-b, left out the ends (a pick near a corner may name the corner). */
export function along(a: V3, b: V3, n = 7): V3[] {
  const out: V3[] = [];
  for (let i = 1; i <= n; i++) {
    const t = i / (n + 1);
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
  }
  return out;
}

/** A grid of points over the rectangle spanned from `o` by `u` and `v`, inside it (never on its border). */
export function across(o: V3, u: V3, v: V3, n = 4): V3[] {
  const out: V3[] = [];
  for (let i = 1; i <= n; i++) for (let j = 1; j <= n; j++) out.push([o[0] + (u[0] * i + v[0] * j) / (n + 1), o[1] + (u[1] * i + v[1] * j) / (n + 1), o[2] + (u[2] * i + v[2] * j) / (n + 1)]);
  return out;
}

export interface Target {
  kind: Found["kind"];
  body?: string;
  /** The persistent name of the face, edge or corner (a string), or a test for it. */
  name?: string | RegExp;
  sketch?: string;
  /** The number of the sketch curve (the digits of its id: "l3" is 3). */
  entity?: number;
  step?: string;
  plane?: string;
}

const matches = (found: Found | null, want: Target): boolean => {
  if (!found || found.kind !== want.kind) return false;
  if (want.body !== undefined && found.body !== want.body) return false;
  if (want.name !== undefined && !(want.name instanceof RegExp ? want.name.test(found.name ?? "") : found.name === want.name)) return false;
  if (want.sketch !== undefined && found.sketch !== want.sketch) return false;
  if (want.entity !== undefined && found.entity !== want.entity) return false;
  if (want.step !== undefined && found.step !== want.step) return false;
  if (want.plane !== undefined && found.plane !== want.plane) return false;
  return true;
};

/**
 * Clicks the first of the candidate world points where the view's own pick finds `want`, like a user who aims at the thing. The candidates are known
 * places on it; one that another body covers or that the pick does not find as `want` is passed over. Throws (a wrong precondition of the test,
 * not a product failure) when none works.
 */
export async function clickThe(page: Page, want: Target, candidates: readonly V3[]): Promise<V3> {
  const tried: string[] = [];
  for (const p of candidates) {
    const at = await clientNow(page, p);
    const found = await foundAt(page, at);
    if (matches(found, want)) {
      await press(page, at);
      return p;
    }
    tried.push(`${JSON.stringify(p)} -> ${JSON.stringify(found)}`);
  }
  throw new Error(`no candidate is a pick of ${JSON.stringify(want)}:\n${tried.join("\n")}`);
}

/** The number of the sketch curve with this id ("l3": 3). */
export const entityNumber = (id: string): number => Number(id.slice(1));

/** Targets of the scene's things by their persistent names (the box and the cylinder come from the program's commands). */
export const edgeOf = (s: Scene, name: string) => ({ kind: "edge", body: s.box.body, name: `${s.box.feature}:edge:${name}` }) as const;
export const faceOf = (s: Scene, name: string) => ({ kind: "face", body: s.box.body, name: `${s.box.feature}:${name}` }) as const;
export const vertexOf = (s: Scene, name: string) => ({ kind: "vertex", body: s.box.body, name: `${s.box.feature}:vertex:${name}` }) as const;
export const curveOf = (s: Scene, id: string) => ({ kind: "sketch", sketch: s.sketch, entity: entityNumber(id) }) as const;
export const sideOf = (s: Scene) => ({ kind: "face", body: s.cylinder.body, name: `${s.cylinder.feature}:side` }) as const;
export const rimOf = (s: Scene) => ({ kind: "edge", body: s.cylinder.body, name: `${s.cylinder.feature}:edge:rim+` }) as const;

// ---- the faces, edges and corners of the scene ----------------------------------------------------------------------------

const B = BOX;
export const boxFace = {
  top: () => across([B.x0, B.y0, B.z1], [B.x1 - B.x0, 0, 0], [0, B.y1 - B.y0, 0]),
  front: () => across([B.x0, B.y0, B.z0], [B.x1 - B.x0, 0, 0], [0, 0, B.z1 - B.z0]),
  right: () => across([B.x1, B.y0, B.z0], [0, B.y1 - B.y0, 0], [0, 0, B.z1 - B.z0]),
};
export const boxEdge = {
  topFront: () => along([B.x0, B.y0, B.z1], [B.x1, B.y0, B.z1]),
  topLeft: () => along([B.x0, B.y0, B.z1], [B.x0, B.y1, B.z1]),
  topRight: () => along([B.x1, B.y0, B.z1], [B.x1, B.y1, B.z1]),
  frontRight: () => along([B.x1, B.y0, B.z0], [B.x1, B.y0, B.z1]),
};
export const boxVertex = {
  topFrontLeft: [B.x0, B.y0, B.z1] as V3,
  topFrontRight: [B.x1, B.y0, B.z1] as V3,
  bottomFrontRight: [B.x1, B.y0, B.z0] as V3,
};

/** Points on the cylinder's side that face the camera. */
export function cylinderSide(): V3[] {
  const out: V3[] = [];
  for (const a of [-110, -90, -70, -50, -30]) for (const z of [8, 15, 22]) out.push([CYL.x + CYL.r * Math.cos((a * Math.PI) / 180), CYL.y + CYL.r * Math.sin((a * Math.PI) / 180), z]);
  return out;
}
/** Points on the top rim of the cylinder (the circle at z = 30) that face the camera. */
export function cylinderRim(): V3[] {
  const out: V3[] = [];
  for (const a of [-110, -90, -70, -50, -30, -130, -10]) out.push([CYL.x + CYL.r * Math.cos((a * Math.PI) / 180), CYL.y + CYL.r * Math.sin((a * Math.PI) / 180), CYL.h]);
  return out;
}
/** Points on a sketch circle, a line of the scene. */
export const circlePoints = (): V3[] => [-150, -120, -60, -30, 30, 60, 120, 150, 90, -90].map((a) => [CIRCLE.x + CIRCLE.r * Math.cos((a * Math.PI) / 180), CIRCLE.y + CIRCLE.r * Math.sin((a * Math.PI) / 180), 0] as V3);
export const acrossPoints = (): V3[] => along([-30, -30, 0], [30, -30, 0], 11).filter((p) => Math.abs(Math.abs(p[0]) - CIRCLE.r) > 4);
export const uprightPoints = (): V3[] => along([0, -50, 0], [0, -10, 0], 11).filter((p) => Math.abs(Math.abs(p[1] + 30) - CIRCLE.r) > 3 && Math.abs(p[1] + 30) > 3);
export const apartPoints = (): V3[] => along([-30, -52, 0], [30, -52, 0], 9);

// ---- the dialog ---------------------------------------------------------------------------------------------------------------

export const dialog = (page: Page): Locator => page.getByTestId("construction-dialog");
export const field = (page: Page, key: string): Locator => page.getByTestId(`construction-${key}`);

/** Starts a tool from the group's menu and waits for its dialog. */
export async function startTool(page: Page, method: Method): Promise<void> {
  await openFromMenu(page, "construct", TOOLS[method].id);
  await expect(dialog(page)).toBeVisible();
}

/** Waits until the dialog's preview has been answered and OK is possible. */
export async function readyToConfirm(page: Page): Promise<void> {
  await idle(page);
  await expect(page.getByTestId("construction-ok")).toBeEnabled({ timeout: 30_000 });
}

/** OK: the dialog closes and the step is new in the timeline; returns its id. */
export async function confirm(page: Page): Promise<string> {
  const before = new Set((await snapshot(page)).timeline.map((f) => f.id as string));
  await readyToConfirm(page);
  await page.getByTestId("construction-ok").click();
  await expect(dialog(page)).toHaveCount(0);
  let id = "";
  await expect
    .poll(async () => {
      const added = (await snapshot(page)).timeline.filter((f) => !before.has(f.id as string));
      id = (added[added.length - 1]?.id as string | undefined) ?? "";
      return added.length;
    })
    .toBeGreaterThan(0);
  await modelSettled(page);
  return id;
}

/** A step of the document by its id. */
export async function stepOf(page: Page, id: string): Promise<Record<string, unknown>> {
  const found = (await snapshot(page)).timeline.find((f) => f.id === id);
  if (!found) throw new Error(`no step ${id}`);
  return found;
}

/** The frame of a coordinate system step as the engine answered it (origin, X, Y, Z). */
export async function frameOf(page: Page, id: string): Promise<{ origin: V3; x: V3; y: V3; z: V3 }> {
  await modelSettled(page);
  const f = await page.evaluate(
    (step) =>
      (window as unknown as { __halfcube: { model: { getModelView(): { steps: { featureId: string; frame?: { origin: Record<string, number>; u: Record<string, number>; v: Record<string, number>; normal: Record<string, number> } }[] } } } }).__halfcube.model
        .getModelView()
        .steps.find((s) => s.featureId === step)?.frame,
    id,
  );
  if (!f) throw new Error(`step ${id} has no frame`);
  const v = (o: Record<string, number>): V3 => [o.x!, o.y!, o.z!];
  return { origin: v(f.origin), x: v(f.u), y: v(f.v), z: v(f.normal) };
}

export { FRONT_RIGHT, lookFrom, modelSettled };

// ---- the coordinate system ------------------------------------------------------------------------------------------------------

export const csDialog = (page: Page): Locator => page.getByTestId("coordinate-system-dialog");
export const csField = (page: Page, key: string): Locator => page.getByTestId(`coordinate-system-${key}`);

/** Starts the coordinate system tool from the group's menu and waits for its dialog. */
export async function startSystem(page: Page): Promise<void> {
  await openFromMenu(page, "construct", "coordinateSystem");
  await expect(csDialog(page)).toBeVisible();
}

/** OK of the coordinate system dialog; returns the id of the new step. */
export async function confirmSystem(page: Page): Promise<string> {
  const before = new Set((await snapshot(page)).timeline.map((f) => f.id as string));
  await idle(page);
  await expect(page.getByTestId("coordinate-system-ok")).toBeEnabled({ timeout: 30_000 });
  await page.getByTestId("coordinate-system-ok").click();
  await expect(csDialog(page)).toHaveCount(0);
  let id = "";
  await expect
    .poll(async () => {
      const added = (await snapshot(page)).timeline.filter((f) => !before.has(f.id as string));
      id = (added[added.length - 1]?.id as string | undefined) ?? "";
      return added.length;
    })
    .toBeGreaterThan(0);
  await modelSettled(page);
  return id;
}

/**
 * The scene's coordinate system as a user makes it: origin at the centre of the cylinder's top rim, X along the box's top front edge, the second
 * axis (Y) along the box's top left edge. Its frame: origin (50, 40, 30), X, Y and Z the world's axes (the direction of an edge is the engine's choice).
 */
export async function makeSystem(page: Page, scene: Scene): Promise<string> {
  await startSystem(page);
  await frameScene(page);
  await clickThe(page, rimOf(scene), cylinderRim());
  await clickThe(page, edgeOf(scene, "top-front"), boxEdge.topFront());
  await clickThe(page, edgeOf(scene, "top-left"), boxEdge.topLeft());
  for (const key of ["origin", "xAxis", "secondAxis"]) await expect(csField(page, key), key).toHaveAttribute("data-chosen", "true");
  return confirmSystem(page);
}

/**
 * The camera on the whole scene in the part of the 3D view the open dialog leaves free: the view's canvas without the dialog and without the bars and
 * controls drawn over its edges (a window of any width, the narrowest included).
 */
export async function frameFree(page: Page, points: readonly V3[] = SCENE_POINTS): Promise<void> {
  const area = await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const dialog = document.querySelector('[data-testid$="-dialog"][data-testid^="construction"],[data-testid="coordinate-system-dialog"],[data-testid="curve3d-dialog"]');
    if (!canvas) throw new Error("no 3D view");
    const c = canvas.getBoundingClientRect();
    const d = dialog?.getBoundingClientRect();
    return { c: { x0: c.left, x1: c.right, y0: c.top, y1: c.bottom }, d: d ? { x0: d.left, x1: d.right } : null };
  });
  const margin = 40;
  let { x0, x1 } = area.c;
  if (area.d) {
    // The dialog stands at one side: the free part is the other one.
    if (area.d.x0 > (area.c.x0 + area.c.x1) / 2) x1 = Math.min(x1, area.d.x0 - margin);
    else x0 = Math.max(x0, area.d.x1 + margin);
  }
  await frameIn(page, points, { x0: x0 + margin, x1: x1 - margin, y0: area.c.y0 + 90, y1: area.c.y1 - 70 });
}
