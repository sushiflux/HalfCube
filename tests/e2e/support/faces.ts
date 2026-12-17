// Helpers of the specs that work on a body's faces in the main window (sketch on a face, choosing a sketch plane): open the main window
// with a prepared document, read what the model and the 3D view know, find the page point of a face and click it like a user.
import type { Page } from "@playwright/test";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";

export interface BodyState {
  id: string;
  preview: boolean;
  volume: number;
  bbox: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
  faces: { name: string; surface: string }[];
}

export interface SketchViewState {
  sketchId: string;
  plane: { kind: string };
  frame: { origin: Vec; u: Vec; v: Vec; normal: Vec };
  projected?: {
    points: { id: string; x: number; y: number }[];
    lines: { id: string; p1: string; p2: string }[];
    circles: { id: string; radius: number }[];
    arcs: unknown[];
  };
  points: { id: string; x: number; y: number }[];
  lines: { id: string }[];
  circles: { id: string; radius: number }[];
  constraints: { kind: string; refs: string[] }[];
  /** Closed regions of the solved sketch, with their area in mm2. */
  profiles: { key: string; area: number }[];
  dimensions: { id: string; kind: string; refs: string[]; driving: boolean; measured?: number }[];
  dof: number;
}

type Vec = { x: number; y: number; z: number };

export interface Hooks {
  __halfcube?: {
    model: unknown;
    editor: {
      getView(): SketchViewState;
      addCircle(center: unknown, diameter: unknown): Promise<{ ok: boolean }>;
      addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>;
    } | null;
    layer: { toScreen(u: number, v: number): { x: number; y: number } } | null;
    viewport: {
      worldToClient(p: [number, number, number]): { x: number; y: number } | null;
      goHome(animate: boolean): void;
      showStandardView(name: "right" | "left" | "back" | "front" | "top" | "bottom", animate?: boolean): void;
      getSelection(): { kind: string; bodyId?: string; faceId?: number; sketchId?: string; regionId?: string }[];
      getHover(): { kind: string; bodyId?: string; faceId?: number; sketchId?: string; regionId?: string } | null;
      whenIdle(): Promise<void>;
      getCameraPose(): { target: [number, number, number]; eye: [number, number, number] };
      pick(x: number, y: number): { ref: { kind: string; bodyId?: string; faceId?: number } } | null;
    } | null;
  };
}

export interface ModelState {
  bodies: BodyState[];
  /** The feature types of the document's timeline, in order. */
  types: string[];
  /** The feature ids of the timeline, in order. */
  ids: string[];
  documentBodies: string[];
  /** The plane of every sketch step of the document, by step id. */
  sketchPlanes: Record<string, { kind: string; plane?: string; face?: { body: string; face: string } }>;
}

export const SESSION_KEY = "halfcube.session.document.2";

/** Opens the main window with the given document as the working document (the way the sketch tests load a stored one). */
export async function openWith(app: AppUnderTest, doc: unknown, search = "?screen=main&lang=en"): Promise<Page> {
  const { page } = app;
  // The sketch specs aim at the free perspective view (the program starts orthographic).
  await app.open(search, { "settings.startProjection": "perspective" });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await page.evaluate(([key, text]) => sessionStorage.setItem(key!, text!), [SESSION_KEY, serializeDocument(doc as never)]);
  await page.goto(app.url(`/index.html${search}`));
  // After the reload the loading screen covers the view again until the engine is back; a click before then lands on it.
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await expect.poll(async () => (await readModel(page)).bodies.filter((b) => !b.preview).length, { timeout: 30_000 }).toBeGreaterThan(0);
  // The 3D view reaches the test hooks in an effect of its own, after the model: wait for it before a test asks it for coordinates.
  await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube?.viewport), { timeout: 30_000 }).toBeTruthy();
  return page;
}

export const readModel = (page: Page): Promise<ModelState> =>
  page.evaluate(() => {
    type Feature = { id: string; type: string; plane?: { kind: string; plane?: string; face?: { body: string; face: string } } };
    type Model = {
      getModelView(): { bodies: BodyState[] };
      document: { getSnapshot(): { timeline: Feature[]; components: { bodies: { id: string }[] }[] } };
    };
    const model = (window as unknown as Hooks).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    const doc = model.document.getSnapshot();
    const sketchPlanes: ModelState["sketchPlanes"] = {};
    for (const f of doc.timeline) if (f.type === "sketch" && f.plane) sketchPlanes[f.id] = f.plane;
    return {
      bodies: model.getModelView().bodies.map((b) => ({ id: b.id, preview: b.preview, volume: b.volume, bbox: b.bbox, faces: b.faces.map((f) => ({ name: f.name, surface: f.surface })) })),
      types: doc.timeline.map((f) => f.type),
      ids: doc.timeline.map((f) => f.id),
      documentBodies: doc.components.flatMap((c) => c.bodies.map((b) => b.id)),
      sketchPlanes,
    };
  });

export const committed = async (page: Page, id = "b1"): Promise<BodyState> => (await readModel(page)).bodies.find((b) => b.id === id && !b.preview)!;

/** The committed (not preview) bodies of the shown model. */
export const committedBodies = async (page: Page): Promise<BodyState[]> => (await readModel(page)).bodies.filter((b) => !b.preview);

/** Page coordinates of a world point in the 3D view, from the start view (every face of a box can be seen and clicked). */
export async function clientAt(page: Page, p: [number, number, number]): Promise<{ x: number; y: number }> {
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.goHome(false));
  return page.evaluate((point) => {
    const at = (window as unknown as Hooks).__halfcube?.viewport?.worldToClient(point);
    if (!at) throw new Error("the point is not in the view");
    return { x: at.x, y: at.y };
  }, p);
}

/** Page coordinates of a world point in the 3D view as it is now (no camera move). */
export const clientNow = (page: Page, p: [number, number, number]): Promise<{ x: number; y: number }> =>
  page.evaluate((point) => {
    const at = (window as unknown as Hooks).__halfcube?.viewport?.worldToClient(point);
    if (!at) throw new Error("the point is not in the view");
    return { x: at.x, y: at.y };
  }, p);

/**
 * What the view itself finds under a page point (the same pick a click makes): the body face with its name and surface from the
 * engine's answer, or the kind of whatever else is there. A test checks this before it clicks, so a click point that misses its face
 * fails as a wrong precondition instead of as a product failure.
 */
export async function faceUnder(page: Page, p: { x: number; y: number }): Promise<{ kind: string; body?: string; name?: string; surface?: string }> {
  return page.evaluate(({ x, y }) => {
    type Model = { getModelView(): { bodies: { id: string; preview: boolean; faces: { name: string; surface: string }[] }[] } };
    // The click goes to whatever is on top at that point: it must be the 3D view itself, not a screen or a panel over it.
    if (!(document.elementFromPoint(x, y) instanceof HTMLCanvasElement)) return { kind: "covered" };
    const hooks = (window as unknown as Hooks).__halfcube!;
    const hit = hooks.viewport!.pick(x, y);
    if (!hit) return { kind: "nothing" };
    if (hit.ref.kind !== "face") return { kind: hit.ref.kind };
    const body = (hooks.model as Model).getModelView().bodies.find((b) => b.id === hit.ref.bodyId && !b.preview);
    const face = body?.faces[hit.ref.faceId!];
    return { kind: "face", body: hit.ref.bodyId, name: face?.name, surface: face?.surface };
  }, p);
}

/** A click with the real mouse, then the pointer leaves the view (no hover is left behind). */
export async function clickAt(page: Page, p: { x: number; y: number }): Promise<void> {
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
}

/** The middle of the top face of a body. */
export const topOf = (b: BodyState): [number, number, number] => [(b.bbox.min.x + b.bbox.max.x) / 2, (b.bbox.min.y + b.bbox.max.y) / 2, b.bbox.max.z];

/** The camera's eye and target of the start view (world mm). */
export async function homePose(page: Page): Promise<{ target: [number, number, number]; eye: [number, number, number] }> {
  await page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.goHome(false));
  return cameraPose(page);
}

export const cameraPose = (page: Page): Promise<{ target: [number, number, number]; eye: [number, number, number] }> =>
  page.evaluate(() => (window as unknown as Hooks).__halfcube!.viewport!.getCameraPose());

/**
 * Waits until the sketch layer's screen mapping stood still for a few polls: the view turns to the sketch plane with a short
 * animation, and pixels are only reliable once it has stopped.
 */
export async function sketchSettled(page: Page): Promise<void> {
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = await page.evaluate(() => {
          const layer = (window as unknown as Hooks).__halfcube?.layer;
          const a = layer?.toScreen(0, 0);
          const b = layer?.toScreen(10, 10);
          return a && b ? `${a.x.toFixed(2)},${a.y.toFixed(2)},${b.x.toFixed(2)},${b.y.toFixed(2)}` : "";
        });
        still = now !== "" && now === last ? still + 1 : 0;
        last = now;
        return still;
      },
      { message: "the view kept moving after the sketch opened", intervals: [120], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
}

export const readSketch = (page: Page): Promise<SketchViewState> => page.evaluate(() => (window as unknown as Hooks).__halfcube!.editor!.getView());

/** Page coordinates of a sketch point (u, v) of the open sketch, asked from the sketch layer. */
export async function sketchPoint(page: Page, u: number, v: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ([a, b]) => {
      const layer = (window as unknown as Hooks).__halfcube?.layer;
      const host = document.querySelector("[data-testid='viewport']");
      if (!layer || !host) throw new Error("no sketch layer");
      const s = layer.toScreen(a, b);
      const r = host.getBoundingClientRect();
      return { x: r.left + s.x, y: r.top + s.y };
    },
    [u, v] as const,
  );
}

/** Waits until the 3D camera stood still for a few polls (the view turns with a short animation after a command like E). */
export async function cameraSettled(page: Page): Promise<void> {
  let last = "";
  let still = 0;
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await cameraPose(page));
        still = now === last ? still + 1 : 0;
        last = now;
        return still;
      },
      { message: "the camera kept moving", intervals: [120], timeout: 15_000 },
    )
    .toBeGreaterThanOrEqual(3);
}
