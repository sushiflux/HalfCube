// Scenes and steps of the specs of the group "Inspect" (measure, the analyses, mesh files). Every number a test expects follows from the sizes here, and
// every colour it looks for comes from the theme module, never from a picture of an earlier run.
import { writeFileSync } from "node:fs";
import type { CDPSession, Page } from "@playwright/test";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { DEFAULT_FOV_Y } from "../../../app/src/viewport/camera.ts";
import { dialogSettings } from "./settings.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { restImageDone, SESSION_KEY, VIEWPORT } from "./manual-shots.ts";
import { colourDistance, dominantColour, pixelAt, type Image, type Rgb } from "./png.ts";
import { clientOf, type Hooks as SectionHooks, type Renderer, type V3 } from "./section.ts";
import { shootHost } from "./viewport.ts";
import { openTool } from "./tools.ts";

export type { Renderer, V3 };
export const renderers: readonly Renderer[] = ["auto", "webgl2"];
export const backendLabel = (r: Renderer): string => (r === "auto" ? "default backend" : "WebGL2");

// ---- documents ------------------------------------------------------------------------------------------------------------------------------

const mm = (value: number) => ({ value, unit: "mm" as const });
const plane = (id: "xy" | "xz" | "yz") => ({ kind: "originPlane" as const, plane: id });
const common = { component: "root" } as const;

interface BodyRecord {
  id: string;
  name: string;
  createdBy: string;
  visible?: boolean;
}

export function documentWith(timeline: unknown[], bodies: readonly BodyRecord[], settings: Record<string, unknown> = {}): HalfCubeDocument {
  const doc = createEmptyDocument({ rootName: "Part" });
  return {
    ...doc,
    nextId: 1000,
    settings: { ...doc.settings, ...settings },
    timeline: timeline as HalfCubeDocument["timeline"],
    components: doc.components.map((c) => ({ ...c, bodies: bodies.map((b) => ({ visible: true, ...b })) })),
  };
}

type Operation = { operation?: "newBody" | "join" | "cut"; body: string };

/** A box given by its two corners (any place in space: it stands on the XZ plane, half on each side, so only boxes symmetric in y). */
export const boxXZ = (id: string, name: string, x: [number, number], depth: number, z: [number, number], o: Operation) => ({
  ...common, id, type: "box", name, plane: plane("xz"), center: { x: (x[0] + x[1]) / 2, y: (z[0] + z[1]) / 2 }, width: mm(x[1] - x[0]), depth: mm(z[1] - z[0]), height: mm(depth), symmetric: true,
  operation: o.operation ?? "newBody", body: o.body,
});
export const boxOn = (id: string, name: string, center: [number, number], size: [number, number, number], o: Operation) => ({
  ...common, id, type: "box", name, plane: plane("xy"), center: { x: center[0], y: center[1] }, width: mm(size[0]), depth: mm(size[1]), height: mm(size[2]), operation: o.operation ?? "newBody", body: o.body,
});
export const cylinderOn = (id: string, name: string, center: [number, number], diameter: number, height: number, o: Operation) => ({
  ...common, id, type: "cylinder", name, plane: plane("xy"), center: { x: center[0], y: center[1] }, diameter: mm(diameter), height: mm(height), operation: o.operation ?? "newBody", body: o.body,
});
export const sphereOn = (id: string, name: string, center: [number, number], diameter: number, o: Operation) => ({
  ...common, id, type: "sphere", name, plane: plane("xy"), center: { x: center[0], y: center[1] }, diameter: mm(diameter), operation: o.operation ?? "newBody", body: o.body,
});
export const torusOn = (id: string, name: string, center: [number, number], major: number, minor: number, o: Operation) => ({
  ...common, id, type: "torus", name, plane: plane("xy"), center: { x: center[0], y: center[1] }, majorDiameter: mm(major), minorDiameter: mm(minor), operation: o.operation ?? "newBody", body: o.body,
});

/**
 * One body that covers half of its own large flat face: a plate 80 x 60 x 10, a wall at its left end and a roof over the left half. Seen from above the top
 * of the plate (z = 10, x from -30 to 40) is hidden for x < 0 and free for x > 0: the border is the straight line x = 0, and the face has mesh points
 * only at its corners.
 */
export const overhangScene = (): HalfCubeDocument =>
  documentWith(
    [
      boxXZ("f1", "Plate", [-40, 40], 60, [0, 10], { body: "b1" }),
      boxXZ("f2", "Wall", [-40, -30], 60, [10, 40], { body: "b1", operation: "join" }),
      boxXZ("f3", "Roof", [-40, 0], 60, [40, 50], { body: "b1", operation: "join" }),
    ],
    [{ id: "b1", name: "Bracket", createdBy: "f1" }],
  );

/**
 * A plate 80 x 60 x 10 and a separate block that floats over its middle (x and y from -10 to 10, z from 30 to 40): seen from above the middle of the plate's
 * top is hidden, and the plate has no mesh point under the block.
 */
export const floatingScene = (): HalfCubeDocument =>
  documentWith(
    [boxXZ("f1", "Plate", [-40, 40], 60, [0, 10], { body: "b1" }), boxXZ("f2", "Cover", [-10, 10], 20, [30, 40], { body: "b2" })],
    [
      { id: "b1", name: "Plate", createdBy: "f1" },
      { id: "b2", name: "Cover", createdBy: "f2" },
    ],
  );

/**
 * Four bodies on the ground: "Box" (x -20 to 20) and "Lid" (x 10 to 50) share 10 x 40 x 20 mm = 8000 mm³, "Pin" (12 mm, through "Box") shares
 * pi * 36 * 20 = 2261.947 mm³ with it, and "Stop" only touches "Lid" at x = 50.
 */
export const OVERLAPS = { boxLid: 8000, boxPin: Math.PI * 36 * 20 } as const;
export const overlapScene = (): HalfCubeDocument =>
  documentWith(
    [
      boxOn("f1", "Box", [0, 0], [40, 40, 20], { body: "b1" }),
      boxOn("f2", "Lid", [30, 0], [40, 40, 20], { body: "b2" }),
      cylinderOn("f3", "Pin", [-8, 0], 12, 34, { body: "b3" }),
      boxOn("f4", "Stop", [60, 0], [20, 40, 20], { body: "b4" }),
    ],
    [
      { id: "b1", name: "Box", createdBy: "f1" },
      { id: "b2", name: "Lid", createdBy: "f2" },
      { id: "b3", name: "Pin", createdBy: "f3" },
      { id: "b4", name: "Stop", createdBy: "f4" },
    ],
  );

/** A cube of 20 mm at the origin and a block 40 x 20 x 20 mm at x = 50: centres (0, 0, 10) and (50, 0, 10), together (33.333, 0, 10) with 24000 mm³. */
export const massScene = (): HalfCubeDocument =>
  documentWith(
    [boxOn("f1", "Cube", [0, 0], [20, 20, 20], { body: "b1" }), boxOn("f2", "Block", [50, 0], [40, 20, 20], { body: "b2" })],
    [
      { id: "b1", name: "Cube", createdBy: "f1" },
      { id: "b2", name: "Block", createdBy: "f2" },
    ],
  );

/** A sphere (radius 15), a torus (tube radius 6, ring radius 24) and a cylinder (radius 10, 30 high), beside each other. */
export const roundScene = (): HalfCubeDocument =>
  documentWith(
    [sphereOn("f1", "Ball", [-60, 0], 30, { body: "b1" }), torusOn("f2", "Ring", [0, 0], 48, 12, { body: "b2" }), cylinderOn("f3", "Post", [55, 0], 20, 30, { body: "b3" })],
    [
      { id: "b1", name: "Ball", createdBy: "f1" },
      { id: "b2", name: "Ring", createdBy: "f2" },
      { id: "b3", name: "Post", createdBy: "f3" },
    ],
  );

/**
 * Things to measure: a cube 20 x 20 x 20 (x from -40 to -20), a cylinder of radius 10 and height 30 at x = 30, the free origin between them, and in front of them
 * (y = -50, on the ground) a sketch with a line of 40 mm, a circle of radius 8 at x = 40 and an ellipse at x = 70. The cube's right side is 40 mm away from the cylinder.
 */
export const measureScene = (settings: Record<string, unknown> = {}): HalfCubeDocument =>
  documentWith(
    [
      boxOn("f1", "Cube", [-30, 0], [20, 20, 20], { body: "b1" }),
      cylinderOn("f2", "Post", [30, 0], 20, 30, { body: "b2" }),
      {
        ...common, id: "f3", type: "sketch", name: "Outline", visible: true, plane: plane("xy"),
        sketch: {
          // The number of an id is unique in the whole document, whatever its letter: the view knows a curve by its number.
          points: [{ id: "p11", x: -30, y: -50 }, { id: "p12", x: 10, y: -50 }, { id: "p13", x: 40, y: -50 }, { id: "p14", x: 70, y: -50 }, { id: "p15", x: 82, y: -50 }, { id: "p16", x: 70, y: -44 }],
          lines: [{ id: "l17", p1: "p11", p2: "p12", construction: false }],
          circles: [{ id: "c18", center: "p13", radius: 8, construction: false }],
          ellipses: [{ id: "e19", center: "p14", majorEnd: "p15", minorEnd: "p16", construction: false }],
          constraints: [],
        },
      },
    ],
    [
      { id: "b1", name: "Cube", createdBy: "f1" },
      { id: "b2", name: "Post", createdBy: "f2" },
    ],
    settings,
  );

// ---- the window -----------------------------------------------------------------------------------------------------------------------------

export interface InspectViewport {
  analysisInfo(): {
    surfaces: number;
    triangles: number;
    combSegments: number;
    hiddenBodies: string[];
    section: { triangles: number; segments: number } | null;
    parts?: Record<string, Record<string, number>>;
  };
}
export interface Entry {
  id: string;
  kind: string;
  name: string;
  visible: boolean;
  [setting: string]: unknown;
}
export type Kind = "interference" | "centerOfMass" | "draft" | "minRadius" | "environmentMap" | "isocurves" | "accessibility" | "meshFaceGroups" | "section" | "zebra" | "curvatureMap";

export interface OpenInspect {
  renderer?: Renderer;
  mode?: "light" | "dark";
  lang?: "de" | "en" | "es" | "fr" | "it" | "ru";
  /** More of the address ("&mode=dark"). */
  query?: string;
  theme?: string;
  /** Settings of the program (key of app/src/prefs/settings.ts -> stored text). */
  set?: Record<string, string>;
  /** CSS pixels of the page. */
  size?: { width: number; height: number };
  /** Device pixels per CSS pixel. */
  scale?: number;
}

/** Opens the main window with a document in it, in a theme and on one of the two graphics backends, and waits until its bodies are built. */
export async function openScene(app: AppUnderTest, cdp: CDPSession, doc: HalfCubeDocument, bodies: number, o: OpenInspect = {}): Promise<void> {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: "reduce" });
  const search = `?screen=main&lang=${o.lang ?? "en"}&theme=${o.theme ?? "praezision"}&mode=${o.mode ?? "light"}${o.renderer === "webgl2" ? "&renderer=webgl2" : ""}${o.query ?? ""}`;
  await app.open(search, dialogSettings({ updateCheck: "manual", ...o.set }), { [SESSION_KEY]: serializeDocument(doc) });
  await cdp.send("Emulation.setDeviceMetricsOverride", { ...(o.size ?? VIEWPORT), deviceScaleFactor: o.scale ?? 2, mobile: false });
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("status-early")).toBeVisible({ timeout: 30_000 });
  await page.mouse.move(2, 2);
  await bodiesBuilt(page, bodies);
  if (o.renderer === "webgl2") expect(await page.evaluate(() => (window as unknown as SectionHooks).__halfcube.viewport.backend.backend)).toBe("WebGL2");
}

/** Waits until the model is computed and shows this many bodies (no preview). */
export const bodiesBuilt = (page: Page, count: number) =>
  page.waitForFunction(
    (n) => {
      const h = (window as unknown as Partial<SectionHooks>).__halfcube;
      const view = h?.viewport && h.model.getModelView();
      return Boolean(view && !view.pending && view.bodies.filter((b) => !b.preview).length === n);
    },
    count,
    { timeout: 90_000 },
  );

export const entries = (page: Page): Promise<Entry[]> => page.evaluate(() => ((window as unknown as SectionHooks).__halfcube.model.document.getSnapshot().analyses ?? []) as unknown as Entry[]);
export const info = (page: Page) => page.evaluate(() => ((window as unknown as SectionHooks).__halfcube.viewport as unknown as InspectViewport).analysisInfo());
export const idle = (page: Page): Promise<void> => page.evaluate(() => (window as unknown as SectionHooks).__halfcube.viewport.whenIdle());
export const hint = (page: Page) => page.getByTestId("analysis-hint");

/** A new entry from the "Analyse" menu; waits until it is selected and drawn (or says why not). Answers its id. */
export async function addAnalysis(page: Page, kind: Kind, state: string = "ready"): Promise<string> {
  const before = (await entries(page)).map((e) => e.id);
  await openTool(page, "inspect", "analysis");
  await page.getByTestId(`analysis-new-${kind}`).click();
  await expect.poll(async () => (await entries(page)).length).toBe(before.length + 1);
  await expect(hint(page)).toHaveAttribute("data-state", state, { timeout: 30_000 });
  return (await entries(page)).find((e) => !before.includes(e.id))!.id;
}

export async function setSettings(page: Page, id: string, settings: Record<string, unknown>): Promise<void> {
  const answer = await page.evaluate(([i, s]) => (window as unknown as SectionHooks).__halfcube.model.commands.run("analysis.setSettings", { id: i, settings: s }), [id, settings] as const);
  expect(answer.ok, JSON.stringify(answer)).toBe(true);
}

/** Moves a step's dimension the way another command would: replaces fields of the step in the document (one undo step). */
export async function command(page: Page, name: string, params: unknown): Promise<Record<string, unknown>> {
  const answer = await page.evaluate(([n, p]) => (window as unknown as SectionHooks).__halfcube.model.commands.run(n, p), [name, params] as const);
  expect(answer.ok, `${name} ${JSON.stringify(params)} -> ${JSON.stringify(answer)}`).toBe(true);
  return (answer as { result?: Record<string, unknown> }).result ?? {};
}

/** The camera at `target`, from a direction, so far away that a sphere of this radius fills the view. */
export async function look(page: Page, target: V3, from: V3, distance: number): Promise<void> {
  // An orthographic view has no distance but a visible height: the one a perspective view shows at the target from that distance, so a scene has the same size in both.
  await page.evaluate(
    ([t, f, d, height]) => {
      const vp = (window as unknown as SectionHooks).__halfcube.viewport;
      const n = Math.hypot(...f);
      const eye = [t[0] + (f[0] / n) * d, t[1] + (f[1] / n) * d, t[2] + (f[2] / n) * d] as V3;
      vp.setCameraPose({ ...vp.getCameraPose(), target: t, eye, orthoHeight: height }, false);
    },
    [target, from, distance, 2 * distance * Math.tan(DEFAULT_FOV_Y / 2)] as const,
  );
  await idle(page);
}

/** Nothing but the bodies and what an analysis draws: no origin. */
export const withoutOrigin = (page: Page) => page.evaluate(() => (window as unknown as SectionHooks).__halfcube.viewport.setOriginVisible(false));

// ---- pictures -------------------------------------------------------------------------------------------------------------------------------

export interface Shot {
  image: Image;
  scale: number;
  at(p: { x: number; y: number }): { x: number; y: number };
}

/** The view stands still and shows its finished rest picture. */
const atRest = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const i = (window as unknown as { __halfcube: { viewport: { restInfo(): { moving: boolean; waiting: boolean; pipeline: boolean; samplesDone: number; frames: number } } } }).__halfcube.viewport.restInfo();
    return !i.moving && !i.waiting && (!i.pipeline || i.samplesDone >= i.frames);
  });

/**
 * The finished rest picture of the 3D view with the pointer away. A late change of the scene can start the rest picture again after it was finished, so a
 * picture only counts when the view was at rest before and after it was taken.
 */
export async function picture(page: Page): Promise<Shot> {
  await page.mouse.move(2, 2);
  let shot: Shot | undefined;
  await expect
    .poll(
      async () => {
        await restImageDone(page);
        if (!(await atRest(page))) return false;
        shot = await shootHost(page);
        return atRest(page);
      },
      { message: "the 3D view never stayed at rest while its picture was taken", timeout: 30_000 },
    )
    .toBe(true);
  return shot!;
}

/** The colour most pixels have around a point of the world. */
export async function colourAt(page: Page, shot: Shot, world: V3, halfPx = 4): Promise<Rgb> {
  const c = shot.at(await clientOf(page, world));
  const half = Math.round(halfPx * shot.scale);
  const size = half * 2 + 1;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) data.set([...pixelAt(shot.image, Math.round(c.x) - half + x, Math.round(c.y) - half + y), 255], (y * size + x) * 4);
  return dominantColour({ width: size, height: size, data });
}

/** How far the colour at a point is from the one it should have (largest channel, 0 to 255). */
export const distanceAt = async (page: Page, shot: Shot, world: V3, colour: Rgb, halfPx = 4): Promise<number> => colourDistance(await colourAt(page, shot, world, halfPx), colour);

/** The share of the pixels along a line of the world that are near a colour. */
export async function shareAlong(page: Page, shot: Shot, from: V3, to: V3, colour: Rgb, tolerance: number, samples = 200): Promise<number> {
  const a = shot.at(await clientOf(page, from)), b = shot.at(await clientOf(page, to));
  let hits = 0;
  for (let i = 0; i < samples; i++) {
    const t = (i + 0.5) / samples;
    if (colourDistance(pixelAt(shot.image, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t), colour) <= tolerance) hits++;
  }
  return hits / samples;
}

// ---- mesh files -----------------------------------------------------------------------------------------------------------------------------

type Triangle = readonly [V3, V3, V3];

/** The twelve triangles of a box, all facing outwards. */
export function boxTriangles(lo: V3, hi: V3): Triangle[] {
  const p = (x: 0 | 1, y: 0 | 1, z: 0 | 1): V3 => [x ? hi[0] : lo[0], y ? hi[1] : lo[1], z ? hi[2] : lo[2]];
  const quad = (a: V3, b: V3, c: V3, d: V3): Triangle[] => [[a, b, c], [a, c, d]];
  return [
    ...quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0)),
    ...quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)),
    ...quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)),
    ...quad(p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), p(1, 1, 0)),
    ...quad(p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0)),
    ...quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)),
  ];
}

/** A binary STL file. The normals are written as 0: readers work them out from the corners. */
export function stlBinary(triangles: readonly Triangle[], count = triangles.length): Buffer {
  const out = Buffer.alloc(84 + 50 * triangles.length);
  out.write("binary mesh made by a test", 0, "latin1");
  out.writeUInt32LE(count, 80);
  triangles.forEach((t, i) => t.forEach((p, k) => p.forEach((v, c) => out.writeFloatLE(v, 84 + 50 * i + 12 + 12 * k + 4 * c))));
  return out;
}

export function stlText(triangles: readonly Triangle[]): string {
  const facet = (t: Triangle) => `facet normal 0 0 0\n outer loop\n${t.map((p) => `  vertex ${p.join(" ")}`).join("\n")}\n endloop\nendfacet`;
  return `solid test\n${triangles.map(facet).join("\n")}\nendsolid test\n`;
}

/** An OBJ file of a box, its faces as quads (the reader fans them). */
export function objBox(lo: V3, hi: V3): string {
  const points: V3[] = [];
  for (const z of [lo[2], hi[2]]) points.push([lo[0], lo[1], z], [hi[0], lo[1], z], [hi[0], hi[1], z], [lo[0], hi[1], z]);
  const faces = [[1, 4, 3, 2], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]];
  return `# a box\no box\n${points.map((p) => `v ${p.join(" ")}`).join("\n")}\n${faces.map((f) => `f ${f.join(" ")}`).join("\n")}\n`;
}

/** A closed ball of about `triangles` triangles, written as binary STL straight into a buffer (a million triangles are 50 MB). */
export function stlBall(radius: number, triangles: number): Buffer {
  // rings * segments * 2 - 2 * segments triangles, with twice as many segments as rings.
  const rings = Math.max(3, Math.round(Math.sqrt(triangles / 4) + 0.5));
  const segments = rings * 2;
  const count = 2 * segments * (rings - 1);
  const out = Buffer.alloc(84 + 50 * count);
  out.writeUInt32LE(count, 80);
  const at = (r: number, s: number): V3 => {
    const a = (Math.PI * r) / rings, b = (2 * Math.PI * (s % segments)) / segments;
    return r === 0 ? [0, 0, radius] : r === rings ? [0, 0, -radius] : [radius * Math.sin(a) * Math.cos(b), radius * Math.sin(a) * Math.sin(b), radius * Math.cos(a)];
  };
  let n = 0;
  const put = (...t: Triangle) => {
    let o = 84 + 50 * n++ + 12;
    for (const p of t) for (const v of p) o = out.writeFloatLE(v, o);
  };
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      const a = at(r, s), b = at(r + 1, s), c = at(r + 1, s + 1), d = at(r, s + 1);
      if (r < rings - 1) put(a, b, c);
      if (r > 0) put(a, c, d);
    }
  }
  return out;
}

export const writeMesh = (path: string, content: Buffer | string): string => {
  writeFileSync(path, content);
  return path;
};
