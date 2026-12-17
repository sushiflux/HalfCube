// A document with two components whose steps stand mixed in the timeline, and what the specs of components ask the window for. The steps of one component are
// hidden from the timeline while the other one is active, so whatever counts places, moves a step or names a failure has to look past them.
import type { Page } from "@playwright/test";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { expect } from "./fixtures.ts";
import { boxOn, documentWith } from "./inspect.ts";

type V3 = [number, number, number];
const mm = (value: number) => ({ value, unit: "mm" as const });

/** A free rectangle (no constraints) with its corner at (x, y); its elements are numbered from `n` on, its area is the four lines. */
export function rectangleSketch(n: number, x: number, y: number, w: number, h: number) {
  const corners = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] as const;
  return {
    points: corners.map(([px, py], i) => ({ id: `p${n + i}`, x: px, y: py })),
    lines: corners.map((_, i) => ({ id: `l${n + 4 + i}`, p1: `p${n + i}`, p2: `p${n + ((i + 1) % 4)}`, construction: false })),
    circles: [],
    constraints: [],
  };
}
export const regionOf = (n: number): string => [4, 5, 6, 7].map((i) => `l${n + i}`).join(",");

const sketchStep = (id: string, name: string, component: string, n: number, at: [number, number, number, number], plane: unknown, visible: boolean) => ({
  id, type: "sketch", name, component, visible, plane, sketch: rectangleSketch(n, ...at),
});
const extrudeStep = (id: string, name: string, component: string, sketch: string, region: string, distance: number, body: string) => ({
  id, type: "extrude", name, component, profile: { sketch, region }, extent: "oneSide", distance: mm(distance), operation: "newBody", body,
});
const XY = { kind: "originPlane", plane: "xy" };

/** The steps of each component of mixedDocument, in timeline order. */
export const BRACKET = ["f1", "f3", "f6", "f7", "f8"] as const;
export const LID = ["f2", "f4", "f5"] as const;

export interface MixedOptions {
  /** The eyes of the sketches (default: closed, as after an extrusion). */
  eyes?: boolean;
  /** The lid's extrusion names an area its sketch does not have: the engine fails the step. */
  lidFails?: boolean;
}

/**
 * "Device" with "Bracket" (c1) and "Lid" (c2):
 *   f1 Sketch1 c1, f2 Sketch2 c2, f3 Extrusion1 c1 (b1, 40 x 25 x 10 at the origin), f4 Extrusion2 c2 (b2, 30 x 30 x 20 at x 80), f5 Plane1 c2 (z = 35, eye open),
 *   f6 Sketch3 c1 on Plane1, f7 Extrusion3 c1 (b3, 20 x 20 x 5 at y 50, on z = 35), f8 Block c1 (b4, 10 x 10 x 10 at x -30).
 */
export function mixedDocument({ eyes = false, lidFails = false }: MixedOptions = {}): HalfCubeDocument {
  const timeline = [
    sketchStep("f1", "Sketch1", "c1", 100, [0, 0, 40, 25], XY, eyes),
    sketchStep("f2", "Sketch2", "c2", 200, [80, 0, 30, 30], XY, eyes),
    extrudeStep("f3", "Extrusion1", "c1", "f1", regionOf(100), 10, "b1"),
    extrudeStep("f4", "Extrusion2", "c2", "f2", lidFails ? "l901,l902,l903" : regionOf(200), 20, "b2"),
    { id: "f5", type: "constructionPlane", name: "Plane1", component: "c2", visible: true, definition: { kind: "offset", plane: XY, distance: mm(35) } },
    sketchStep("f6", "Sketch3", "c1", 300, [0, 50, 20, 20], { kind: "construction", step: "f5", up: { x: 0, y: 1, z: 0 } }, eyes),
    extrudeStep("f7", "Extrusion3", "c1", "f6", regionOf(300), 5, "b3"),
    { ...boxOn("f8", "Block", [-30, 0], [10, 10, 10], { body: "b4" }), component: "c1" },
  ];
  const doc = documentWith(timeline, []);
  const body = (id: string, name: string, createdBy: string) => ({ id, name, createdBy, visible: true });
  return {
    ...doc,
    components: [
      { ...doc.components[0]!, name: "Device", bodies: [] },
      { id: "c1", name: "Bracket", color: 0, bodies: [body("b1", "Foot", "f3"), body("b3", "Arm", "f7"), body("b4", "Block", "f8")] },
      { id: "c2", name: "Lid", color: 4, bodies: [body("b2", "Cover", "f4")] },
    ],
  };
}

interface ComponentHooks {
  __halfcube: {
    drawn?: { sketches: string[]; construction: string[] };
    viewport: { worldToClient(p: V3): { x: number; y: number } | null; whenIdle(): Promise<void>; pick(x: number, y: number): { ref: Record<string, unknown> } | null; getView(): { azimuth: number; elevation: number }; getSelection(): Record<string, unknown>[] };
    model: {
      getModelView(): { pending: boolean; bodies: { id: string; preview: boolean }[]; steps: { featureId: string; state: string }[] };
      document: { getSnapshot(): HalfCubeDocument; activeComponent: string };
    };
  };
}

/** What is drawn besides the bodies: finished sketches and construction geometry, by step id. */
export const drawnSteps = (page: Page): Promise<{ sketches: string[]; construction: string[] }> => page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.drawn ?? { sketches: [], construction: [] });
export const activeComponentOf = (page: Page): Promise<string> => page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.model.document.activeComponent);
export const markerOfPage = (page: Page): Promise<string | null> => page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.model.document.getSnapshot().rollbackBefore ?? null);
export const orderOf = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.model.document.getSnapshot().timeline.map((f) => f.id));
/** The steps that stand in the timeline now, in their order. */
export const shownSteps = (page: Page): Promise<string[]> =>
  page.locator('[data-testid^="timeline-step-"]').evaluateAll((els) => [...new Set(els.map((e) => /^timeline-step-(f\d+)$/.exec((e as HTMLElement).dataset["testid"] ?? "")?.[1]).filter((x): x is string => x !== undefined))]);
/** The bodies the engine has built for where the marker stands (no preview). */
export const builtBodies = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.model.getModelView().bodies.filter((b) => !b.preview).map((b) => b.id).sort());
/** Every step that is not "ok", with its state. */
export const troubledSteps = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.model.getModelView().steps.filter((s) => s.state !== "ok").map((s) => `${s.featureId} ${s.state}`));

/** Makes a component the active one with its circle in the browser tree. */
export async function activate(page: Page, id: string): Promise<void> {
  await page.getByTestId(`tree-activate-${id}`).click();
  await expect.poll(() => activeComponentOf(page)).toBe(id);
}

/** Page coordinates of a point of the world. */
export async function pointOf(page: Page, p: V3): Promise<{ x: number; y: number }> {
  const at = await page.evaluate(async (w) => {
    const v = (window as unknown as ComponentHooks).__halfcube.viewport;
    await v.whenIdle();
    return v.worldToClient(w);
  }, p);
  expect(at, `the point ${p.join(", ")} is in the view`).not.toBeNull();
  return at!;
}
/** What a click at this point of the page would take. */
export const pickedAt = (page: Page, at: { x: number; y: number }): Promise<Record<string, unknown> | null> => page.evaluate(({ x, y }) => (window as unknown as ComponentHooks).__halfcube.viewport.pick(x, y)?.ref ?? null, at);
export const selectionOf = (page: Page): Promise<Record<string, unknown>[]> => page.evaluate(() => (window as unknown as ComponentHooks).__halfcube.viewport.getSelection());
/** Waits until the engine has answered for the document as it is now: nothing is computed any more, and every step has a status. */
export async function computed(page: Page, timeout = 30_000): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const { model } = (window as unknown as ComponentHooks).__halfcube;
          const view = model.getModelView();
          const answered = new Set(view.steps.map((s) => s.featureId));
          return !view.pending && !view.bodies.some((b) => b.preview) && model.document.getSnapshot().timeline.every((f) => answered.has(f.id));
        }),
      { message: "the engine has computed the document", timeout },
    )
    .toBe(true);
}
