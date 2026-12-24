// The scene of the section specs: a block with a through hole, a closed cavity inside, a pin that fills the hole (it touches the block all round) and a second
// block that touches the first one on a whole face. Every number a test expects follows from the sizes here.
import type { CDPSession, Page } from "@playwright/test";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { serializeDocument } from "../../../app/src/document/validate.ts";
import { expect, type AppUnderTest } from "./fixtures.ts";
import { openMain } from "./manual-shots.ts";
import { openTool } from "./tools.ts";

export type Renderer = "auto" | "webgl2";
export type V3 = [number, number, number];

const mm = (value: number) => ({ value, unit: "mm" as const });
const plane = (id: "xy" | "xz" | "yz") => ({ kind: "originPlane" as const, plane: id });

/** The exact areas of the cut at y = 0: the block without the hole and the cavity, the pin, the second block. */
export const AREAS = { block: 60 * 30 - 16 * 30 - 12 * 12, pin: 16 * 40, second: 20 * 20 } as const;

/** Points of the plane y = 0: on the closed cut of each body, in the cavity, and past everything. */
export const AT = { block: [-5, 0, 6], pin: [10, 0, 35], second: [40, 0, 10], cavity: [-18, 0, 15] } satisfies Record<string, V3>;

const common = { component: "root" } as const;

function withBodies(timeline: unknown[], bodies: readonly { id: string; name: string; createdBy: string }[]): HalfCubeDocument {
  const doc = createEmptyDocument({ rootName: "Part" });
  return {
    ...doc,
    nextId: 100,
    timeline: timeline as HalfCubeDocument["timeline"],
    components: doc.components.map((c) => ({ ...c, bodies: bodies.map((b) => ({ ...b, visible: true })) })),
  };
}

/** A construction plane 5 mm above the ground and a coordinate system whose XY plane looks along +X, both hidden (they can still be named). */
const datums = [
  { ...common, id: "f6", type: "constructionPlane", name: "Plane5", visible: false, definition: { kind: "offset", plane: plane("xy"), distance: mm(5) } },
  {
    ...common, id: "f7", type: "coordinateSystem", name: "System", visible: false,
    definition: { kind: "axes", origin: { kind: "originPoint" }, xAxis: { kind: "originAxis", axis: "y" }, second: "y", secondAxis: { kind: "originAxis", axis: "z" } },
  },
];

export const sectionScene = (): HalfCubeDocument =>
  withBodies(
    [
      { ...common, id: "f1", type: "box", name: "Block", plane: plane("xy"), center: { x: 0, y: 0 }, width: mm(60), depth: mm(40), height: mm(30), operation: "newBody", body: "b1" },
      { ...common, id: "f2", type: "cylinder", name: "Hole", plane: plane("xy"), center: { x: 10, y: 0 }, diameter: mm(16), height: mm(30), operation: "cut", body: "b1" },
      { ...common, id: "f3", type: "box", name: "Cavity", plane: plane("xz"), center: { x: -18, y: 15 }, width: mm(12), depth: mm(12), height: mm(20), symmetric: true, operation: "cut", body: "b1" },
      { ...common, id: "f4", type: "cylinder", name: "Pin", plane: plane("xy"), center: { x: 10, y: 0 }, diameter: mm(16), height: mm(40), operation: "newBody", body: "b2" },
      { ...common, id: "f5", type: "box", name: "Second", plane: plane("xy"), center: { x: 40, y: 0 }, width: mm(20), depth: mm(40), height: mm(20), operation: "newBody", body: "b3" },
      ...datums,
    ],
    [
      { id: "b1", name: "Block", createdBy: "f1" },
      { id: "b2", name: "Pin", createdBy: "f4" },
      { id: "b3", name: "Second", createdBy: "f5" },
    ],
  );

/** Tori in a row, 60 mm apart: with the finest display accuracy a large mesh, and every plane through them cuts round edges everywhere. */
export const toriScene = (count: number): HalfCubeDocument =>
  withBodies(
    Array.from({ length: count }, (_, i) => ({ ...common, id: `f${i + 1}`, type: "torus", name: `Torus ${i + 1}`, plane: plane("xy"), center: { x: i * 60, y: 0 }, majorDiameter: mm(160), minorDiameter: mm(50 - i), operation: "newBody", body: `b${i + 1}` })),
    Array.from({ length: count }, (_, i) => ({ id: `b${i + 1}`, name: `Torus ${i + 1}`, createdBy: `f${i + 1}` })),
  );

export interface SectionEntry {
  id: string;
  kind: string;
  visible: boolean;
  offset: number;
  flip: boolean;
  showCap: boolean;
  plane: { kind: string };
}

export interface Ref {
  kind: string;
  bodyId?: string;
  faceId?: number;
}

/** The part of the 3D view the section specs talk to. */
export interface SectionViewport {
  analysisInfo(): { section: { triangles: number; segments: number } | null };
  paneViewport(slot: number): SectionViewport | null;
  worldToClient(p: V3): { x: number; y: number } | null;
  pick(x: number, y: number): { ref: Ref; point: V3 } | null;
  hitStack(x: number, y: number): { ref: Ref; point: V3 }[];
  surfaceAt(x: number, y: number): { point: V3; normal: V3; bodyId: string; faceId: number } | null;
  selectRegion(region: unknown, options?: unknown): Ref[];
  getSelection(): Ref[];
  getHover(): Ref | null;
  setSectionHandle(handle: null): void;
  setOriginVisible(visible: boolean): void;
  getView(): Record<string, unknown>;
  frameStats(): { frames: number; meanMs: number; p95Ms: number; maxMs: number; meanCpuMs: number; maxCpuMs: number };
  resetFrameStats(): void;
  getSelectFilter(): Record<string, boolean>;
  setSelectFilter(filter: Record<string, boolean>): void;
  setDisplayStyle(style: string): void;
  setGraphics(options: Record<string, unknown>): void;
  setBodyOpacity(id: string, opacity: number): void;
  setSeeThrough(on: boolean): void;
  setProjection(projection: string, animate?: boolean): void;
  showStandardView(name: string, animate?: boolean): void;
  setCameraPose(pose: { target: V3; eye: V3; [key: string]: unknown }, animate?: boolean): void;
  getCameraPose(): { target: V3; eye: V3; [key: string]: unknown };
  whenIdle(): Promise<void>;
  canvas: HTMLCanvasElement;
  backend: { backend: string };
}

export interface Hooks {
  __halfcube: {
    viewport: SectionViewport;
    model: {
      document: { getSnapshot(): { analyses?: SectionEntry[] } };
      getModelView(): { pending: boolean; bodies: { id: string; preview: boolean; mesh: { indices: Uint32Array } }[] };
      commands: { run(name: string, params: unknown): Promise<{ ok: boolean; error?: unknown }> };
    };
  };
}

/** Opens the main window with a document in it, on one of the two graphics backends, and waits until its bodies are built. */
export async function openWithScene(app: AppUnderTest, cdp: CDPSession, doc: HalfCubeDocument, bodies: number, options: { renderer: Renderer; mode?: "light" | "dark"; lang?: "de" | "en"; set?: Record<string, string> }): Promise<void> {
  const { page } = app;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openMain(app, cdp, options.lang ?? "en", options.renderer === "webgl2" ? "renderer=webgl2" : "", { doc: serializeDocument(doc), mode: options.mode ?? "light", ...(options.set ? { set: options.set } : {}) });
  await page.waitForFunction(
    (n) => {
      const h = (window as unknown as Partial<Hooks>).__halfcube;
      const view = h?.viewport && h.model.getModelView();
      return Boolean(view && !view.pending && view.bodies.filter((b) => !b.preview).length === n);
    },
    bodies,
    { timeout: 90_000 },
  );
  if (options.renderer === "webgl2") expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.backend.backend)).toBe("WebGL2");
}

export const sections = async (page: Page): Promise<SectionEntry[]> => (await page.evaluate(() => (window as unknown as Hooks).__halfcube.model.document.getSnapshot().analyses ?? [])).filter((a) => a.kind === "section");
export const cutInfo = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.analysisInfo().section);
export const idle = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());

/** A new section from the "Analyse" menu. */
export async function addSection(page: Page): Promise<void> {
  const before = (await sections(page)).length;
  await openTool(page, "inspect", "analysis");
  await page.getByTestId("analysis-new-section").click();
  await expect.poll(async () => (await sections(page)).length).toBe(before + 1);
  await expect.poll(async () => (await cutInfo(page)) !== null).toBe(true);
}

export async function clientOf(page: Page, p: V3): Promise<{ x: number; y: number }> {
  const at = await page.evaluate((q) => (window as unknown as Hooks).__halfcube.viewport.worldToClient(q), p);
  if (!at) throw new Error(`The point ${p.join(", ")} is behind the camera.`);
  return { x: at.x, y: at.y };
}
