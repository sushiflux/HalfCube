// Selecting in the 3D view of the real program, on both graphics backends (WebGPU and the WebGL2 fallback): the three buttons of the
// navigation bar, a frame from left to right and from right to left, a freehand loop in both directions, the brush, the filters, Shift and
// Ctrl, "Durch auswählen" with Alt + mouse wheel and the arrows, the highlight, the navigation that must keep working, the selection that is
// no undo step, and a layout that does not move. The scenes are put into the view directly (window.__halfcube.viewport), so the geometry is
// exactly known; one test uses a body the engine made.
import type { Page } from "@playwright/test";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { extrudeWithDialog, makeSketchWithRectangle, readDocument } from "../support/files.ts";
import { expectNotTruncated, expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { colourDistance, meanColour } from "../support/png.ts";
import { shootHost } from "../support/viewport.ts";

type Renderer = "auto" | "webgl2";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");
type Vec3 = [number, number, number];
type P = { x: number; y: number };

interface Ref {
  kind: string;
  bodyId?: string;
  faceId?: number;
  edgeId?: number;
  componentId?: string;
  sketchId?: string;
  entityId?: number;
  plane?: string;
}
interface Hit {
  ref: Ref;
  depth: number;
  hidden: boolean;
}
interface ViewState {
  target: number[];
  azimuth: number;
  elevation: number;
  distance: number;
}
interface Vp {
  setBodies(bodies: unknown[]): void;
  setView(view: unknown, animate?: boolean): void;
  fitAll(animate?: boolean): void;
  whenIdle(): Promise<void>;
  getView(): ViewState;
  getSelection(): Ref[];
  setSelection(refs: Ref[]): void;
  getHover(): Ref | null;
  worldToClient(p: number[]): P | null;
  hitStack(x: number, y: number): Hit[];
  setOriginVisible(visible: boolean): void;
  setGraphics(options: Record<string, unknown>): void;
  restInfo(): { pipeline: boolean; frames: number; samplesDone: number; waiting: boolean };
  getSelectThrough(): boolean;
  backend: { backend: string };
}
interface Hooks {
  __halfcube: { viewport: Vp };
}

const refText = (r: Ref): string =>
  [r.kind, r.bodyId ?? r.componentId ?? r.sketchId ?? r.plane, r.faceId ?? r.edgeId ?? r.entityId].filter((x) => x !== undefined).join(":");

/** One box of a scene: the engine-like mesh of viewport-sample.ts plus the component it belongs to. */
interface Box {
  id: string;
  component: string;
  min: Vec3;
  max: Vec3;
}
const serialise = (b: BodyData, component: string) => ({
  id: b.id,
  component,
  positions: Array.from(b.positions),
  normals: Array.from(b.normals),
  indices: Array.from(b.indices),
  faceIds: Array.from(b.faceIds),
  edges: b.edges ? { positions: Array.from(b.edges.positions), offsets: Array.from(b.edges.offsets), ids: Array.from(b.edges.ids) } : null,
});

async function openMainWith(app: AppUnderTest, renderer: Renderer): Promise<void> {
  // These specs aim at the free perspective view (the program starts orthographic).
  await app.open(`?screen=main&lang=en${renderer === "webgl2" ? "&renderer=webgl2" : ""}`, { "settings.startProjection": "perspective" });
  await expect(app.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await app.page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
  const backend = await app.page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.backend.backend);
  if (renderer === "webgl2") expect(backend).toBe("WebGL2");
  // The report says which backend "auto" really was.
  test.info().annotations.push({ type: "backend", description: backend });
}

/** Puts the boxes into the view without the engine, looks at them from `azimuth`/`elevation` and hides the origin (nothing else to pick). */
async function putScene(page: Page, boxes: Box[], azimuth: number, elevation: number): Promise<void> {
  const bodies = boxes.map((b) => serialise(boxBody(b.id, b.min, b.max), b.component));
  await page.evaluate(
    async ({ bodies: list, azimuth: az, elevation: el }) => {
      const vp = (window as unknown as Hooks).__halfcube.viewport;
      vp.setOriginVisible(false);
      vp.setBodies(
        list.map((b) => ({
          id: b.id,
          component: b.component,
          positions: Float32Array.from(b.positions),
          normals: Float32Array.from(b.normals),
          indices: Uint32Array.from(b.indices),
          faceIds: Uint32Array.from(b.faceIds),
          ...(b.edges ? { edges: { positions: Float32Array.from(b.edges.positions), offsets: Uint32Array.from(b.edges.offsets), ids: Uint32Array.from(b.edges.ids) } } : {}),
        })),
      );
      vp.setView({ target: [0, 0, 0], azimuth: az, elevation: el, distance: 300 }, false);
      vp.fitAll(false);
      await vp.whenIdle();
    },
    { bodies, azimuth, elevation },
  );
}

const client = async (page: Page, p: Vec3): Promise<P> => {
  const c = await page.evaluate((q) => (window as unknown as Hooks).__halfcube.viewport.worldToClient(q), p);
  if (!c) throw new Error(`no screen point for ${p.join(",")}`);
  return c;
};

/** The box around the screen points of all eight corners of a world box. */
async function screenBox(page: Page, min: Vec3, max: Vec3): Promise<{ x0: number; y0: number; x1: number; y1: number }> {
  const pts: P[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) pts.push(await client(page, [x, y, z]));
  return { x0: Math.min(...pts.map((p) => p.x)), y0: Math.min(...pts.map((p) => p.y)), x1: Math.max(...pts.map((p) => p.x)), y1: Math.max(...pts.map((p) => p.y)) };
}

const selection = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const text = (r: Ref): string => [r.kind, r.bodyId ?? r.componentId ?? r.sketchId ?? r.plane, r.faceId ?? r.edgeId ?? r.entityId].filter((x) => x !== undefined).join(":");
    return (window as unknown as Hooks).__halfcube.viewport.getSelection().map(text).sort();
  });
const hover = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const h = (window as unknown as Hooks).__halfcube.viewport.getHover();
    return h ? [h.kind, h.bodyId ?? h.componentId ?? h.sketchId ?? h.plane, h.faceId ?? h.edgeId ?? h.entityId].filter((x) => x !== undefined).join(":") : null;
  });
const view = (page: Page): Promise<ViewState> => page.evaluate(async () => {
  const vp = (window as unknown as Hooks).__halfcube.viewport;
  await vp.whenIdle();
  return JSON.parse(JSON.stringify(vp.getView())) as ViewState;
});
/** A point in the top left corner of the 3D view: no body, no plane, no button there. */
async function emptyPoint(page: Page): Promise<P> {
  const box = await page.getByTestId("viewport").boundingBox();
  if (!box) throw new Error("no 3D view");
  return { x: box.x + 40, y: box.y + 80 };
}
const idle = (page: Page) => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.whenIdle());

/** A drag with the left button along the points; `hold` runs while the button is still down (to look at the overlay), then the button goes up. */
async function drag(page: Page, points: P[], options: { shift?: boolean; ctrl?: boolean; hold?: () => Promise<void>; release?: boolean } = {}): Promise<void> {
  if (options.shift) await page.keyboard.down("Shift");
  if (options.ctrl) await page.keyboard.down("Control");
  await page.mouse.move(points[0]!.x, points[0]!.y);
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(p.x, p.y, { steps: 4 });
  await options.hold?.();
  if (options.release !== false) await page.mouse.up();
  if (options.shift) await page.keyboard.up("Shift");
  if (options.ctrl) await page.keyboard.up("Control");
}

const rect = (a: P, b: P): P[] => [a, b];
const loop = (x0: number, y0: number, x1: number, y1: number, clockwise: boolean): P[] => {
  const pts: P[] = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }, { x: x0, y: y0 + 2 }];
  return clockwise ? pts : [pts[0]!, pts[3]!, pts[2]!, pts[1]!, { x: x0 + 2, y: y0 }];
};

async function clickAt(page: Page, p: P, mods: { shift?: boolean; ctrl?: boolean } = {}): Promise<void> {
  if (mods.shift) await page.keyboard.down("Shift");
  if (mods.ctrl) await page.keyboard.down("Control");
  await page.mouse.click(p.x, p.y);
  if (mods.shift) await page.keyboard.up("Shift");
  if (mods.ctrl) await page.keyboard.up("Control");
}

/** Sets the six filters through the menu of the bar: exactly the kinds in `on` are switched on. */
async function setFilters(page: Page, on: readonly string[]): Promise<void> {
  await page.getByTestId("nav-filter").click();
  await expect(page.getByTestId("nav-filter-menu")).toBeVisible();
  for (const key of ["component", "body", "face", "edge", "vertex", "sketch"]) {
    const item = page.getByTestId(`nav-filter-${key}`);
    const checked = (await item.getAttribute("aria-checked")) === "true";
    if (checked !== on.includes(key)) await item.click();
    await expect(item).toHaveAttribute("aria-checked", String(on.includes(key)));
  }
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nav-filter-menu")).toHaveCount(0);
}

async function chooseTool(page: Page, tool: "window" | "freehand" | "paint"): Promise<void> {
  await page.getByTestId("nav-select-choose").click();
  await expect(page.getByTestId("nav-select-menu")).toBeVisible();
  await page.getByTestId(`nav-select-tool-${tool}`).click();
  await expect(page.getByTestId("nav-select-menu")).toHaveCount(0);
  await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", tool);
}

const NEAR: Box = { id: "near", component: "c1", min: [-20, -80, 0], max: [20, -50, 20] };
const BACK: Box = { id: "back", component: "c1", min: [-70, 10, -70], max: [70, 50, 45] };
const WALL: Box = { id: "wall", component: "c1", min: [-60, -40, 0], max: [60, -20, 80] };
const HIDDEN: Box = { id: "hidden", component: "c2", min: [-10, 40, 10], max: [10, 60, 30] };
const ARRAY_OF_TWO = [NEAR, BACK];

for (const renderer of renderers) {
  test.describe(label(renderer), () => {
    test("a frame from left to right selects what is entirely inside, from right to left also what it touches", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openMainWith(app, renderer);
      await putScene(page, ARRAY_OF_TWO, 0.45, 0.4);
      await setFilters(page, ["body"]);
      const near = await screenBox(page, NEAR.min, NEAR.max);
      const all = await screenBox(page, [-70, -80, -70], [70, 50, 45]);
      const front = await client(page, [0, -80, 10]);

      // Left to right around the small body: a solid frame with a light fill, and the tag says what it means.
      await drag(page, rect({ x: near.x0 - 8, y: near.y0 - 8 }, { x: near.x1 + 8, y: near.y1 + 8 }), {
        hold: async () => {
          const shape = page.getByTestId("select-shape");
          await expect(shape).toHaveAttribute("data-look", "enclose");
          await expect(page.getByTestId("select-frame")).toBeVisible();
          expect(await page.getByTestId("select-frame").evaluate((el) => getComputedStyle(el).strokeDasharray)).toBe("none");
          await expect(page.getByTestId("select-tag")).toContainText("Window · left to right: enclosed only");
          await expect(page.getByTestId("select-tag-result")).toContainText("Body");
        },
      });
      await expect.poll(() => selection(page)).toEqual(["body:near"]);
      await expect(page.getByTestId("select-shape")).toHaveCount(0);
      await expect(page.getByTestId("status-selection")).toContainText("Body · near");

      // Right to left over the middle of its front face: a dashed frame with hatching; the body behind it is hidden there and stays out.
      await clickAt(page, await emptyPoint(page));
      await expect.poll(() => selection(page)).toEqual([]);
      await drag(page, rect({ x: front.x + 4, y: front.y + 4 }, { x: front.x - 4, y: front.y - 4 }), {
        hold: async () => {
          await expect(page.getByTestId("select-shape")).toHaveAttribute("data-look", "touch");
          expect(await page.getByTestId("select-frame").evaluate((el) => getComputedStyle(el).strokeDasharray)).not.toBe("none");
          expect(await page.getByTestId("select-frame").evaluate((el) => getComputedStyle(el).fill)).toContain("url(");
          await expect(page.getByTestId("select-tag")).toContainText("Window · right to left: also touched");
        },
      });
      await expect.poll(() => selection(page)).toEqual(["body:near"]);

      // Right to left around everything touches both; left to right around everything encloses both.
      await drag(page, rect({ x: all.x1 + 8, y: all.y0 - 8 }, { x: all.x0 - 8, y: all.y1 + 8 }));
      await expect.poll(() => selection(page)).toEqual(["body:back", "body:near"]);
      await clickAt(page, await emptyPoint(page));
      await drag(page, rect({ x: all.x0 - 8, y: all.y0 - 8 }, { x: all.x1 + 8, y: all.y1 + 8 }));
      await expect.poll(() => selection(page)).toEqual(["body:back", "body:near"]);

      // Left to right over only half of the big body encloses nothing: the drag over it empties the selection.
      await drag(page, rect({ x: all.x0 - 8, y: all.y0 - 8 }, { x: (all.x0 + all.x1) / 2, y: all.y1 + 8 }));
      await expect.poll(() => selection(page)).toEqual([]);

      // Esc during a drag gives the old selection back; the release afterwards changes nothing.
      await clickAt(page, front);
      await expect.poll(() => selection(page)).toEqual(["body:near"]);
      await drag(page, rect({ x: all.x0 - 8, y: all.y0 - 8 }, { x: all.x1 + 8, y: all.y1 + 8 }), {
        hold: async () => {
          await expect.poll(() => selection(page)).toEqual(["body:back", "body:near"]);
          await page.keyboard.press("Escape");
          await expect(page.getByTestId("select-shape")).toHaveCount(0);
          await expect.poll(() => selection(page)).toEqual(["body:near"]);
        },
      });
      await expect.poll(() => selection(page)).toEqual(["body:near"]);
      expect(app.errors).toEqual([]);
    });

    test("a freehand loop clockwise encloses, counter-clockwise touches; the brush touches; W switches the mode and ] makes the brush bigger", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openMainWith(app, renderer);
      await putScene(page, ARRAY_OF_TWO, 0.45, 0.4);
      await setFilters(page, ["body"]);
      const near = await screenBox(page, NEAR.min, NEAR.max);
      await chooseTool(page, "freehand");
      await expect(page.getByTestId("nav-select-mode")).toHaveAccessibleName("Selection mode: Freehand");

      const [x0, y0, x1, y1] = [near.x0 - 10, near.y0 - 10, near.x1 + 10, near.y1 + 10] as const;
      await drag(page, loop(x0, y0, x1, y1, true), {
        hold: async () => {
          await expect(page.getByTestId("select-shape")).toHaveAttribute("data-look", "enclose");
          await expect(page.getByTestId("select-loop")).toBeVisible();
          await expect(page.getByTestId("select-tag")).toContainText("Freehand · clockwise: enclosed only");
        },
      });
      await expect.poll(() => selection(page)).toEqual(["body:near"]);

      await drag(page, loop(x0, y0, x1, y1, false), {
        hold: async () => {
          await expect(page.getByTestId("select-shape")).toHaveAttribute("data-look", "touch");
          await expect(page.getByTestId("select-tag")).toContainText("Freehand · counter-clockwise: also touched");
        },
      });
      // The loop lies across the visible part of the big body too.
      await expect.poll(() => selection(page)).toEqual(["body:back", "body:near"]);

      // W goes on to the brush.
      await page.keyboard.press("w");
      await expect(page.getByTestId("nav-select-mode")).toHaveAttribute("data-tool", "paint");
      await setFilters(page, ["face"]);
      const centre = await client(page, [0, -80, 10]);
      await drag(page, [{ x: centre.x - 15, y: centre.y }, { x: centre.x + 15, y: centre.y }], {
        hold: async () => {
          await expect(page.getByTestId("select-shape")).toHaveAttribute("data-look", "touch");
          await expect(page.getByTestId("select-brush")).toHaveAttribute("r", "10");
          await expect(page.getByTestId("select-trace")).toBeAttached();
          await expect(page.getByTestId("select-tag")).toContainText("Paint · touches everything the brush meets");
        },
      });
      await expect.poll(() => selection(page)).toEqual(["face:near:2"]);

      await expect(page.getByTestId("status-select")).toContainText("Brush 10 px");
      await page.keyboard.press("]");
      await expect(page.getByTestId("status-select")).toContainText("Brush 12 px");
      await page.keyboard.press("[");
      await page.keyboard.press("[");
      await expect(page.getByTestId("status-select")).toContainText("Brush 8 px");
      // A wide brush over the edge between two faces takes both.
      for (let i = 0; i < 12; i++) await page.keyboard.press("]");
      const edgeMid = await client(page, [20, -80, 10]);
      await drag(page, [{ x: edgeMid.x - 6, y: edgeMid.y }, { x: edgeMid.x + 6, y: edgeMid.y }]);
      await expect.poll(async () => (await selection(page)).length).toBeGreaterThanOrEqual(2);
      expect(app.errors).toEqual([]);
    });

    test("filters decide what a click and a frame select; Shift adds and Ctrl takes away, for clicks and for frames alike", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openMainWith(app, renderer);
      await putScene(page, ARRAY_OF_TWO, 0.45, 0.4);
      const front = await client(page, [0, -80, 10]);
      const top = await client(page, [0, -65, 20]);
      const empty = await emptyPoint(page);

      // All six on: a click chooses the most specific thing, the face.
      await clickAt(page, front);
      await expect.poll(() => selection(page)).toEqual(["face:near:2"]);
      await expect(page.getByTestId("status-selection")).toHaveText("Selection: Face · near");
      await expect(page.getByTestId("nav-filter-badge")).toHaveCount(0);

      // Shift adds, Ctrl takes away, a click on nothing clears, Shift or Ctrl on nothing keep it.
      await clickAt(page, top, { shift: true });
      await expect.poll(() => selection(page)).toEqual(["face:near:1", "face:near:2"]);
      await expect(page.getByTestId("status-selection")).toHaveText("Selection: 2 faces");
      await clickAt(page, front, { ctrl: true });
      await expect.poll(() => selection(page)).toEqual(["face:near:1"]);
      await clickAt(page, empty, { shift: true });
      await clickAt(page, empty, { ctrl: true });
      await expect.poll(() => selection(page)).toEqual(["face:near:1"]);
      await clickAt(page, empty);
      await expect.poll(() => selection(page)).toEqual([]);

      // Faces off: the click gives the body; then bodies off: the component; then components off too: nothing to select on a surface.
      await setFilters(page, ["component", "body", "edge", "sketch"]);
      await expect(page.getByTestId("nav-filter-badge")).toHaveText("4");
      await expect(page.getByTestId("status-select")).toContainText("Selectable: Component, Body, Edge, Sketch, construction");
      await clickAt(page, front);
      await expect.poll(() => selection(page)).toEqual(["body:near"]);
      await setFilters(page, ["component", "edge"]);
      await clickAt(page, front);
      await expect.poll(() => selection(page)).toEqual(["component:c1"]);
      await expect(page.getByTestId("status-selection")).toHaveText("Selection: Component · c1");
      await setFilters(page, ["edge"]);
      await clickAt(page, front);
      await expect.poll(() => selection(page)).toEqual([]);

      // Edges only: a click on an edge selects it; the face behind it does not count.
      const edge = await client(page, [20, -80, 10]);
      await clickAt(page, edge);
      await expect.poll(async () => (await selection(page)).every((s) => s.startsWith("edge:near:"))).toBe(true);
      await expect.poll(async () => (await selection(page)).length).toBe(1);

      // Frames follow the filters in the same way, and Shift and Ctrl work on frames: add everything in a frame, take a part away.
      await setFilters(page, ["body"]);
      await clickAt(page, empty);
      const near = await screenBox(page, NEAR.min, NEAR.max);
      const all = await screenBox(page, [-70, -80, -70], [70, 50, 45]);
      await drag(page, rect({ x: near.x0 - 8, y: near.y0 - 8 }, { x: near.x1 + 8, y: near.y1 + 8 }));
      await expect.poll(() => selection(page)).toEqual(["body:near"]);
      await drag(page, rect({ x: all.x1 + 8, y: all.y0 - 8 }, { x: all.x0 - 8, y: all.y1 + 8 }), { shift: true });
      await expect.poll(() => selection(page)).toEqual(["body:back", "body:near"]);
      await drag(page, rect({ x: near.x0 - 8, y: near.y0 - 8 }, { x: near.x1 + 8, y: near.y1 + 8 }), { ctrl: true });
      await expect.poll(() => selection(page)).toEqual(["body:back"]);

      // "Alle Filter einschalten" brings every kind back.
      await page.getByTestId("nav-filter").click();
      await page.getByTestId("nav-filter-reset").click();
      for (const key of ["component", "body", "face", "edge", "sketch"]) await expect(page.getByTestId(`nav-filter-${key}`)).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("nav-filter-badge")).toHaveCount(0);

      // Shift + F opens the filter menu from anywhere.
      await page.mouse.move(40, 140);
      await page.keyboard.press("Shift+F");
      await expect(page.getByTestId("nav-filter-menu")).toBeVisible();
      await page.keyboard.press("Escape");
      expect(app.errors).toEqual([]);
    });

    test("Durch auswählen goes through the hits under the pointer by their distance: Alt + wheel and the arrows, never a transparency value", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openMainWith(app, renderer);
      // From the front: a wall, and behind it a small body that cannot be seen.
      await putScene(page, [WALL, HIDDEN], 0, 0);
      // The pointer is where the middle of the hidden body appears on the screen: there the line of sight passes the wall first.
      const wall = await client(page, [0, 50, 20]);

      // Off: the click gets the wall and Alt + wheel does nothing special (no badge).
      await clickAt(page, wall);
      await expect.poll(() => selection(page)).toEqual(["face:wall:2"]);
      await expect(page.getByTestId("select-hit")).toHaveCount(0);
      await expect(page.getByTestId("nav-through")).toHaveAttribute("aria-pressed", "false");

      // On: the badge names the hit under the pointer; the hits come in the order of their distance from the camera.
      await page.getByTestId("nav-through").click();
      await expect(page.getByTestId("nav-through")).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("status-select")).toContainText("Select through");
      await page.mouse.move(wall.x + 1, wall.y + 1);
      await page.mouse.move(wall.x, wall.y);
      const badge = page.getByTestId("select-hit");
      await expect(badge).toBeVisible();
      const stack = await page.evaluate(([x, y]) => (window as unknown as Hooks).__halfcube.viewport.hitStack(x!, y!), [wall.x, wall.y]);
      expect(stack.length).toBe(4);
      expect(stack.map((h) => h.depth)).toEqual([...stack.map((h) => h.depth)].sort((a, b) => a - b));
      expect(stack.map((h) => refText(h.ref))).toEqual(["face:wall:2", "face:wall:3", "face:hidden:2", "face:hidden:3"]);
      expect(stack.map((h) => h.hidden)).toEqual([false, true, true, true]);
      await expect(badge).toHaveAttribute("data-index", "1");
      await expect(badge).toHaveAttribute("data-count", "4");
      await expect(page.getByTestId("select-hit-title")).toHaveText("Hit 1 of 4");
      await expect(page.getByTestId("select-hit-what")).toHaveText("Face · wall");
      expect(await hover(page)).toBe("face:wall:2");

      // Alt + wheel: next hit, next hit; wheel up goes back. The third is the hidden body's front face and is marked hidden.
      // The hovered hit is marked even where the wall hides it: the hidden face is tinted through the wall.
      const probeAt = { x: wall.x - 12, y: wall.y };
      const corner = await emptyPoint(page);
      await page.mouse.move(corner.x, corner.y);
      await expect.poll(() => hover(page)).toBeNull();
      await idle(page);
      const plainShot = await shootHost(page);
      const plainAt = plainShot.at(probeAt);
      const plainColour = meanColour(plainShot.image, plainAt.x, plainAt.y, 2);
      await page.mouse.move(wall.x + 1, wall.y + 1);
      await page.mouse.move(wall.x, wall.y);
      await expect(badge).toBeVisible();
      const step = async (dy: number) => {
        await page.keyboard.down("Alt");
        await page.mouse.wheel(0, dy);
        await page.keyboard.up("Alt");
      };
      await step(120);
      await expect(badge).toHaveAttribute("data-index", "2");
      await step(120);
      await expect(badge).toHaveAttribute("data-index", "3");
      await expect(badge).toHaveAttribute("data-hidden", "true");
      await expect(page.getByTestId("select-hit-what")).toHaveText("Face · hidden · hidden");
      expect(await hover(page)).toBe("face:hidden:2");
      await idle(page);
      const throughShot = await shootHost(page);
      const throughAt = throughShot.at(probeAt);
      expect(colourDistance(plainColour, meanColour(throughShot.image, throughAt.x, throughAt.y, 2)), "the hidden face is tinted through the wall").toBeGreaterThan(6);
      await step(-120);
      await expect(badge).toHaveAttribute("data-index", "2");
      await step(120);
      await expect(badge).toHaveAttribute("data-index", "3");

      // A click takes the hit that is shown.
      await page.mouse.down();
      await page.mouse.up();
      await expect.poll(() => selection(page)).toEqual(["face:hidden:2"]);

      // A pixel of movement over the same things keeps the hit that is shown; the arrows of the badge do what Alt + wheel does, and the pointer
      // can leave the view for them without losing the stack.
      await page.mouse.move(wall.x + 1, wall.y + 1);
      await expect(badge).toHaveAttribute("data-index", "3");
      await page.getByTestId("select-hit-next").click();
      await expect(badge).toHaveAttribute("data-index", "4");
      expect(await hover(page)).toBe("face:hidden:3");
      await page.getByTestId("select-hit-prev").click();
      await page.getByTestId("select-hit-prev").click();
      await expect(badge).toHaveAttribute("data-index", "2");
      expect(await hover(page)).toBe("face:wall:3");

      // Ctrl + wheel is still the zoom, also with the badge.
      await page.mouse.move(wall.x, wall.y);
      const before = await view(page);
      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -200);
      await page.keyboard.up("Control");
      await expect.poll(async () => (await view(page)).distance).not.toBe(before.distance);
      // The zoom is taken back, so the corner of the view (the empty point below) is free of bodies as in the view before it.
      await page.evaluate((v) => (window as unknown as Hooks).__halfcube.viewport.setView(v, false), before);
      await idle(page);

      // A frame also takes what is hidden while the option is on: around the hidden body, from left to right; with the option off it takes nothing.
      await setFilters(page, ["body"]);
      await clickAt(page, await emptyPoint(page));
      await expect.poll(() => selection(page)).toEqual([]);
      const hidden = await screenBox(page, HIDDEN.min, HIDDEN.max);
      await drag(page, rect({ x: hidden.x0 - 6, y: hidden.y0 - 6 }, { x: hidden.x1 + 6, y: hidden.y1 + 6 }));
      await expect.poll(() => selection(page)).toEqual(["body:hidden"]);
      await page.getByTestId("nav-through").click();
      await clickAt(page, await emptyPoint(page));
      await drag(page, rect({ x: hidden.x0 - 6, y: hidden.y0 - 6 }, { x: hidden.x1 + 6, y: hidden.y1 + 6 }));
      await expect.poll(() => selection(page)).toEqual([]);
      expect(app.errors).toEqual([]);
    });

    test("with the rest image on, the frame and the brush stay exactly where the pointer drew them, and the selection reaches the rest image", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openMainWith(app, renderer);
      await putScene(page, ARRAY_OF_TWO, 0.45, 0.4);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.setGraphics({ restSamples: 16 }));
      await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.restInfo().pipeline)).toBe(true);
      const box = (await page.getByTestId("viewport").boundingBox())!;
      const near = await screenBox(page, NEAR.min, NEAR.max);
      const topCentre = await client(page, [0, -65, 20]);
      const a = { x: near.x1 + 20, y: near.y0 - 20 };
      const b = { x: near.x0 - 20, y: near.y1 + 20 };
      const read = () =>
        page.getByTestId("select-frame").evaluate((el) => ["x", "y", "width", "height"].map((k) => Number(el.getAttribute(k))));
      await drag(page, rect(a, b), {
        hold: async () => {
          // The rest frames come while the button is held (nothing moves); the frame is page content, so it does not shift by a sub-pixel.
          await expect.poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport.restInfo().samplesDone)).toBeGreaterThan(0);
          const first = await read();
          await page.waitForTimeout(500);
          const second = await read();
          expect(second).toEqual(first);
          const expected = [Math.min(a.x, b.x) - box.x, Math.min(a.y, b.y) - box.y, Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
          second.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.6));
        },
      });
      // The tint of the selected face is in the finished rest image (not only in the first frame).
      await setFilters(page, ["face"]);
      await page.mouse.click(topCentre.x, topCentre.y);
      await expect.poll(() => selection(page)).toEqual(["face:near:1"]);
      await expect
        .poll(() => page.evaluate(() => { const r = (window as unknown as Hooks).__halfcube.viewport.restInfo(); return r.samplesDone >= r.frames && !r.waiting; }), { timeout: 60_000 })
        .toBe(true);
      const away = { x: box.x + box.width - 60, y: box.y + 60 };
      await page.mouse.move(away.x, away.y);
      await expect
        .poll(() => page.evaluate(() => { const r = (window as unknown as Hooks).__halfcube.viewport.restInfo(); return r.samplesDone >= r.frames && !r.waiting; }), { timeout: 60_000 })
        .toBe(true);
      const shot = await shootHost(page);
      const at = shot.at({ x: topCentre.x + 12, y: topCentre.y });
      const tinted = meanColour(shot.image, at.x, at.y, 2);
      await page.keyboard.press("Escape");
      await expect.poll(() => selection(page)).toEqual([]);
      await expect
        .poll(() => page.evaluate(() => { const r = (window as unknown as Hooks).__halfcube.viewport.restInfo(); return r.samplesDone >= r.frames && !r.waiting; }), { timeout: 60_000 })
        .toBe(true);
      const plainShot = await shootHost(page);
      const plain = meanColour(plainShot.image, at.x, at.y, 2);
      expect(colourDistance(tinted, plain), "the selected face is tinted in the rest image").toBeGreaterThan(6);
      expect(app.errors).toEqual([]);
    });

    test("the navigation keeps working, the highlight shows hover and selection, a selection is no undo step, the layout stays put", async ({ app }) => {
      test.setTimeout(180_000);
      const { page } = app;
      await openMainWith(app, renderer);
      await putScene(page, ARRAY_OF_TWO, 0.45, 0.4);
      const box = (await page.getByTestId("viewport").boundingBox())!;
      const empty = await emptyPoint(page);
      const topCentre = await client(page, [0, -65, 20]);
      const front = await client(page, [0, -80, 10]);

      // Hover: the face under the pointer is highlighted in the hover colour, a click in the selection colour.
      const away = { x: box.x + box.width - 60, y: box.y + 60 };
      await page.mouse.move(away.x, away.y);
      await idle(page);
      const plain = await shootHost(page);
      const probe = (shot: Awaited<ReturnType<typeof shootHost>>, p: P) => {
        const at = shot.at(p);
        return meanColour(shot.image, at.x, at.y, 2);
      };
      const plainTop = probe(plain, { x: topCentre.x + 12, y: topCentre.y });
      await page.mouse.move(topCentre.x, topCentre.y, { steps: 3 });
      await expect.poll(() => hover(page)).toBe("face:near:1");
      await idle(page);
      const hovered = probe(await shootHost(page), { x: topCentre.x + 12, y: topCentre.y });
      expect(colourDistance(plainTop, hovered), "the hovered face is tinted").toBeGreaterThan(6);
      await page.mouse.click(topCentre.x, topCentre.y);
      await expect.poll(() => selection(page)).toEqual(["face:near:1"]);
      await page.mouse.move(away.x, away.y);
      await expect.poll(() => hover(page)).toBeNull();
      await idle(page);
      const selected = probe(await shootHost(page), { x: topCentre.x + 12, y: topCentre.y });
      expect(colourDistance(plainTop, selected), "the selected face is tinted").toBeGreaterThan(6);
      expect(colourDistance(hovered, selected), "selection and hover look different").toBeGreaterThan(3);

      // A selection is not a document change: nothing is dirty, Ctrl + Z does not touch it, and it keeps its selection.
      expect((await readDocument(page)).dirty).toBe(false);
      await page.keyboard.press("Control+z");
      await expect.poll(() => selection(page)).toEqual(["face:near:1"]);
      expect((await readDocument(page)).dirty).toBe(false);

      // Navigation: a plain left drag selects and leaves the camera alone; Alt + left drag orbits; the middle button pans; the wheel zooms.
      const v0 = await view(page);
      await drag(page, rect(empty, { x: empty.x + 120, y: empty.y + 80 }));
      expect(await view(page)).toEqual(v0);
      await expect.poll(() => selection(page)).toEqual([]);
      await clickAt(page, front);
      await expect.poll(() => selection(page)).toEqual(["face:near:2"]);
      await page.keyboard.down("Alt");
      await drag(page, rect(empty, { x: empty.x + 120, y: empty.y + 60 }));
      await page.keyboard.up("Alt");
      const v1 = await view(page);
      expect(v1.azimuth).not.toBe(v0.azimuth);
      await expect.poll(() => selection(page), "an orbit leaves the selection alone").toEqual(["face:near:2"]);
      await page.mouse.move(empty.x, empty.y);
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(empty.x + 80, empty.y + 40, { steps: 4 });
      await page.mouse.up({ button: "middle" });
      const v2 = await view(page);
      expect(v2.target).not.toEqual(v1.target);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, -240);
      await expect.poll(async () => (await view(page)).distance).not.toBe(v2.distance);

      // The orbit mode of the bar: a left drag orbits, no frame is drawn, and the selection stays.
      const v3 = await view(page);
      await page.getByTestId("nav-orbit").click();
      await drag(page, rect(empty, { x: empty.x + 100, y: empty.y + 30 }), { hold: async () => expect(await page.getByTestId("select-shape").count()).toBe(0) });
      await page.getByTestId("nav-orbit").click();
      expect((await view(page)).azimuth).not.toBe(v3.azimuth);
      await expect.poll(() => selection(page)).toEqual(["face:near:2"]);

      // Esc clears a selection.
      await page.mouse.move(empty.x, empty.y);
      await page.keyboard.press("Escape");
      await expect.poll(() => selection(page)).toEqual([]);

      // The layout does not move when the buttons are used: the bar, the status bar, the tree, the timeline, the view.
      const targets: Targets = {
        navbar: page.getByTestId("navbar"),
        viewport: page.getByTestId("viewport"),
        tree: page.getByTestId("browser-tree"),
        timeline: page.getByTestId("timeline"),
        statusBar: page.getByTestId("status-bar"),
        unit: page.getByTestId("status-unit"),
        version: page.getByTestId("version"),
        modeButton: page.getByTestId("nav-select-mode"),
        chooseButton: page.getByTestId("nav-select-choose"),
        filterButton: page.getByTestId("nav-filter"),
        throughButton: page.getByTestId("nav-through"),
        orbitButton: page.getByTestId("nav-orbit"),
      };
      const before = await snapshot(page, targets);
      await page.getByTestId("nav-select-mode").click();
      await page.getByTestId("nav-select-mode").click();
      await setFilters(page, ["face", "edge"]);
      await page.getByTestId("nav-through").click();
      await page.keyboard.press("]");
      const during = await snapshot(page, targets);
      expectNothingMoved(before, during, "selection switched to freehand-then-paint, two filters off, through on", { all: [] });
      await setFilters(page, ["component", "body", "face", "edge", "sketch"]);
      await page.getByTestId("nav-through").click();
      await page.getByTestId("nav-select-mode").click();
      expectNothingMoved(before, await snapshot(page, targets), "everything back to the start values");
      expect(app.errors).toEqual([]);
    });
  });
}

test.describe("with a body the engine made", () => {
  test("a click selects a face of an extruded block, Esc clears it, and the status bar names it", async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openMainWith(app, "auto");
    await makeSketchWithRectangle(page, 40, 25);
    await extrudeWithDialog(page, "10");
    await expect.poll(async () => (await readDocument(page)).volumes.length).toBe(1);
    await idle(page);
    const top = await client(page, [20, 12.5, 10]);
    const dirtyBefore = (await readDocument(page)).dirty;
    await page.mouse.click(top.x, top.y);
    await expect.poll(async () => (await selection(page)).length).toBe(1);
    expect((await selection(page))[0]).toMatch(/^face:/);
    await expect(page.getByTestId("status-selection")).toContainText("Face");
    expect((await readDocument(page)).dirty).toBe(dirtyBefore);
    await page.getByTestId("nav-filter").click();
    await page.getByTestId("nav-filter-face").click();
    await page.keyboard.press("Escape");
    await page.mouse.click(top.x, top.y);
    await expect.poll(async () => (await selection(page))[0]).toMatch(/^body:/);
    await page.mouse.move(40, 140);
    await page.keyboard.press("Escape");
    await expect.poll(() => selection(page)).toEqual([]);
    expect(app.errors).toEqual([]);
  });

  test("the buttons are switched off while a sketch is open and come back with it", async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await openMainWith(app, "auto");
    await expect(page.getByTestId("nav-through")).toHaveAttribute("aria-disabled", "false");
    await page.getByTestId("tool-sketch").click();
    await page.getByTestId("tree-row-plane:xy").click();
    await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
    for (const id of ["nav-select-mode", "nav-select-choose", "nav-filter", "nav-through"]) await expect(page.getByTestId(id)).toHaveAttribute("aria-disabled", "true");
    await page.getByTestId("finish-sketch").click();
    await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
    for (const id of ["nav-select-mode", "nav-select-choose", "nav-filter", "nav-through"]) await expect(page.getByTestId(id)).toHaveAttribute("aria-disabled", "false");
    expect(app.errors).toEqual([]);
  });
});

test.describe("the text of the menu and the tag is shown whole", () => {
  async function openLang(app: AppUnderTest, lang: "de" | "en"): Promise<void> {
    await app.open(`?screen=main&lang=${lang}`);
    await expect(app.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
    await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
    await app.page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
  }

  for (const lang of ["en", "de"] as const) {
    test(`the hints of the selection modes wrap inside the menu and are not cut (${lang === "de" ? "German" : "English"}, narrowest window)`, async ({ app }) => {
      const { page } = app;
      await openLang(app, lang);
      await app.setWidth(960);
      await page.getByTestId("nav-select-choose").click();
      const menu = page.getByTestId("nav-select-menu");
      await expect(menu).toBeVisible();
      const report = await menu.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const entries = Array.from(el.querySelectorAll<HTMLElement>("[role=menuitemradio]")).map((item) => {
          const hint = item.querySelector("small");
          const hintBox = hint?.getBoundingClientRect();
          const itemBox = item.getBoundingClientRect();
          return {
            id: item.getAttribute("data-testid"),
            hasHint: hint !== null,
            hintLines: hint && hintBox ? Math.round(hintBox.height / parseFloat(getComputedStyle(hint).lineHeight)) : 0,
            hintRight: hintBox?.right ?? 0,
            itemClipX: item.scrollWidth - item.clientWidth,
            itemClipY: item.scrollHeight - item.clientHeight,
            hintBottomInItem: hintBox ? hintBox.bottom <= itemBox.bottom + 0.5 : true,
            hintInsideItem: hintBox ? hintBox.right <= itemBox.right + 0.5 && hintBox.left >= itemBox.left - 0.5 : true,
          };
        });
        const window = { width: innerWidth, height: innerHeight };
        return { entries, menuClipX: el.scrollWidth - el.clientWidth, inWindow: box.left >= 0 && box.right <= window.width && box.top >= 0 && box.bottom <= window.height, menuRight: box.right };
      });
      expect(report.entries).toHaveLength(3);
      expect(report.inWindow, "the menu lies inside the window").toBe(true);
      expect(report.menuClipX, "the menu is not cut on the right").toBeLessThanOrEqual(1);
      for (const e of report.entries) {
        expect(e.hasHint, `${e.id} has its hint`).toBe(true);
        expect(e.itemClipX, `${e.id}: text cut on the right`).toBeLessThanOrEqual(1);
        expect(e.itemClipY, `${e.id}: text cut at the bottom`).toBeLessThanOrEqual(1);
        expect(e.hintInsideItem && e.hintBottomInItem, `${e.id}: the hint lies inside its entry`).toBe(true);
        expect(e.hintRight, `${e.id}: the hint ends inside the menu`).toBeLessThanOrEqual(report.menuRight);
      }
      // The two long hints really needed more than one line (they were cut off before).
      const lines = Object.fromEntries(report.entries.map((e) => [e.id, e.hintLines]));
      expect(lines["nav-select-tool-window"], "the hint of Window wraps").toBeGreaterThan(1);
      expect(lines["nav-select-tool-freehand"], "the hint of Freehand wraps").toBeGreaterThan(1);
      // Every text is whole in the DOM as well.
      for (const hint of await menu.locator("small").all()) await expectNotTruncated(hint, "hint of a selection mode");
      expect(app.errors).toEqual([]);
    });
  }

  test("a long result in the tag grows or wraps and stays inside the view, in the middle and at both edges, at the narrowest width", async ({ app }) => {
    test.setTimeout(150_000);
    const { page } = app;
    await openLang(app, "de");
    await app.setWidth(960);
    await putScene(page, ARRAY_OF_TWO, 0.45, 0.4);
    await setFilters(page, ["component", "body", "face", "edge", "sketch"]);
    const all = await screenBox(page, [-70, -80, -70], [70, 50, 45]);
    const host = await page.getByTestId("viewport").boundingBox();
    if (!host) throw new Error("no 3D view");

    const tagReport = () =>
      page.getByTestId("select-tag").evaluate((tag) => {
        const r = tag.getBoundingClientRect();
        const view = (document.querySelector("[data-testid=select-overlay]") as Element).getBoundingClientRect();
        const outside = Array.from(tag.children).filter((k) => {
          const b = k.getBoundingClientRect();
          return b.right > r.right + 0.5 || b.left < r.left - 0.5 || b.bottom > r.bottom + 0.5 || b.top < r.top - 0.5;
        });
        return {
          text: tag.textContent ?? "",
          result: tag.querySelector("[data-testid=select-tag-result]")?.textContent ?? "",
          inView: r.left >= view.left - 0.5 && r.right <= view.right + 0.5 && r.top >= view.top - 0.5 && r.bottom <= view.bottom + 0.5,
          clipX: tag.scrollWidth - tag.clientWidth,
          clipY: tag.scrollHeight - tag.clientHeight,
          childrenOutside: outside.map((k) => k.tagName),
          width: r.width,
        };
      });

    // Three drags: the end of the drag (where the tag is) in the middle, at the right edge and at the left edge of the view. They start at the
    // bottom (the axis navigator sits at the top right of the view and would take a drag that starts there).
    const ends: [string, P, P][] = [
      ["middle", { x: all.x1 + 8, y: all.y1 + 8 }, { x: all.x0 - 8, y: all.y0 - 8 }],
      ["right edge", { x: all.x0 - 8, y: all.y1 + 8 }, { x: host.x + host.width - 6, y: all.y0 - 8 }],
      ["left edge", { x: all.x1 + 8, y: all.y1 + 8 }, { x: host.x + 6, y: all.y0 - 8 }],
    ];
    let longest = "";
    for (const [name, from, to] of ends) {
      await drag(page, rect(from, to), {
        hold: async () => {
          await expect(page.getByTestId("select-tag")).toBeVisible();
          const report = await tagReport();
          if (report.result.length > longest.length) longest = report.result;
          expect(report.inView, `${name}: the tag lies inside the view`).toBe(true);
          expect(report.clipX, `${name}: the text of the tag sticks out to the right`).toBeLessThanOrEqual(1);
          expect(report.clipY, `${name}: the text of the tag sticks out at the bottom`).toBeLessThanOrEqual(1);
          expect(report.childrenOutside, `${name}: parts of the tag lie outside its frame`).toEqual([]);
        },
      });
      await clickAt(page, await emptyPoint(page));
    }
    // The scene gives a result of several kinds ("1 Komponente, 2 Körper, ..."): the case that overflowed.
    expect(longest.split(",").length, `the longest result was "${longest}"`).toBeGreaterThanOrEqual(2);
    expect(app.errors).toEqual([]);
  });
});
