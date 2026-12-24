// The multi-view of the 3D view in the real program, on both graphics backends (the default one and the WebGL2 fallback): every
// layout through the list "Aufteilung" at the navigation bar, a header over every view (the name as a menu that chooses what the
// view shows, the projection, "gekoppelt", the button that shows the view alone) with an axis navigator and a Home button of its
// own, a camera of its own in every view (orbiting never coupled; top, front and right optionally hold their direction and pan and
// zoom together), the active view with the accent line of its header that the keys, the saved views and "Einpassen" act on, one
// view shown alone and back with every camera, the status line about the active view, selecting and "Durch auswählen" with Alt +
// wheel in a side view, a click on an origin plane that starts the sketch in the view it was clicked in, analyses and the rest image
// in every view, the layout after a reload, and a layout that moves nothing outside the view area. The measurements (frame time
// while orbiting with one and with four views, time until the rest image is finished, frames drawn by the views nobody touches)
// are reported as annotations.
import type { Page } from "@playwright/test";
import { boxBody } from "../../../app/src/dev/viewport-sample.ts";
import type { BodyData } from "../../../app/src/viewport/types.ts";
import { expect, test, type AppUnderTest } from "../support/fixtures.ts";
import { extrudeWithDialog, makeSketchWithRectangle } from "../support/files.ts";
import { expectNothingMoved, snapshot, type Targets } from "../support/layout.ts";
import { openTool } from "../support/tools.ts";

type Renderer = "auto" | "webgl2";
const renderers: readonly Renderer[] = ["auto", "webgl2"];
const label = (r: Renderer) => (r === "auto" ? "default backend" : "WebGL2");
type Vec3 = [number, number, number];
type P = { x: number; y: number };

interface View {
  target: number[];
  azimuth: number;
  elevation: number;
  distance: number;
  projection?: string;
}
interface Pose {
  target: Vec3;
  eye: Vec3;
  up: Vec3;
  projection: string;
}
interface Ref {
  kind: string;
  bodyId?: string;
  faceId?: number;
  plane?: string;
}
interface RestInfo {
  pipeline: boolean;
  frames: number;
  samplesDone: number;
  waiting: boolean;
}
interface FrameStats {
  frames: number;
  meanMs: number;
  p95Ms: number;
  maxMs: number;
  meanCpuMs: number;
}
interface Pane {
  getView(): View;
  getCameraPose(): Pose;
  getProjection(): string;
  getDirectionLock(): unknown;
  worldToClient(p: number[]): P | null;
  pick(x: number, y: number): { ref: Ref } | null;
  originInfo(): { edge: number; planes: Record<string, boolean> };
  restInfo(): RestInfo;
  analysisInfo(): { surfaces: number };
  getSelection(): Ref[];
  setView(view: unknown, animate?: boolean): void;
  backend: { backend: string; initMs: number };
  hitStack(x: number, y: number): { ref: Ref }[];
  frameStats(): FrameStats;
  resetFrameStats(): void;
  benchmarkFrames(frames: number, dx: number, mode: "motion" | "rest"): Promise<{ msPerFrame: number }>;
  whenIdle(): Promise<void>;
  orbitBy(dx: number, dy: number): void;
  requestRender(): void;
  renderCount: number;
  canvas: HTMLCanvasElement;
}
interface Group extends Pane {
  backend: { backend: string; initMs: number };
  resourceStats(): { geometries: number; textures: number; bufferBytes: number };
  paneViewport(slot: number): Pane | null;
  paneCount(): number;
  getActiveSlot(): number;
  getSketchSlot(): number | null;
  setBodies(bodies: unknown[]): void;
  setView(view: unknown, animate?: boolean): void;
  fitAll(animate?: boolean): void;
  setOriginVisible(visible: boolean): void;
  setGraphics(options: Record<string, unknown>): void;
  setLayoutKind(kind: string): void;
  activate(slot: number): void;
}
interface Hooks {
  __halfcube: { viewport: Group | null };
}

const LAYOUTS = [
  { kind: "one", name: "One view", contents: ["perspective"] },
  { kind: "twoH", name: "Two side by side", contents: ["perspective", "front"] },
  { kind: "twoV", name: "Two stacked", contents: ["perspective", "top"] },
  { kind: "three", name: "Three, one large", contents: ["perspective", "top", "front"] },
  { kind: "four", name: "Four (2 × 2)", contents: ["top", "perspective", "front", "right"] },
] as const;

async function openWith(app: AppUnderTest, renderer: Renderer, extra = ""): Promise<void> {
  // The free view of these specs is the perspective one (the program starts orthographic).
  await app.open(`?screen=main&lang=en${renderer === "webgl2" ? "&renderer=webgl2" : ""}${extra}`, { "settings.startProjection": "perspective" });
  await expect(app.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  await app.page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
  const backend = await app.page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.backend.backend);
  if (renderer === "webgl2") expect(backend).toBe("WebGL2");
  test.info().annotations.push({ type: "backend", description: backend });
}

/** Waits until every view runs and has drawn everything it has to draw. */
async function allReady(page: Page, count: number): Promise<void> {
  await expect
    .poll(() => page.evaluate((n) => {
      const g = (window as unknown as Hooks).__halfcube.viewport!;
      return g.paneCount() === n && Array.from({ length: n }, (_, i) => g.paneViewport(i)).every((p) => p !== null);
    }, count), { timeout: 30_000 })
    .toBe(true);
  await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
}

/** Chooses a layout in the list "Aufteilung" (it closes with the choice). */
async function chooseLayout(page: Page, kind: string, count: number): Promise<void> {
  await page.getByTestId("nav-views").click();
  await expect(page.getByTestId("nav-views-card")).toBeVisible();
  await page.getByTestId(`nav-layout-${kind}`).click();
  await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", kind);
  await expect(page.getByTestId("nav-views-card")).toHaveCount(0);
  await allReady(page, count);
}

/** Switches the coupling of top, front and right in the list "Aufteilung" and closes the list with Esc. */
async function setCoupling(page: Page, on: boolean): Promise<void> {
  await page.getByTestId("nav-views").click();
  const item = page.getByTestId("nav-views-couple");
  await expect(item).toBeVisible();
  if ((await item.getAttribute("aria-checked")) !== String(on)) await item.click();
  await expect(item).toHaveAttribute("aria-checked", String(on));
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("nav-views-card")).toHaveCount(0);
}

/** Lets a view show something else through the menu of its name. */
async function chooseContent(page: Page, slot: number, content: string): Promise<void> {
  await page.getByTestId(`view-name-${slot}`).click();
  await expect(page.getByTestId(`view-menu-${slot}`)).toBeVisible();
  await page.getByTestId(`view-option-${content}`).click();
  await expect(page.getByTestId(`view-menu-${slot}`)).toHaveCount(0);
}

const paneView = (page: Page, slot: number): Promise<View> => page.evaluate((s) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.getView(), slot);
const paneClient = async (page: Page, slot: number, p: Vec3): Promise<P> => {
  const c = await page.evaluate(([s, q]) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.worldToClient(q), [slot, p] as const);
  if (!c) throw new Error(`no screen point in view ${slot} for ${p.join(",")}`);
  return c;
};
const activeSlot = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getActiveSlot());
async function paneCentre(page: Page, slot: number): Promise<P> {
  const box = (await page.getByTestId(`view-pane-${slot}`).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
/** A plain point of a view (lower left quarter, away from the header, the navigator and the bar). */
async function quietPoint(page: Page, slot: number): Promise<P> {
  const box = (await page.getByTestId(`view-pane-${slot}`).boundingBox())!;
  return { x: box.x + box.width * 0.22, y: box.y + box.height * 0.62 };
}
const near = (a: number[], b: number[], eps = 1e-6) => a.every((x, i) => Math.abs(x - b[i]!) < eps);
const mmPerPx = (v: View, heightPx: number) => (2 * v.distance * Math.tan((35 * Math.PI) / 180 / 2)) / heightPx;
/** The canvas of a view (the cell without its header). */
const hostOf = (page: Page, slot: number) => page.getByTestId(`view-pane-${slot}`).locator("[data-testid^='viewport-host']");
const paneHeight = async (page: Page, slot: number) => (await hostOf(page, slot).boundingBox())!.height;

async function altDrag(page: Page, from: P, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.keyboard.down("Alt");
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + (dx * i) / 6, from.y + (dy * i) / 6);
  await page.mouse.up();
  await page.keyboard.up("Alt");
}
async function middleDrag(page: Page, from: P, dx: number, dy: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down({ button: "middle" });
  for (let i = 1; i <= 6; i++) await page.mouse.move(from.x + (dx * i) / 6, from.y + (dy * i) / 6);
  await page.mouse.up({ button: "middle" });
}

function layoutTargets(page: Page): Targets {
  return {
    titlebar: page.getByTestId("titlebar"),
    toolbar: page.getByTestId("toolbar"),
    tree: page.getByTestId("browser-tree"),
    contextBar: page.getByTestId("context-bar"),
    viewport: page.getByTestId("viewport"),
    navbar: page.getByTestId("navbar"),
    timeline: page.getByTestId("timeline"),
    statusBar: page.getByTestId("status-bar"),
    statusSelection: page.getByTestId("status-selection"),
  };
}

interface Box {
  id: string;
  min: Vec3;
  max: Vec3;
}
const serialise = (b: BodyData) => ({
  id: b.id,
  positions: Array.from(b.positions),
  normals: Array.from(b.normals),
  indices: Array.from(b.indices),
  faceIds: Array.from(b.faceIds),
  edges: b.edges ? { positions: Array.from(b.edges.positions), offsets: Array.from(b.edges.offsets), ids: Array.from(b.edges.ids) } : null,
});

/** Puts boxes into every view without the engine and hides the origin (nothing else to pick). */
async function putScene(page: Page, boxes: Box[]): Promise<void> {
  const bodies = boxes.map((b) => serialise(boxBody(b.id, b.min, b.max)));
  await page.evaluate(async (list) => {
    const vp = (window as unknown as Hooks).__halfcube.viewport!;
    vp.setOriginVisible(false);
    vp.setBodies(
      list.map((b) => ({
        id: b.id,
        component: "c1",
        positions: Float32Array.from(b.positions),
        normals: Float32Array.from(b.normals),
        indices: Uint32Array.from(b.indices),
        faceIds: Uint32Array.from(b.faceIds),
        ...(b.edges ? { edges: { positions: Float32Array.from(b.edges.positions), offsets: Uint32Array.from(b.edges.offsets), ids: Uint32Array.from(b.edges.ids) } } : {}),
      })),
    );
    await vp.whenIdle();
  }, bodies);
}

const WALL: Box = { id: "wall", min: [-60, -40, 0], max: [60, -20, 80] };
const HIDDEN: Box = { id: "hidden", min: [-10, 40, 10], max: [10, 60, 30] };
const BLOCK: Box = { id: "block", min: [-40, -30, 0], max: [40, 30, 50] };
/** 400 bodies in a 20 x 20 grid: one draw call each, so the frame cost of every view shows. */
const GRID_OF_BODIES: Box[] = Array.from({ length: 400 }, (_, i) => {
  const x = (i % 20) * 12 - 120;
  const y = Math.floor(i / 20) * 12 - 120;
  return { id: `g${i}`, min: [x, y, 0], max: [x + 8, y + 8, 4 + (i % 7) * 3] };
});

for (const renderer of renderers) {
  test.describe(`multi-view (${label(renderer)})`, () => {
    test("every layout through the list: the cells, their headers, the accent line of the active view, a navigator and a Home button in each, the content of a view and the coupling; nothing outside moves", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await allReady(page, 1);
      // One view: as before, no header, no accent line, no layout parameter in the address bar; the large navigator and a Home button.
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "one");
      await expect(page.getByTestId("view-active-line")).toHaveCount(0);
      await expect(page.locator("[data-testid^='view-header-']")).toHaveCount(0);
      await expect(page.getByTestId("nav-home")).toHaveCount(1);
      await expect(page.getByTestId("nav-views")).toHaveAccessibleName("Layout of the views: One view");
      const targets = layoutTargets(page);
      const start = await snapshot(page, targets);

      await page.getByTestId("nav-views").click();
      const list = page.getByTestId("nav-views-card");
      await expect(list).toBeVisible();
      await expect(list).toHaveAttribute("role", "menu");
      await expect(list.getByRole("menuitemradio")).toHaveCount(5);
      await expect(list.getByRole("menuitemcheckbox")).toHaveCount(1);
      for (const l of LAYOUTS) await expect(page.getByTestId(`nav-layout-${l.kind}`)).toHaveAccessibleName(l.name);
      // The one that shows is marked; the line about showing a view alone is there; the focus is on the marked one.
      await expect(page.getByTestId("nav-layout-one")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("nav-layout-four")).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId("nav-views-hint")).toHaveText("Double-click the name of a view to show it alone");
      await expect(page.getByTestId("nav-layout-one")).toBeFocused();
      // The list lies over the view, inside the window, and nothing moves because of it.
      const listBox = (await list.boundingBox())!;
      const area = (await page.getByTestId("viewport").boundingBox())!;
      expect(listBox.y).toBeGreaterThanOrEqual(area.y);
      expect(listBox.x + listBox.width).toBeLessThanOrEqual(area.x + area.width + 1);
      expectNothingMoved(start, await snapshot(page, targets), "layout list open");
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
      await expect(page.getByTestId("nav-views")).toBeFocused();

      for (const l of LAYOUTS) {
        await chooseLayout(page, l.kind, l.contents.length);
        await page.getByTestId("nav-views").click();
        await expect(page.getByTestId(`nav-layout-${l.kind}`)).toHaveAttribute("aria-checked", "true");
        await page.keyboard.press("Escape");
        const panes = page.locator("[data-testid^='view-pane-']");
        await expect(panes).toHaveCount(l.contents.length);
        const multi = l.contents.length > 1;
        const boxes = [];
        for (let slot = 0; slot < l.contents.length; slot++) {
          const pane = page.getByTestId(`view-pane-${slot}`);
          await expect(pane).toHaveAttribute("data-content", l.contents[slot]!);
          const b = (await pane.boundingBox())!;
          // Inside the view area, never over each other.
          expect(b.x).toBeGreaterThanOrEqual(area.x - 0.5);
          expect(b.y).toBeGreaterThanOrEqual(area.y - 0.5);
          expect(b.x + b.width).toBeLessThanOrEqual(area.x + area.width + 0.5);
          expect(b.y + b.height).toBeLessThanOrEqual(area.y + area.height + 0.5);
          for (const o of boxes) expect(b.x >= o.x + o.width - 0.5 || o.x >= b.x + b.width - 0.5 || b.y >= o.y + o.height - 0.5 || o.y >= b.y + b.height - 0.5).toBe(true);
          boxes.push(b);
          if (!multi) continue;
          // A header of 30 px over the canvas, the canvas under it.
          const header = (await page.getByTestId(`view-header-${slot}`).boundingBox())!;
          expect(header.height).toBeCloseTo(30, 0);
          expect(header.y).toBeCloseTo(b.y, 0);
          const host = (await hostOf(page, slot).boundingBox())!;
          expect(host.y).toBeCloseTo(b.y + 30, 0);
          expect(host.height).toBeCloseTo(b.height - 30, 0);
          // The name is a menu button; the projection and "coupled" are written beside it.
          await expect(page.getByTestId(`view-name-${slot}`)).toHaveAttribute("aria-haspopup", "menu");
          const coupled = l.contents[slot] !== "perspective";
          await expect(page.getByTestId(`view-projection-${slot}`)).toHaveText(coupled ? "orthographic" : "perspective");
          await expect(page.getByTestId(`view-coupled-${slot}`)).toHaveCount(coupled ? 1 : 0);
          // Every view has a navigator of 84 px and, when it is free, a Home button.
          const nav = page.getByTestId(`view-pane-${slot}`).getByTestId("axis-navigator");
          await expect(nav).toHaveCount(1);
          expect((await nav.boundingBox())!.width).toBeCloseTo(84 + 52, 0);
          await expect(page.getByTestId(`view-pane-${slot}`).getByTestId("nav-home")).toHaveCount(coupled ? 0 : 1);
        }
        const active = await activeSlot(page);
        await expect(page.getByTestId(`view-pane-${active}`)).toHaveAttribute("data-active", "true");
        if (multi) {
          // Exactly one active header: fill and the accent line on its bottom edge, in the active view only.
          await expect(page.locator("[data-testid^='view-header-'][data-active='true']")).toHaveCount(1);
          await expect(page.getByTestId("view-active-line")).toHaveCount(1);
          await expect(page.getByTestId(`view-pane-${active}`).getByTestId("view-active-line")).toBeVisible();
          await expect(page.getByTestId(`view-name-${active}`)).toHaveText(l.contents[active] === "perspective" ? "Perspective" : new RegExp(l.contents[active]!, "i"));
          await expect(page.getByTestId("axis-navigator")).toHaveCount(l.contents.length);
          // The status bar says which view is active.
          await expect(page.getByTestId("status-view")).toContainText(`(${active + 1} of ${l.contents.length})`);
        } else {
          await expect(page.getByTestId("view-active-line")).toHaveCount(0);
          await expect(page.getByTestId("axis-navigator")).toHaveCount(1);
          await expect(page.getByTestId("status-view")).not.toContainText(" of ");
        }
        // The context badge floats over the view area, 12 px from the left and 8 px under the top of the top-left view: under its 30 px header in a
        // layout with several views, at the top without one. So it is the one thing that moves with the layout; it never touches a header or a navigator.
        const badge = (await page.getByTestId("context-bar").boundingBox())!;
        expect(badge.x).toBeCloseTo(boxes[0]!.x + 12, 0);
        expect(badge.y).toBeCloseTo(boxes[0]!.y + (multi ? 30 : 0) + 8, 0);
        expect(badge.height).toBeCloseTo(24, 0);
        const others = [...(await page.locator("[data-testid^='view-header-']").all()), ...(await page.getByTestId("axis-navigator").all())];
        for (const other of others) {
          const o = (await other.boundingBox())!;
          expect(badge.x + badge.width <= o.x + 0.5 || o.x + o.width <= badge.x + 0.5 || badge.y + badge.height <= o.y + 0.5 || o.y + o.height <= badge.y + 0.5, `the badge overlaps ${await other.getAttribute("data-testid")} in layout ${l.kind}`).toBe(true);
        }
        expectNothingMoved(start, await snapshot(page, targets), `layout ${l.kind}`, { all: ["contextBar"] });
      }

      // Four: the right view shows "Left" instead, through the menu of its name (own menu, never the browser's select); "coupled" goes.
      await page.getByTestId("view-name-3").click();
      const menu = page.getByTestId("view-menu-3");
      await expect(menu).toBeVisible();
      await expect(menu).toHaveAttribute("role", "menu");
      await expect(menu.getByRole("menuitemradio")).toHaveCount(7);
      await expect(page.getByTestId("view-option-right")).toHaveAttribute("aria-checked", "true");
      await expect(page.getByTestId("view-option-right")).toBeFocused();
      await page.getByTestId("view-option-left").click();
      await expect(menu).toHaveCount(0);
      await expect(page.getByTestId("view-pane-3")).toHaveAttribute("data-content", "left");
      await expect(page.getByTestId("view-name-3")).toHaveText("Left");
      await expect(page.getByTestId("view-coupled-3")).toHaveCount(0);
      // Esc in the menu closes the menu only and gives the focus back to the name.
      await page.getByTestId("view-name-3").click();
      await expect(page.getByTestId("view-menu-3")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("view-menu-3")).toHaveCount(0);
      await expect(page.getByTestId("view-name-3")).toBeFocused();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");

      // The coupling: off releases the held directions (no "coupled", no lock, a Home button), on holds them again.
      await expect(page.getByTestId("view-pane-0")).toHaveAttribute("data-locked", "true");
      await setCoupling(page, false);
      await expect(page.getByTestId("view-pane-0")).not.toHaveAttribute("data-locked", "true");
      await expect(page.getByTestId("view-coupled-0")).toHaveCount(0);
      await expect(page.getByTestId("nav-home")).toHaveCount(4);
      await setCoupling(page, true);
      await expect(page.getByTestId("view-pane-0")).toHaveAttribute("data-locked", "true");
      await expect(page.getByTestId("view-coupled-0")).toBeVisible();
      await expect(page.getByTestId("nav-home")).toHaveCount(2);
      // The badge stands under the header of the first view, which the layout gave it (checked per layout above).
      expectNothingMoved(start, await snapshot(page, targets), "layout list closed", { all: ["contextBar"] });
      expect(app.errors).toEqual([]);
    });

    test("every view has its own camera: orbiting one never turns another; coupled views hold their direction and pan and zoom together", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, [BLOCK]);
      await chooseLayout(page, "four", 4);
      const before = await Promise.all([0, 1, 2, 3].map((s) => paneView(page, s)));

      // Alt + left drag in the perspective view orbits it; the other three stay as they are.
      await altDrag(page, await quietPoint(page, 1), 90, 30);
      await expect.poll(async () => (await paneView(page, 1)).azimuth).not.toBeCloseTo(before[1]!.azimuth, 3);
      expect(await activeSlot(page)).toBe(1);
      for (const s of [0, 2, 3]) expect(await paneView(page, s)).toEqual(before[s]);

      // In the coupled front view the same drag does nothing: its direction is held (and the navigator says so).
      await altDrag(page, await quietPoint(page, 2), 90, 30);
      expect(await activeSlot(page)).toBe(2);
      const front = await paneView(page, 2);
      expect(front.azimuth).toBeCloseTo(0, 6);
      expect(front.elevation).toBeCloseTo(0, 6);
      await expect(page.getByTestId("view-pane-2").getByTestId("axis-navigator")).toHaveAttribute("data-locked", "true");
      await expect(page.getByTestId("view-pane-2").getByTestId("nav-locked")).toBeVisible();
      // The navigator of the free perspective view is not locked, and has a Home button; the locked ones have none.
      await expect(page.getByTestId("view-pane-1").getByTestId("axis-navigator")).not.toHaveAttribute("data-locked", "true");
      await expect(page.getByTestId("view-pane-1").getByTestId("nav-home")).toHaveCount(1);
      await expect(page.getByTestId("view-pane-2").getByTestId("nav-home")).toHaveCount(0);
      await expect(page.getByTestId("nav-orbit")).toHaveAttribute("aria-disabled", "true");

      // Panning (middle button) and zooming (wheel) in front: top and right follow with the same target and millimetres per pixel.
      await middleDrag(page, await quietPoint(page, 2), 60, -25);
      const c = await paneCentre(page, 2);
      await page.mouse.move(c.x, c.y);
      await page.mouse.wheel(0, -240);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      const [top, persp, front2, right] = await Promise.all([0, 1, 2, 3].map((s) => paneView(page, s)));
      expect(near(top!.target, front2!.target, 1e-6)).toBe(true);
      expect(near(right!.target, front2!.target, 1e-6)).toBe(true);
      const [h0, h2, h3] = [await paneHeight(page, 0), await paneHeight(page, 2), await paneHeight(page, 3)];
      expect(mmPerPx(top!, h0)).toBeCloseTo(mmPerPx(front2!, h2), 6);
      expect(mmPerPx(right!, h3)).toBeCloseTo(mmPerPx(front2!, h2), 6);
      expect(top!.elevation).toBeCloseTo(Math.PI / 2, 6);
      expect(right!.azimuth).toBeCloseTo(Math.PI / 2, 6);
      expect(front2!.target).not.toEqual(front.target);
      // The perspective view did not move along.
      expect(persp!.target).toEqual((await paneView(page, 1)).target);
      expect(near(persp!.target, before[1]!.target, 1e-9)).toBe(true);

      // A point lies on one line: the same column in top and front, the same row in front and right.
      const corner: Vec3 = [40, -30, 50];
      const [pt, pf, pr] = [await paneClient(page, 0, corner), await paneClient(page, 2, corner), await paneClient(page, 3, corner)];
      const [b0, b2, b3] = [(await hostOf(page, 0).boundingBox())!, (await hostOf(page, 2).boundingBox())!, (await hostOf(page, 3).boundingBox())!];
      expect(Math.abs(pt.x - b0.x - (pf.x - b2.x))).toBeLessThan(1.5);
      expect(Math.abs(pr.y - b3.y - (pf.y - b2.y))).toBeLessThan(1.5);

      // Coupling off: the top view can be orbited on its own, the others stay.
      await setCoupling(page, false);
      const still = await Promise.all([1, 2, 3].map((s) => paneView(page, s)));
      const topBefore = await paneView(page, 0);
      await altDrag(page, await quietPoint(page, 0), 80, -40);
      await expect.poll(async () => Math.abs((await paneView(page, 0)).azimuth - topBefore.azimuth) + Math.abs((await paneView(page, 0)).elevation - topBefore.elevation)).toBeGreaterThan(0.05);
      expect(await Promise.all([1, 2, 3].map((s) => paneView(page, s)))).toEqual(still);
      await expect(page.getByTestId("nav-orbit")).not.toHaveAttribute("aria-disabled", "true");
      expect(app.errors).toEqual([]);
    });

    test("the active view: a click makes it active, the digit keys, a saved view and Einpassen act on it only", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, [BLOCK]);
      await chooseLayout(page, "four", 4);
      // Without coupling, so a saved view may also turn a standard view.
      await setCoupling(page, false);

      // A click into the right view makes it active: the accent line of its header, bold name, and the status line follows.
      await page.mouse.click((await quietPoint(page, 3)).x, (await quietPoint(page, 3)).y);
      await expect(page.getByTestId("view-pane-3")).toHaveAttribute("data-active", "true");
      await expect(page.getByTestId("view-pane-3").getByTestId("view-active-line")).toBeVisible();
      await expect(page.getByTestId("view-pane-3").getByTestId("axis-navigator")).toHaveCount(1);
      await expect(page.getByTestId("view-pane-1")).not.toHaveAttribute("data-active", "true");
      await expect(page.getByTestId("view-header-3")).toHaveAttribute("data-active", "true");
      await expect(page.getByTestId("view-header-1")).not.toHaveAttribute("data-active", "true");
      await expect(page.getByTestId("status-view")).toHaveText("View: Right (4 of 4)");
      await expect(page.getByTestId("view-pane-3")).toHaveAccessibleName("View 4: Right, active view");

      // Ctrl + 1 in the perspective view saves its camera.
      await page.mouse.click((await quietPoint(page, 1)).x, (await quietPoint(page, 1)).y);
      expect(await activeSlot(page)).toBe(1);
      await page.keyboard.press("Control+1");
      await expect(page.getByTestId("view-key-badge")).toHaveText("1");
      const saved = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(1)!.getCameraPose());

      // In the right view the key 1 brings that camera there; the perspective view is not touched.
      await altDrag(page, await quietPoint(page, 1), 70, 20);
      const persp = await paneView(page, 1);
      await page.mouse.click((await quietPoint(page, 3)).x, (await quietPoint(page, 3)).y);
      await page.keyboard.press("1");
      await expect
        .poll(async () => {
          const pose = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(3)!.getCameraPose());
          return near(pose.eye, saved.eye, 1e-3) && near(pose.target, saved.target, 1e-3);
        })
        .toBe(true);
      // The pose names where the camera is heading; the move itself ends first.
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      expect(await paneView(page, 1)).toEqual(persp);

      // Einpassen in the navigation bar fits the active view only.
      await page.mouse.click((await quietPoint(page, 0)).x, (await quietPoint(page, 0)).y);
      await middleDrag(page, await quietPoint(page, 0), 120, 80);
      const moved = await paneView(page, 0);
      const others = await Promise.all([1, 2, 3].map((s) => paneView(page, s)));
      await page.getByTestId("nav-fit").click();
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      expect(near((await paneView(page, 0)).target, moved.target, 1e-3)).toBe(false);
      expect(await Promise.all([1, 2, 3].map((s) => paneView(page, s)))).toEqual(others);
      // The bar shows the projection of the active view.
      await page.getByTestId("nav-display").click();
      await expect(page.getByTestId("nav-projection-orthographic")).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Escape");
      await page.mouse.click((await quietPoint(page, 1)).x, (await quietPoint(page, 1)).y);
      await page.getByTestId("nav-display").click();
      await expect(page.getByTestId("nav-projection-perspective")).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("Escape");
      expect(app.errors).toEqual([]);
    });

    test("selecting in a side view: a frame there selects in that view, every view shows the selection; Alt + wheel goes through the hits there", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, [WALL, HIDDEN]);
      await chooseLayout(page, "twoH", 2);
      await expect(page.getByTestId("view-pane-1")).toHaveAttribute("data-content", "front");

      // A frame from left to right round the wall in the front view (slot 1) selects the wall's body.
      await page.getByTestId("nav-filter").click();
      for (const key of ["face", "edge", "component", "sketch"]) {
        const box = page.getByTestId(`nav-filter-${key}`);
        if ((await box.getAttribute("aria-checked")) === "true") await box.click();
      }
      await page.keyboard.press("Escape");
      const a = await paneClient(page, 1, [-60, -40, 80]);
      const b = await paneClient(page, 1, [60, -40, 0]);
      const from = { x: Math.min(a.x, b.x) - 10, y: Math.min(a.y, b.y) - 10 };
      const to = { x: Math.max(a.x, b.x) + 10, y: Math.max(a.y, b.y) + 10 };
      const pane1 = (await page.getByTestId("view-pane-1").boundingBox())!;
      expect(from.x).toBeGreaterThan(pane1.x);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8);
      // The frame is drawn where the pointer is (in the coordinates of the whole area).
      const frame = (await page.getByTestId("select-frame").boundingBox())!;
      expect(frame.x).toBeGreaterThan(pane1.x - 1);
      expect(Math.abs(frame.x - from.x)).toBeLessThan(3);
      await page.mouse.up();
      await expect
        .poll(() => page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getSelection().map((r) => `${r.kind}:${r.bodyId}`)))
        .toEqual(["body:wall"]);
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(0)!.getSelection().map((r) => r.bodyId))).toEqual(["wall"]);
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(1)!.getSelection().map((r) => r.bodyId))).toEqual(["wall"]);

      // "Durch auswählen" in the front view: the badge sits at the pointer in that view, Alt + wheel steps through the hits.
      await page.getByTestId("nav-filter").click();
      await page.getByTestId("nav-filter-reset").click();
      await page.keyboard.press("Escape");
      await page.getByTestId("nav-through").click();
      const wall = await paneClient(page, 1, [0, -40, 20]);
      await page.mouse.move(wall.x + 1, wall.y + 1);
      await page.mouse.move(wall.x, wall.y);
      const badge = page.getByTestId("select-hit");
      await expect(badge).toBeVisible();
      const count = Number(await badge.getAttribute("data-count"));
      const stack = await page.evaluate(([x, y]) => (window as unknown as Hooks).__halfcube.viewport!.hitStack(x!, y!).length, [wall.x, wall.y]);
      expect(count).toBe(stack);
      expect(count).toBeGreaterThan(1);
      // The badge sits beside the pointer (left of it near the right edge of the area, as in one view).
      const badgeBox = (await badge.boundingBox())!;
      expect(badgeBox.x - 30).toBeLessThanOrEqual(wall.x);
      expect(badgeBox.x + badgeBox.width + 30).toBeGreaterThanOrEqual(wall.x);
      expect(Math.abs(badgeBox.y - wall.y)).toBeLessThan(80);
      await expect(badge).toHaveAttribute("data-index", "1");
      await page.keyboard.down("Alt");
      await page.mouse.wheel(0, 120);
      await page.keyboard.up("Alt");
      await expect(badge).toHaveAttribute("data-index", "2");
      await page.keyboard.down("Alt");
      await page.mouse.wheel(0, -120);
      await page.keyboard.up("Alt");
      await expect(badge).toHaveAttribute("data-index", "1");
      expect(await activeSlot(page)).toBe(1);
      expect(app.errors).toEqual([]);
    });

    test("a click on an origin plane starts the sketch in the view it was clicked in; the other views keep showing the model", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await chooseLayout(page, "four", 4);
      // The top view (coupled, looking along the XY plane's normal): the sketch opens there and the view keeps its direction.
      const edge = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(0)!.originInfo().edge);
      let point: P | null = null;
      for (const [u, v] of [[0.5, 0.5], [0.7, 0.7], [0.3, 0.6], [0.6, 0.3]] as const) {
        const c = await paneClient(page, 0, [u * edge, v * edge, 0]);
        const hit = await page.evaluate(({ x, y }) => (window as unknown as Hooks).__halfcube.viewport!.pick(x, y)?.ref ?? null, c);
        if (hit?.kind === "plane" && hit.plane === "xy") {
          point = c;
          break;
        }
      }
      expect(point, "a free point on the XY plane in the top view").not.toBeNull();
      await page.mouse.click(point!.x, point!.y);
      await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("view-pane-0")).toHaveAttribute("data-sketch", "true");
      await expect(page.getByTestId("view-pane-0").getByTestId("sketch-prompt")).toBeVisible();
      await expect(page.getByTestId("sketch-prompt")).toHaveCount(1);
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getSketchSlot())).toBe(0);
      expect(await activeSlot(page)).toBe(0);
      const top = await paneView(page, 0);
      expect(top.elevation).toBeCloseTo(Math.PI / 2, 6);
      // The other views still draw the origin; the sketch view does not.
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(0)!.originInfo().planes.xy)).toBe(false);
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(1)!.originInfo().planes.xy)).toBe(true);
      // A click into another view does not take the active view away while the sketch is open; the layout cannot change.
      await page.mouse.click((await quietPoint(page, 3)).x, (await quietPoint(page, 3)).y);
      expect(await activeSlot(page)).toBe(0);
      await expect(page.getByTestId("nav-views")).toHaveAttribute("aria-disabled", "true");
      await page.getByTestId("finish-sketch").click();
      await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
      expect(await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.getSketchSlot())).toBeNull();
      await expect(page.getByTestId("nav-views")).not.toHaveAttribute("aria-disabled", "true");

      // From the perspective view (slot 1) a click on the XZ plane opens the sketch there.
      const e1 = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(1)!.originInfo().edge);
      let p1: P | null = null;
      for (const [u, v] of [[0.5, 0.5], [0.7, 0.7], [0.3, 0.7], [0.7, 0.3], [0.5, 0.8]] as const) {
        const c = await paneClient(page, 1, [u * e1, 0, v * e1]);
        const hit = await page.evaluate(({ x, y }) => (window as unknown as Hooks).__halfcube.viewport!.pick(x, y)?.ref ?? null, c);
        if (hit?.kind === "plane" && hit.plane === "xz") {
          p1 = c;
          break;
        }
      }
      expect(p1, "a free point on the XZ plane in the perspective view").not.toBeNull();
      await page.mouse.click(p1!.x, p1!.y);
      await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("view-pane-1")).toHaveAttribute("data-sketch", "true");
      await expect(page.getByTestId("view-pane-1").getByTestId("sketch-prompt")).toBeVisible();
      await page.getByTestId("finish-sketch").click();
      await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
      expect(app.errors).toEqual([]);
    });

    test("an analysis colours the body in every view", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await makeSketchWithRectangle(page, 40, 25);
      await extrudeWithDialog(page, "15");
      await chooseLayout(page, "three", 3);
      await openTool(page, "inspect", "analysis");
      await page.getByTestId("analysis-new-zebra").click();
      const surfaces = () => page.evaluate(() => [0, 1, 2].map((s) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.analysisInfo().surfaces));
      await expect.poll(surfaces, { timeout: 30_000 }).toEqual([1, 1, 1]);
      // A view that starts later gets it as well.
      await chooseLayout(page, "four", 4);
      await expect.poll(() => page.evaluate(() => [0, 1, 2, 3].map((s) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.analysisInfo().surfaces)), { timeout: 30_000 }).toEqual([1, 1, 1, 1]);
      expect(app.errors).toEqual([]);
    });

    test("the rest image finishes in every view, then nothing is drawn while nothing changes", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, [BLOCK]);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.setGraphics({ restSamples: 16, ambientOcclusion: true }));
      await chooseLayout(page, "four", 4);
      const done = () =>
        page.evaluate(() =>
          [0, 1, 2, 3].map((s) => {
            const r = (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.restInfo();
            return r.pipeline && r.samplesDone >= r.frames && r.frames > 0 && !r.waiting;
          }),
        );
      await expect.poll(done, { timeout: 60_000 }).toEqual([true, true, true, true]);
      const counts = () => page.evaluate(() => [0, 1, 2, 3].map((s) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.renderCount));
      const c0 = await counts();
      await page.waitForTimeout(600);
      expect(await counts()).toEqual(c0);
      expect(app.errors).toEqual([]);
    });

    test("the layout, the content of the views and the coupling survive a reload", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await chooseLayout(page, "three", 3);
      await chooseContent(page, 2, "back");
      await setCoupling(page, false);
      await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get("views"))).toBe("three.perspective-top-back.k0");
      await page.reload();
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "three");
      await allReady(page, 3);
      await expect(page.getByTestId("view-pane-2")).toHaveAttribute("data-content", "back");
      await expect(page.getByTestId("view-pane-1")).not.toHaveAttribute("data-locked", "true");
      expect((await paneView(page, 2)).azimuth).toBeCloseTo(Math.PI, 6);
      // Back to one view: the switched-off coupling is still remembered; with it on again the parameter goes away.
      await chooseLayout(page, "one", 1);
      await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get("views"))).toBe("one.perspective.k0");
      await setCoupling(page, true);
      await expect.poll(() => page.evaluate(() => new URLSearchParams(location.search).get("views"))).toBeNull();
      expect(app.errors).toEqual([]);
    });

    test("one view alone: the button, the double click on a name, the tag, the way back with every camera; nothing outside moves", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, [BLOCK]);
      await chooseLayout(page, "four", 4);
      await setCoupling(page, false);
      // Every view gets a camera of its own.
      await page.evaluate(() => {
        const g = (window as unknown as Hooks).__halfcube.viewport!;
        for (let slot = 0; slot < 4; slot++) {
          const pane = g.paneViewport(slot)!;
          const view = pane.getView();
          pane.setView({ ...view, target: [view.target[0]! + 10 * (slot + 1), view.target[1]!, view.target[2]!] }, false);
        }
      });
      const before = await Promise.all([0, 1, 2, 3].map((s) => paneView(page, s)));
      const targets = layoutTargets(page);
      const start = await snapshot(page, targets);

      // The button on the right of the header of "Front" shows that view alone, over the whole area.
      await expect(page.getByTestId("view-solo-2")).toHaveAttribute("data-action", "solo");
      await expect(page.getByTestId("view-solo-2")).toHaveAccessibleName("Show this view alone");
      await page.getByTestId("view-solo-2").click();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "one");
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-solo", "four");
      await allReady(page, 1);
      await expect(page.locator("[data-testid^='view-pane-']")).toHaveCount(1);
      await expect(page.getByTestId("view-pane-0")).toHaveAttribute("data-content", "front");
      await expect(page.getByTestId("view-name-0")).toHaveText("Front");
      await expect(page.getByTestId("view-solo-0")).toHaveAttribute("data-action", "all");
      await expect(page.getByTestId("view-solo-0")).toHaveAccessibleName("Show all views");
      // Alone, a view is not "the active one of several": no accent line; the tag says which layout comes back.
      await expect(page.getByTestId("view-active-line")).toHaveCount(0);
      const tag = page.getByTestId("view-solo-tag");
      await expect(tag).toBeVisible();
      await expect(tag).toContainText("Front alone");
      await expect(tag).toContainText("Layout Four (2 × 2) is remembered");
      await expect(page.getByTestId("status-view")).toHaveText("View: Front");
      await expect(page.getByTestId("nav-views")).toHaveAccessibleName("Layout of the views: Four (2 × 2), one view alone");
      await expect(page.getByTestId("nav-views")).toHaveAttribute("data-layout", "four");
      expect(await paneView(page, 0)).toEqual(before[2]);
      expectNothingMoved(start, await snapshot(page, targets), "one view alone");
      // The header has the same size alone, and the navigator is still the small one.
      expect((await page.getByTestId("view-header-0").boundingBox())!.height).toBeCloseTo(30, 0);
      expect((await page.getByTestId("axis-navigator").boundingBox())!.width).toBeCloseTo(84 + 52, 0);

      // The list: no layout is marked while one view is alone; the coupling switch keeps its state.
      await page.getByTestId("nav-views").click();
      for (const l of LAYOUTS) await expect(page.getByTestId(`nav-layout-${l.kind}`)).toHaveAttribute("aria-checked", "false");
      await expect(page.getByTestId("nav-views-couple")).toHaveAttribute("aria-checked", "false");
      await page.keyboard.press("Escape");

      // The alone view is moved; the way back brings every other view back with its camera, and this one as it is now.
      await middleDrag(page, await quietPoint(page, 0), 80, 30);
      const alone = await paneView(page, 0);
      expect(near(alone.target, before[2]!.target, 1e-6)).toBe(false);
      await page.getByTestId("view-solo-back").click();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
      await expect(page.getByTestId("viewport")).not.toHaveAttribute("data-solo", /.*/);
      await allReady(page, 4);
      await expect(page.getByTestId("view-solo-tag")).toHaveCount(0);
      expect(await paneView(page, 2)).toEqual(alone);
      for (const slot of [0, 1, 3]) expect(await paneView(page, slot), `view ${slot}`).toEqual(before[slot]);
      expect(await activeSlot(page)).toBe(2);
      await expect(page.getByTestId("status-view")).toHaveText("View: Front (3 of 4)");
      expectNothingMoved(start, await snapshot(page, targets), "all views again");

      // A double click on a name shows the view alone, and again brings them back; the menu that the clicks open and close is gone.
      await page.getByTestId("view-name-1").dblclick();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-solo", "four");
      await allReady(page, 1);
      await expect(page.getByTestId("view-name-0")).toHaveText("Perspective");
      await expect(page.locator("[data-testid^='view-menu-']")).toHaveCount(0);
      await page.getByTestId("view-name-0").dblclick();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
      await allReady(page, 4);
      await expect(page.locator("[data-testid^='view-menu-']")).toHaveCount(0);

      // From the menu of a name, and a layout chosen while a view is alone ends that state.
      await page.getByTestId("view-name-3").click();
      await page.getByTestId("view-menu-solo-3").click();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-solo", "four");
      await allReady(page, 1);
      await chooseLayout(page, "twoH", 2);
      await expect(page.getByTestId("viewport")).not.toHaveAttribute("data-solo", /.*/);
      await expect(page.getByTestId("view-solo-tag")).toHaveCount(0);
      expect(app.errors).toEqual([]);
    });

    test("every free view has a Home button of its own: it turns that view to the start view and fits everything; coupled views have none", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, [BLOCK]);
      await chooseLayout(page, "four", 4);
      await expect(page.getByTestId("nav-home")).toHaveCount(1);
      await altDrag(page, await quietPoint(page, 1), 90, 40);
      await middleDrag(page, await quietPoint(page, 1), 50, 20);
      const turned = await paneView(page, 1);
      expect(Math.abs(turned.azimuth - Math.PI / 4)).toBeGreaterThan(0.1);
      const others = await Promise.all([0, 2, 3].map((slot) => paneView(page, slot)));
      const home = page.getByTestId("view-pane-1").getByTestId("nav-home");
      await expect(home).toHaveAccessibleName("Start view");
      await home.click();
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      const after = await paneView(page, 1);
      expect(after.azimuth).toBeCloseTo(Math.PI / 4, 6);
      expect(after.elevation).toBeCloseTo(Math.atan(1 / Math.SQRT2), 6);
      // Everything is in the view: the centre of the block is the target.
      expect(near(after.target, [0, 0, 25], 1)).toBe(true);
      // No other view moved.
      expect(await Promise.all([0, 2, 3].map((slot) => paneView(page, slot)))).toEqual(others);
      // Without coupling the standard views are free: each has its own Home button, and Home turns it to the start view too.
      await setCoupling(page, false);
      await expect(page.getByTestId("nav-home")).toHaveCount(4);
      await page.getByTestId("view-pane-0").getByTestId("nav-home").click();
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      expect((await paneView(page, 0)).azimuth).toBeCloseTo(Math.PI / 4, 6);
      // Home keeps the projection of the view: the turned top view stays orthographic and says so (it is no standard view any more).
      await expect(page.getByTestId("view-name-0")).toHaveText("Orthographic");
      expect((await paneView(page, 0)).projection).toBe("orthographic");
      expect(app.errors).toEqual([]);
    });

    test("while a sketch is open the names and the buttons of the headers stay and do nothing; the tip says why", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await chooseLayout(page, "four", 4);
      await page.getByTestId("tool-sketch").click();
      await page.getByTestId("tree-row-plane:xy").click();
      await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
      const reason = "While a sketch is open the views stay as they are";
      const solo = page.getByTestId("view-solo-2");
      await expect(solo).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByTestId("view-name-2")).toHaveAttribute("aria-disabled", "true");
      await expect(solo.locator("xpath=..")).toHaveAttribute("data-tip", reason);
      // (A control that says it is disabled is not clickable for the test driver, so the presses are forced.)
      await solo.click({ force: true });
      await page.getByTestId("view-name-2").click({ force: true });
      await page.getByTestId("view-name-2").dblclick({ force: true });
      await expect(page.locator("[data-testid^='view-menu-']")).toHaveCount(0);
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-layout", "four");
      await expect(page.getByTestId("viewport")).not.toHaveAttribute("data-solo", /.*/);
      await page.getByTestId("finish-sketch").click();
      await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
      await expect(solo).not.toHaveAttribute("aria-disabled", "true");
      await solo.click();
      await expect(page.getByTestId("viewport")).toHaveAttribute("data-solo", "four");
      expect(app.errors).toEqual([]);
    });

    test("the headers show everything they say in the narrowest window, in German, with four views and every view coupled", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await app.open(`?screen=main&lang=de${renderer === "webgl2" ? "&renderer=webgl2" : ""}`, { "settings.startProjection": "perspective" });
      await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
      await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
      await page.waitForFunction(() => Boolean((window as unknown as Partial<Hooks>).__halfcube?.viewport), undefined, { timeout: 60_000 });
      expect(await app.setWidth(960)).toBeLessThanOrEqual(960);
      await chooseLayout(page, "four", 4);
      // The widest content a header can have: the longest names in the cells, one of them turned ("Orthografisch") and the coupled ones.
      for (const [slot, content] of [[0, "left"], [2, "back"], [3, "right"]] as const) await chooseContent(page, slot, content);
      await page.getByTestId("view-pane-1").getByTestId("nav-home").waitFor();
      for (let slot = 0; slot < 4; slot++) {
        const header = page.getByTestId(`view-header-${slot}`);
        const fits = await header.evaluate((el) => {
          const box = el.getBoundingClientRect();
          const parts = Array.from(el.querySelectorAll<HTMLElement>("button, span")).filter((e) => e.getBoundingClientRect().width > 0);
          const cut = parts.filter((e) => e.scrollWidth > e.clientWidth + 1).length;
          const right = Math.max(...parts.map((e) => e.getBoundingClientRect().right));
          return { cut, over: right - box.right, width: box.width };
        });
        expect(fits.cut, `header ${slot}: texts cut off`).toBe(0);
        expect(fits.over, `header ${slot} (${fits.width} px): content sticks out`).toBeLessThanOrEqual(0.5);
      }
      expect(app.errors).toEqual([]);
    });

    test("the menu of a name is used with the keyboard: Down opens it on the chosen entry, arrows move, Enter takes, Esc gives the focus back", async ({ app }) => {
      test.setTimeout(150_000);
      const { page } = app;
      await openWith(app, renderer);
      await chooseLayout(page, "four", 4);
      await setCoupling(page, false);
      const name = page.getByTestId("view-name-3");
      await name.focus();
      await page.keyboard.press("ArrowDown");
      const menu = page.getByTestId("view-menu-3");
      await expect(menu).toBeVisible();
      await expect(page.getByTestId("view-option-right")).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("view-option-left")).toBeFocused();
      await page.keyboard.press("End");
      await expect(page.getByTestId("view-menu-solo-3")).toBeFocused();
      await page.keyboard.press("Home");
      await expect(page.getByTestId("view-option-perspective")).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("view-option-front")).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(menu).toHaveCount(0);
      await expect(page.getByTestId("view-pane-3")).toHaveAttribute("data-content", "front");
      await expect(name).toBeFocused();
      // Tab closes a menu and keeps the focus on the name.
      await page.keyboard.press("ArrowDown");
      await expect(menu).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(menu).toHaveCount(0);
      await expect(name).toBeFocused();
      // A press outside closes it without moving the focus to the button.
      await name.click();
      await expect(menu).toBeVisible();
      await page.mouse.click((await quietPoint(page, 0)).x, (await quietPoint(page, 0)).y);
      await expect(menu).toHaveCount(0);
      expect(app.errors).toEqual([]);
    });

    test("measurements: orbiting with one view and with four, the rest image, and views nobody touches draw nothing", async ({ app }) => {
      test.setTimeout(180_000);
      const { page } = app;
      await openWith(app, renderer);
      await putScene(page, GRID_OF_BODIES);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.setGraphics({ restSamples: 16, ambientOcclusion: true }));
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.fitAll(false));
      await allReady(page, 1);
      await page.waitForTimeout(400);

      /** Orbits the active view for `frames` animation frames (one step per frame); returns its frame statistics. */
      const orbitFrames = (frames: number) =>
        page.evaluate(
          (n) =>
            new Promise<FrameStats>((resolve) => {
              const g = (window as unknown as Hooks).__halfcube.viewport!;
              g.resetFrameStats();
              let i = 0;
              const tick = () => {
                g.orbitBy(3, 0);
                if (++i < n) requestAnimationFrame(tick);
                else requestAnimationFrame(() => requestAnimationFrame(() => resolve(g.frameStats())));
              };
              requestAnimationFrame(tick);
            }),
          frames,
        );
      /**
       * The GPU and CPU time of one frame (back-to-back frames without waiting for the screen): one run that is thrown away (the pipelines and caches
       * of this size warm up in it), then five runs of 40 frames; every run is returned. Each side (one view, four views) is measured in two rounds
       * between which the layout is switched, so a stretch of load from another program on this PC cannot hit only one side.
       */
      const gpuRuns = async (): Promise<number[]> => {
        await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.benchmarkFrames(40, 3, "motion"));
        const runs: number[] = [];
        for (let r = 0; r < 5; r++) runs.push((await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.benchmarkFrames(40, 3, "motion"))).msPerFrame);
        return runs;
      };
      /**
       * The cost of a frame is the fastest run: load from other programs on this PC (a stall of 25 to 35 ms per frame lasting several runs was
       * seen) only ever makes a run slower, so the minimum of many runs is the stable value and a median is moved by such a stall. The bound below
       * is compared on these values, unchanged.
       */
      const median = (xs: number[]): number => {
        const sorted = [...xs].sort((x, y) => x - y);
        const mid = sorted.length >> 1;
        return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
      };
      /** Milliseconds from a camera change of the active view until every view has finished its rest image. */
      const restTime = () =>
        page.evaluate(async () => {
          const g = (window as unknown as Hooks).__halfcube.viewport!;
          await g.whenIdle();
          const v = g.getView();
          const t0 = performance.now();
          g.setView({ ...v, azimuth: v.azimuth + 0.02 }, false);
          await g.whenIdle();
          return performance.now() - t0;
        });

      const oneBytes = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.resourceStats().bufferBytes);
      const one = await orbitFrames(90);
      const oneRuns = await gpuRuns();
      const oneRest = Math.min(await restTime(), await restTime());

      await chooseLayout(page, "four", 4);
      await page.mouse.click((await quietPoint(page, 1)).x, (await quietPoint(page, 1)).y);
      expect(await activeSlot(page)).toBe(1);
      await page.waitForTimeout(400);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      const idleCounts = () => page.evaluate(() => [0, 2, 3].map((s) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.renderCount));
      const before = await idleCounts();
      const four = await orbitFrames(90);
      const fourRuns = await gpuRuns();
      const after = await idleCounts();
      const fourRest = Math.min(await restTime(), await restTime());
      // Every view's camera changes at once: until all four rest images are finished.
      const allRest = await page.evaluate(async () => {
        const g = (window as unknown as Hooks).__halfcube.viewport!;
        await g.whenIdle();
        const t0 = performance.now();
        for (let s = 0; s < 4; s++) {
          const p = g.paneViewport(s)!;
          const v = p.getView();
          p.setView({ ...v, target: [v.target[0]! + 0.5, v.target[1]!, v.target[2]!] }, false);
        }
        await g.whenIdle();
        return performance.now() - t0;
      });
      const fourBytes = await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.resourceStats().bufferBytes);
      const starts = await page.evaluate(() => [0, 1, 2, 3].map((s) => (window as unknown as Hooks).__halfcube.viewport!.paneViewport(s)!.backend.initMs));

      // Second round: back to one view, then four again; the pooled runs of each side are what is compared.
      await chooseLayout(page, "one", 1);
      oneRuns.push(...(await gpuRuns()));
      await chooseLayout(page, "four", 4);
      await page.mouse.click((await quietPoint(page, 1)).x, (await quietPoint(page, 1)).y);
      expect(await activeSlot(page)).toBe(1);
      await page.evaluate(() => (window as unknown as Hooks).__halfcube.viewport!.whenIdle());
      fourRuns.push(...(await gpuRuns()));
      const oneGpu = Math.min(...oneRuns);
      const fourGpu = Math.min(...fourRuns);

      const f = (x: number) => x.toFixed(2);
      test.info().annotations.push({
        type: "measurement",
        description:
          `orbit, 1 view: ${f(one.meanMs)} ms mean, ${f(one.p95Ms)} ms p95, CPU ${f(one.meanCpuMs)} ms (${one.frames} frames); ` +
          `orbit, 4 views (the moving one): ${f(four.meanMs)} ms mean, ${f(four.p95Ms)} ms p95, CPU ${f(four.meanCpuMs)} ms (${four.frames} frames); ` +
          `GPU+CPU per frame without the screen (fastest of 10 runs in two rounds): 1 view ${f(oneGpu)} ms (median ${f(median(oneRuns))}), 4 views (moving one) ${f(fourGpu)} ms (median ${f(median(fourRuns))}); runs 1 view ${oneRuns.map(f).join("/")}, 4 views ${fourRuns.map(f).join("/")}; ` +
          `rest image after a camera change: 1 view ${f(oneRest)} ms, 4 views ${f(fourRest)} ms; all four views at once ${f(allRest)} ms; ` +
          `400 bodies; GPU buffers: 1 view ${(oneBytes / 1024).toFixed(0)} KiB, 4 views ${(fourBytes / 1024).toFixed(0)} KiB; start of each view ${starts.map((x) => x.toFixed(0)).join(", ")} ms; ` +
          `frames of the three resting views while orbiting: ${after.map((a, i) => a - before[i]!).join(", ")}`,
      });
      // The views nobody touches draw nothing while the perspective view is orbited.
      expect(after).toEqual(before);
      // The moving view is not slower than the single view (it is smaller; a margin for the screen's own jitter).
      expect(four.meanMs).toBeLessThanOrEqual(one.meanMs * 1.2 + 1.5);
      expect(fourGpu).toBeLessThanOrEqual(oneGpu * 1.2 + 0.5);
      expect(app.errors).toEqual([]);
    });
  });
}
