// The multi-view group (view-group.ts) over stand-in views: content goes to every view and into a view that starts later, camera
// commands to the active one, a press or a pick makes a view active, the coupled views share pan and zoom and never turn, the open
// sketch stays in the view it was opened in, regions are moved between a view and the whole area, and the first view survives
// every layout change, one view shown alone (the cameras of the other views come back with them), the start view that Home returns to, and
// that a group that was disposed still answers. The stand-ins only keep a camera and record calls; the real drawing is tested end to end.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { withProjection, withRoll, type ViewState } from "../../../app/src/viewport/camera.ts";
import type { DirectionLock, PaneViewport, ViewportEvents } from "../../../app/src/viewport/types.ts";
import { sceneIdOf, type SceneId } from "../../../app/src/viewport/scene-id.ts";
import { showContent, ViewGroup } from "../../../app/src/viewport/view-group.ts";
import { SINGLE_LAYOUT, mmPerPixel, withCoupling, withKind, type ViewLayout } from "../../../app/src/viewport/view-layout.ts";
import type { SketchView } from "../../../app/src/model/editors.ts";

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}
const domRect = (r: Rect) => ({ ...r, right: r.left + r.width, bottom: r.top + r.height, x: r.left, y: r.top });

/** A host element: only what the group reads of it. */
class FakeHost {
  rect: Rect;
  constructor(rect: Rect) {
    this.rect = rect;
  }
  get clientWidth() { return this.rect.width; }
  get clientHeight() { return this.rect.height; }
  getBoundingClientRect() { return domRect(this.rect); }
}

type Listener = (...args: unknown[]) => void;

/** A view that keeps a camera like the real one (held direction, projection, following the content) and records every other call. */
class FakePane {
  view: ViewState = { target: [0, 0, 0], azimuth: 0.5, elevation: 0.4, distance: 200 };
  projection: "perspective" | "orthographic" = "perspective";
  lock: DirectionLock | null = null;
  follows = true;
  calls: [string, unknown[]][] = [];
  renders = 0;
  disposed = false;
  readonly listeners = new Map<string, Set<Listener>>();
  readonly sketchCalls: unknown[] = [];
  /** The ids lit by setRelated, as the last call left them. */
  related: readonly string[] = [];
  /** What the sketch layer of this pane says it leaves out (the display checkboxes of the palette). */
  hidden: ReadonlySet<string> = new Set();
  readonly canvas: { getBoundingClientRect: () => ReturnType<typeof domRect> };
  readonly host: FakeHost;
  constructor(host: FakeHost) {
    this.host = host;
    this.canvas = { getBoundingClientRect: () => domRect(host.rect) };
  }
  getView() { return { ...this.view, target: [...this.view.target] as ViewState["target"] }; }
  getTargetView() { return this.getView(); }
  private held(v: ViewState): ViewState {
    return this.lock ? withProjection(withRoll({ ...v, azimuth: this.lock.azimuth, elevation: this.lock.elevation }, 0), "orthographic") : v;
  }
  apply(v: ViewState) {
    this.view = this.held(withProjection(v, this.projection));
    this.renders++;
    this.emit("view", this.getView());
  }
  setView(v: ViewState) { this.follows = false; this.apply(v); }
  setProjection(p: "perspective" | "orthographic") { if (this.lock) return; this.projection = p; this.view = withProjection(this.view, p); }
  getProjection() { return this.projection; }
  setDirectionLock(lock: DirectionLock | null) {
    this.lock = lock;
    if (!lock) return;
    this.projection = "orthographic";
    this.apply(this.view);
  }
  getDirectionLock() { return this.lock; }
  followContent() { this.follows = true; }
  followsContent() { return this.follows; }
  fitAll() { this.follows = false; this.apply({ ...this.view, target: [0, 0, 0], distance: 300 }); }
  goHome() { this.fitAll(); }
  orbitBy(dx: number) { if (this.lock) return; this.follows = false; this.apply({ ...this.view, azimuth: this.view.azimuth + dx * 0.01 }); }
  panBy(dx: number, dy: number) { this.follows = false; this.apply({ ...this.view, target: [this.view.target[0] + dx, this.view.target[1], this.view.target[2] + dy] }); }
  zoomBy(f: number) { this.follows = false; this.apply({ ...this.view, distance: this.view.distance * f }); }
  contentBounds() { return { min: [-10, -10, -10], max: [10, 10, 10] }; }
  get renderCount() { return this.renders; }
  on(event: string, l: Listener) {
    const set = this.listeners.get(event) ?? new Set();
    this.listeners.set(event, set);
    set.add(l);
    return () => { set.delete(l); };
  }
  emit(event: string, ...args: unknown[]) { for (const l of this.listeners.get(event) ?? []) l(...args); }
  sketchLayer() {
    return {
      setSketch: (v: unknown) => this.sketchCalls.push(v),
      setRelated: (ids: readonly string[]) => {
        this.related = ids;
      },
      hiddenIds: () => this.hidden,
      subscribe: () => () => undefined,
    };
  }
  dispose() { this.disposed = true; }
}

/** The stand-in behind the Viewport interface: unknown methods are recorded. */
function paneProxy(pane: FakePane): PaneViewport<SceneId> {
  return new Proxy(pane, {
    get(target, prop, receiver) {
      if (prop in target) return Reflect.get(target, prop, receiver);
      // Not a promise (an async createPane resolves with it).
      if (prop === "then") return undefined;
      return (...args: unknown[]) => { target.calls.push([String(prop), args]); };
    },
  }) as unknown as PaneViewport<SceneId>;
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A 2 x 2 grid of 400 x 300 cells (one pixel between them), the root at 0, 0. */
const cellRect = (slot: number): Rect => ({ left: (slot % 2) * 401, top: Math.floor(slot / 2) * 301, width: 400, height: 300 });

interface Setup {
  group: ViewGroup;
  panes: Map<number, FakePane>;
  main: FakePane;
  attach: () => Promise<void>;
}

async function setup(layout: ViewLayout, onLayout?: (layout: ViewLayout) => void): Promise<Setup> {
  const panes = new Map<number, FakePane>();
  const root = new FakeHost({ left: 0, top: 0, width: 801, height: 601 });
  const mainHost = new FakeHost({ left: 0, top: 0, width: 801, height: 601 });
  const main = new FakePane(mainHost);
  panes.set(0, main);
  const pending: FakePane[] = [];
  const group = new ViewGroup(paneProxy(main), mainHost as unknown as HTMLElement, root as unknown as HTMLElement, {
    layout,
    ...(onLayout ? { onLayout } : {}),
    createPane: async (host) => {
      const pane = new FakePane(host as unknown as FakeHost);
      pending.push(pane);
      return paneProxy(pane);
    },
  });
  // What React does: every cell gets its host, placed in its grid cell.
  const attach = async () => {
    const snap = group.getSnapshot();
    const multi = snap.panes.length > 1;
    for (const p of snap.panes) {
      const rect = multi ? cellRect(p.slot) : { left: 0, top: 0, width: 801, height: 601 };
      if (p.instance === 0) mainHost.rect = rect;
      else group.attachHost(p.instance, new FakeHost(rect) as unknown as HTMLElement);
    }
    await flush();
    for (const pane of pending.splice(0)) {
      const id = group.getSnapshot().panes.find((p) => (p.viewport as unknown as FakePane | null)?.host === pane.host)?.instance;
      if (id !== undefined) panes.set(id, pane);
    }
  };
  await attach();
  return { group, panes, main, attach };
}

const paneAt = (s: Setup, slot: number): FakePane => s.panes.get(s.group.getSnapshot().panes[slot]!.instance)!;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("requestAnimationFrame", (cb: () => void) => setTimeout(cb, 0) as unknown as number);
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const four = withKind(SINGLE_LAYOUT, "four");

describe("one view", () => {
  it("is the first view as it is: no lock, nothing turned, camera commands and content go straight to it", async () => {
    const s = await setup(SINGLE_LAYOUT);
    expect(s.group.getSnapshot().panes).toHaveLength(1);
    expect(s.main.lock).toBeNull();
    s.group.setBodies([]);
    s.group.panBy(5, 0);
    expect(s.main.calls.map((c) => c[0])).toContain("setBodies");
    expect(s.main.view.target[0]).toBe(5);
    expect(s.group.renderCount).toBe(s.main.renders);
  });
});

describe("what the views show, for pictures of it", () => {
  it("is taken at one moment, without what only serves working with it, and given to a view of its own in the same order", async () => {
    const s = await setup(SINGLE_LAYOUT);
    const id = sceneIdOf("b1", "");
    s.group.setStyle({ name: "first" } as unknown as Parameters<ViewGroup["setStyle"]>[0]);
    s.group.setBodies([]);
    s.group.setBodyOpacity(id, 0.3);
    s.group.setSelection([]);
    s.group.setGridVisible(true);
    const taken = s.group.shownContent();
    expect(taken.calls.map((c) => c.key)).toEqual(["setStyle", "setBodies"]);
    // What changes afterwards is not in it.
    s.group.setStyle({ name: "second" } as unknown as Parameters<ViewGroup["setStyle"]>[0]);
    s.group.setBodyOpacity(id, 1);
    const own = new FakePane(new FakeHost({ left: 0, top: 0, width: 1280, height: 720 }));
    showContent(paneProxy(own), taken);
    expect(own.calls).toEqual([["setStyle", [{ name: "first" }]], ["setBodies", [[]]], ["setBodyOpacity", [id, 0.3]]]);
  });
});

describe("four views", () => {
  it("the first view keeps its camera in the perspective cell; top, front and right are held and orthographic", async () => {
    const s = await setup(SINGLE_LAYOUT);
    s.group.panBy(7, 0);
    const before = s.main.getView();
    s.group.setLayout(four);
    await s.attach();
    const snap = s.group.getSnapshot();
    expect(snap.panes.map((p) => p.content)).toEqual(["top", "perspective", "front", "right"]);
    expect(snap.panes[1]!.instance).toBe(0);
    expect(s.main.getView()).toEqual(before);
    expect(snap.active).toBe(1);
    for (const slot of [0, 2, 3]) {
      expect(snap.panes[slot]!.locked).toBe(true);
      expect(paneAt(s, slot).projection).toBe("orthographic");
      expect(paneAt(s, slot).lock).not.toBeNull();
    }
    expect(snap.panes[1]!.locked).toBe(false);
  });

  it("content goes to every view, and into a view that starts later; the sum of frames is reported", async () => {
    const s = await setup(SINGLE_LAYOUT);
    s.group.setBodies([]);
    s.group.setGridVisible(false);
    s.group.setSelection([{ kind: "body", bodyId: sceneIdOf("b1", "") }]);
    s.group.setLayout(four);
    await s.attach();
    for (const slot of [0, 2, 3]) {
      const names = paneAt(s, slot).calls.map((c) => c[0]);
      expect(names).toEqual(expect.arrayContaining(["setBodies", "setGridVisible", "setSelection"]));
      // Replayed in order: the content before the selection.
      expect(names.indexOf("setBodies")).toBeLessThan(names.indexOf("setSelection"));
    }
    const total = [0, 1, 2, 3].reduce((n, slot) => n + paneAt(s, slot).renders, 0);
    expect(s.group.renderCount).toBe(total);
  });

  it("bodies drawn elsewhere or fainter for the moment are so in every view, also in one that starts later, until new bodies come", async () => {
    const s = await setup(SINGLE_LAYOUT);
    const id = sceneIdOf("b1", "");
    s.group.setBodies([]);
    s.group.setLiveFades(new Map([[id, 0.5]]));
    s.group.setLivePlacements(new Map([[id, { move: [1, 2, 3], turn: [0, 0, 0, 1] }]]));
    s.group.setLayout(four);
    await s.attach();
    for (const pane of s.panes.values()) {
      const names = pane.calls.map((c) => c[0]);
      expect(names.indexOf("setBodies")).toBeLessThan(names.indexOf("setLiveFades"));
      expect(names).toContain("setLivePlacements");
    }
    const later = await setup(SINGLE_LAYOUT);
    later.group.setLiveFades(new Map([[id, 0.5]]));
    later.group.setBodies([]);
    later.group.setLayout(four);
    await later.attach();
    expect(paneAt(later, 0).calls.map((c) => c[0])).not.toContain("setLiveFades");
  });

  it("the crossings of the construction dialog go to every view, and into a view that starts later", async () => {
    const s = await setup(four);
    const marks = { chosen: { point: [1, 2, 3] as [number, number, number], number: 2, count: 3 }, others: [] };
    s.group.setCrossingMarks(marks);
    for (const slot of [0, 1, 2, 3]) {
      if (!s.panes.has(slot)) continue;
      expect(paneAt(s, slot).calls.filter((c) => c[0] === "setCrossingMarks").at(-1)?.[1]).toEqual([marks]);
    }
    const later = await setup(SINGLE_LAYOUT);
    later.group.setCrossingMarks(marks);
    later.group.setLayout(four);
    await later.attach();
    for (const slot of [2, 3]) expect(paneAt(later, slot).calls.filter((c) => c[0] === "setCrossingMarks").at(-1)?.[1]).toEqual([marks]);
  });

  it("a press or a pick in a view makes it active; camera commands then act on it only", async () => {
    const s = await setup(four);
    expect(s.group.getActiveSlot()).toBe(1);
    const picks: unknown[] = [];
    s.group.on("pick", (pick) => picks.push(pick));
    paneAt(s, 2).emit("pick", null, { shift: false, ctrl: false, alt: false, meta: false });
    expect(s.group.getActiveSlot()).toBe(2);
    expect(picks).toEqual([null]);
    s.group.activateAt(500, 100);
    expect(s.group.getActiveSlot()).toBe(1);
    const others = [0, 2, 3].map((slot) => paneAt(s, slot).getView());
    s.group.orbitBy(50, 0);
    expect(paneAt(s, 1).view.azimuth).not.toBe(0.5);
    expect([0, 2, 3].map((slot) => paneAt(s, slot).getView())).toEqual(others);
  });

  it("a guard keeps clicks on things it does not let through from everybody; clicks on nothing and a guard that was taken away change nothing", async () => {
    const s = await setup(four);
    const picks: unknown[] = [];
    s.group.on("pick", (pick) => picks.push(pick));
    const click = (pick: unknown) => paneAt(s, 2).emit("pick", pick, { shift: false, ctrl: false, alt: false, meta: false });
    const on = (bodyId: string) => ({ ref: { kind: "body", bodyId } });
    s.group.setPickGuard((pick) => pick.ref.kind === "body" && pick.ref.bodyId !== sceneIdOf("b2", ""));
    click(on("b1"));
    click(on("b2"));
    click(null);
    expect(picks).toEqual([on("b1"), null]);
    s.group.setPickGuard(null);
    click(on("b2"));
    expect(picks).toHaveLength(3);
  });

  it("the view event comes from the active view, and once more when another view becomes active", async () => {
    const s = await setup(four);
    const seen: ViewState[] = [];
    s.group.on("view", (v) => seen.push(v));
    paneAt(s, 1).orbitBy(10);
    paneAt(s, 3).emit("view", paneAt(s, 3).getView());
    expect(seen).toHaveLength(1);
    s.group.activate(3);
    expect(seen).toHaveLength(2);
    expect(seen[1]!.azimuth).toBeCloseTo(Math.PI / 2, 9);
  });

  it("panning or zooming a coupled view moves the other coupled ones with it, never the perspective; orbiting there does nothing", async () => {
    const s = await setup(four);
    const persp = paneAt(s, 1).getView();
    s.group.activate(2);
    s.group.panBy(20, 15);
    s.group.zoomBy(0.5);
    const front = paneAt(s, 2).getView();
    for (const slot of [0, 3]) {
      const v = paneAt(s, slot).getView();
      expect(v.target).toEqual(front.target);
      expect(mmPerPixel(v, 300)).toBeCloseTo(mmPerPixel(front, 300), 9);
    }
    expect(paneAt(s, 0).view.elevation).toBeCloseTo(Math.PI / 2, 9);
    expect(paneAt(s, 3).view.azimuth).toBeCloseTo(Math.PI / 2, 9);
    expect(paneAt(s, 1).getView()).toEqual(persp);
    const before = paneAt(s, 2).getView();
    s.group.orbitBy(80, 0);
    expect(paneAt(s, 2).getView()).toEqual(before);
    expect(s.group.activeLocked()).toBe(true);
  });

  it("coupling off releases the held directions; the views keep where they are", async () => {
    const s = await setup(four);
    s.group.setCoupled(false);
    for (const slot of [0, 2, 3]) expect(paneAt(s, slot).lock).toBeNull();
    expect(s.group.getSnapshot().panes.every((p) => !p.locked)).toBe(true);
    s.group.activate(2);
    s.group.panBy(30, 0);
    expect(paneAt(s, 0).view.target[0]).not.toBe(paneAt(s, 2).view.target[0]);
  });

  it("fit on a coupled view fits the coupled views together", async () => {
    const s = await setup(four);
    s.group.activate(0);
    s.group.panBy(40, 40);
    s.group.fitAll(false);
    const top = paneAt(s, 0).getView();
    expect(top.target).toEqual([0, 0, 0]);
    expect(paneAt(s, 2).getView().target).toEqual([0, 0, 0]);
    expect(mmPerPixel(paneAt(s, 3).getView(), 300)).toBeCloseTo(mmPerPixel(top, 300), 9);
  });

  it("region drags come in the coordinates of the whole area; the region is evaluated back in its own view", async () => {
    const s = await setup(four);
    const drags: { start: readonly number[]; point: readonly number[] }[] = [];
    s.group.on("regionDrag", (e) => drags.push(e));
    const right = paneAt(s, 3);
    right.emit("regionDrag", { phase: "start", start: [10, 20], point: [10, 20], modifiers: {}, pointerType: "mouse" } satisfies Parameters<ViewportEvents["regionDrag"]>[0] | object);
    expect(drags[0]!.start).toEqual([411, 321]);
    s.group.selectRegion({ kind: "rect", minX: 411, minY: 321, maxX: 450, maxY: 350, mode: "inside" } as never);
    const call = right.calls.find((c) => c[0] === "selectRegion")!;
    expect(call[1][0]).toMatchObject({ minX: 10, minY: 20, maxX: 49, maxY: 49 });
  });

  it("back to one view: the first view stays (in step with its content), the others are disposed", async () => {
    const s = await setup(four);
    const others = [0, 2, 3].map((slot) => paneAt(s, slot));
    s.group.setLayoutKind("one");
    expect(others.every((p) => p.disposed)).toBe(true);
    expect(s.main.disposed).toBe(false);
    expect(s.main.lock).toBeNull();
    expect(s.group.getSnapshot().panes.map((p) => p.instance)).toEqual([0]);
  });
});

describe("the open sketch", () => {
  const normals = { xy: { x: 0, y: 0, z: 1 }, xz: { x: 0, y: -1, z: 0 }, yz: { x: 1, y: 0, z: 0 } } as const;
  const sketch = (plane: "xy" | "xz" | "yz") => ({ sketchId: "f1", plane: { kind: "originPlane", plane }, frame: { normal: normals[plane] } }) as unknown as SketchView;
  /** A sketch on a sloped body face: no standard view looks along its normal. */
  const sloped = { sketchId: "f2", plane: { kind: "bodyFace" }, frame: { normal: { x: 0, y: -Math.SQRT1_2, z: Math.SQRT1_2 } } } as unknown as SketchView;
  const options = { highlight: "band" as const, colour: "green" as const, showConstraints: true, showDimensions: true };

  it("opens in the active free view and stays there: other views cannot become active, the layout cannot change", async () => {
    const s = await setup(four);
    s.group.sketchLayer().setSketch(sketch("xy"), options);
    expect(s.group.getSketchSlot()).toBe(1);
    expect(paneAt(s, 1).sketchCalls).toHaveLength(1);
    expect(paneAt(s, 0).sketchCalls).toHaveLength(0);
    s.group.activate(3);
    expect(s.group.getActiveSlot()).toBe(1);
    s.group.setLayoutKind("twoH");
    expect(s.group.getLayout().kind).toBe("four");
    s.group.sketchLayer().setSketch(null, options);
    expect(s.group.getSketchSlot()).toBeNull();
    s.group.activate(3);
    expect(s.group.getActiveSlot()).toBe(3);
  });

  it("asks the pane the sketch is in which ids the display checkboxes leave out", async () => {
    const s = await setup(four);
    s.group.sketchLayer().setSketch(sketch("xy"), options);
    paneAt(s, 1).hidden = new Set(["l5", "p9"]);
    expect([...s.group.sketchLayer().hiddenIds!()]).toEqual(["l5", "p9"]);
    expect(paneAt(s, 0).hidden.size).toBe(0);
  });

  it("from a coupled view that does not face the plane it goes to the free view; from one that faces it, it stays", async () => {
    const s = await setup(four);
    s.group.activate(2);
    s.group.sketchLayer().setSketch(sketch("xy"), options);
    expect(s.group.getSketchSlot()).toBe(1);
    expect(s.group.getActiveSlot()).toBe(1);
    s.group.sketchLayer().setSketch(null, options);
    s.group.activate(2);
    s.group.sketchLayer().setSketch(sketch("xz"), options);
    expect(s.group.getSketchSlot()).toBe(2);
    expect(paneAt(s, 2).lock).not.toBeNull();
  });

  it("a sketch on a sloped body face, which no standard view looks along, opens in the free view", async () => {
    const s = await setup(four);
    s.group.activate(2);
    s.group.sketchLayer().setSketch(sloped, options);
    expect(s.group.getSketchSlot()).toBe(1);
    expect(paneAt(s, 1).sketchCalls).toHaveLength(1);
    s.group.sketchLayer().setSketch(null, options);
    // An axis-parallel face (the top of a box, normal +Z) is faced by the coupled top view like the plane xy.
    s.group.activate(0);
    s.group.sketchLayer().setSketch(sketch("xy"), options);
    expect(s.group.getSketchSlot()).toBe(0);
  });

  it("when every view is coupled, the active one is released for the sketch and held again afterwards", async () => {
    const all: ViewLayout = { kind: "three", contents: ["top", "front", "right"], coupled: true };
    const s = await setup(all);
    s.group.activate(2);
    s.group.sketchLayer().setSketch(sketch("xy"), options);
    expect(s.group.getSketchSlot()).toBe(2);
    expect(paneAt(s, 2).lock).toBeNull();
    s.group.sketchLayer().setSketch(null, options);
    expect(paneAt(s, 2).lock).not.toBeNull();
  });
});

describe("what a hovered constraint symbol lights (setRelated)", () => {
  const plane = { sketchId: "f1", plane: { kind: "originPlane", plane: "xy" }, frame: { normal: { x: 0, y: 0, z: 1 } } } as unknown as SketchView;
  const options = { highlight: "band" as const, colour: "green" as const, showConstraints: true, showDimensions: true };

  it("goes to the pane the sketch is in, and a refused layout change leaves it there", async () => {
    const s = await setup(four);
    s.group.sketchLayer().setSketch(plane, options);
    s.group.sketchLayer().setRelated?.(["l1", "l2"]);
    expect(paneAt(s, 1).related).toEqual(["l1", "l2"]);
    s.group.setLayoutKind("twoH");
    s.group.activate(3);
    expect(s.group.getLayout().kind).toBe("four");
    expect([0, 2, 3].map((i) => paneAt(s, i).related)).toEqual([[], [], []]);
  });

  it("goes out in the old pane when the pane that is current has changed since: nothing stays lit behind", async () => {
    const s = await setup(four);
    s.group.sketchLayer().setSketch(plane, options);
    s.group.sketchLayer().setRelated?.(["l1"]);
    s.group.sketchLayer().setSketch(null, options);
    // Another view becomes the active one; the call that switches the highlight off (the overlay leaving) arrives there.
    s.group.activate(3);
    s.group.sketchLayer().setRelated?.([]);
    expect(paneAt(s, 1).related).toEqual([]);
    expect(paneAt(s, 3).related).toEqual([]);
  });

  it("a new set in another pane takes the old one out", async () => {
    const s = await setup(four);
    s.group.sketchLayer().setSketch(plane, options);
    s.group.sketchLayer().setRelated?.(["l1"]);
    s.group.sketchLayer().setSketch(null, options);
    s.group.activate(2);
    s.group.sketchLayer().setRelated?.(["l9"]);
    expect(paneAt(s, 1).related).toEqual([]);
    expect(paneAt(s, 2).related).toEqual(["l9"]);
  });
});

describe("coupling with views of different size", () => {
  it("keeps the millimetres per pixel equal, not the zoom value", async () => {
    const s = await setup(withCoupling(withKind(SINGLE_LAYOUT, "three"), true));
    // Three: the large perspective left, top and front stacked right; make the top cell lower than the front one.
    const top = paneAt(s, 1);
    const front = paneAt(s, 2);
    top.host.rect = { ...top.host.rect, height: 200 };
    s.group.activate(2);
    s.group.zoomBy(0.8);
    expect(mmPerPixel(top.getView(), 200)).toBeCloseTo(mmPerPixel(front.getView(), front.host.rect.height), 9);
  });
});

describe("one view shown alone", () => {
  const loose = withCoupling(four, false);

  /** Four views without coupling, each panned to a place of its own. */
  async function panned() {
    const layouts: ViewLayout[] = [];
    const s = await setup(loose, (l) => layouts.push(l));
    [0, 1, 2, 3].forEach((slot, i) => {
      s.group.activate(slot);
      s.group.panBy(10 * (i + 1), 0);
    });
    layouts.length = 0;
    return { s, layouts, before: [0, 1, 2, 3].map((slot) => paneAt(s, slot).getView()) };
  }

  it("shows the chosen view over the whole area with its own camera, takes the others away and remembers the layout", async () => {
    const { s, layouts, before } = await panned();
    const others = [0, 1, 3].map((slot) => paneAt(s, slot));
    s.group.showAlone(2);
    await s.attach();
    const snap = s.group.getSnapshot();
    expect(snap.layout.kind).toBe("one");
    expect(snap.panes.map((p) => [p.instance, p.content])).toEqual([[0, "front"]]);
    expect(snap.solo).toEqual({ layout: loose, slot: 2 });
    expect(snap.active).toBe(0);
    expect(s.main.getView()).toEqual(before[2]);
    expect(others.filter((p) => p !== s.main).every((p) => p.disposed)).toBe(true);
    // The host keeps the full layout in the address bar, not the layout of the one view.
    expect(layouts.at(-1)).toEqual(loose);
    expect(s.group.getSolo()).toEqual({ layout: loose, slot: 2 });
  });

  it("brings the layout back with every view camera; the view that was alone keeps what it did while alone", async () => {
    const { s, layouts, before } = await panned();
    s.group.showAlone(2);
    await s.attach();
    s.group.panBy(5, 0);
    const alone = s.main.getView();
    expect(alone.target[0]).toBe(before[2]!.target[0] + 5);
    s.group.showAll();
    await s.attach();
    const snap = s.group.getSnapshot();
    expect(snap.solo).toBeNull();
    expect(snap.layout).toEqual(loose);
    expect(snap.panes.map((p) => p.content)).toEqual(loose.contents);
    expect(snap.panes[2]!.instance).toBe(0);
    expect(paneAt(s, 2).getView()).toEqual(alone);
    for (const slot of [0, 1, 3]) {
      const now = paneAt(s, slot).getView();
      expect(now.target, `view ${slot}`).toEqual(before[slot]!.target);
      expect(now.distance, `view ${slot}`).toBe(before[slot]!.distance);
      expect(now.azimuth, `view ${slot}`).toBeCloseTo(before[slot]!.azimuth, 12);
    }
    expect(snap.active).toBe(2);
    expect(layouts.at(-1)).toEqual(loose);
  });

  it("coupled views come back sharing pan and zoom, also when the coupled view moved while it was alone", async () => {
    const s = await setup(four);
    s.group.activate(2);
    s.group.panBy(20, 15);
    s.group.showAlone(2);
    await s.attach();
    s.group.panBy(7, 0);
    const target = s.main.getView().target;
    s.group.showAll();
    await s.attach();
    expect(s.group.getSnapshot().panes.map((p) => p.locked)).toEqual([true, false, true, true]);
    for (const slot of [0, 2, 3]) expect(paneAt(s, slot).getView().target, `view ${slot}`).toEqual(target);
    expect(mmPerPixel(paneAt(s, 0).getView(), 300)).toBeCloseTo(mmPerPixel(paneAt(s, 2).getView(), 300), 9);
  });

  it("alone, even a coupled standard view is free (nothing to be coupled with), and it comes back held", async () => {
    const s = await setup(four);
    s.group.showAlone(2);
    await s.attach();
    expect(s.group.getSnapshot().panes[0]!.locked).toBe(false);
    expect(s.group.activeLocked()).toBe(false);
    expect(s.main.lock).toBeNull();
    s.group.showAll();
    await s.attach();
    expect(s.group.getSnapshot().panes[2]!.locked).toBe(true);
    expect(paneAt(s, 2).lock).not.toBeNull();
  });

  it("the layout list: the remembered kind brings the views back, another kind replaces the remembered layout", async () => {
    const { s, layouts } = await panned();
    s.group.showAlone(0);
    await s.attach();
    s.group.setLayoutKind("four");
    await s.attach();
    expect(s.group.getSnapshot().solo).toBeNull();
    expect(s.group.getSnapshot().panes).toHaveLength(4);
    s.group.showAlone(1);
    await s.attach();
    s.group.setLayoutKind("twoH");
    await s.attach();
    const snap = s.group.getSnapshot();
    expect(snap.solo).toBeNull();
    expect(snap.layout.kind).toBe("twoH");
    expect(snap.panes.map((p) => p.content)).toEqual(["perspective", "front"]);
    expect(layouts.at(-1)!.kind).toBe("twoH");
  });

  it("one view from the layout list while a view is alone ends the alone state and says so in the address bar", async () => {
    const layouts: ViewLayout[] = [];
    const t = await setup(loose, (l) => layouts.push(l));
    t.group.showAlone(2);
    await t.attach();
    t.group.setLayoutKind("one");
    expect(t.group.getSnapshot().solo).toBeNull();
    expect(t.group.getSnapshot().layout.kind).toBe("one");
    expect(layouts.at(-1)!.kind).toBe("one");
  });

  it("the coupling switch while alone is kept for the layout that comes back", async () => {
    const layouts: ViewLayout[] = [];
    const s = await setup(four, (l) => layouts.push(l));
    s.group.showAlone(2);
    await s.attach();
    s.group.setCoupled(false);
    expect(s.group.getSolo()!.layout.coupled).toBe(false);
    expect(layouts.at(-1)!.coupled).toBe(false);
    s.group.showAll();
    await s.attach();
    expect(s.group.getLayout().coupled).toBe(false);
    expect(s.group.getSnapshot().panes.every((p) => !p.locked)).toBe(true);
  });

  it("what the alone view shows is chosen in its header; the layout that comes back shows it in the cell the view came from", async () => {
    const s = await setup(loose);
    s.group.showAlone(2);
    await s.attach();
    s.group.setContent(0, "right");
    expect(s.group.getSnapshot().panes[0]!.content).toBe("right");
    expect(s.group.getSolo()!.layout.contents).toEqual(["top", "perspective", "right", "right"]);
    s.group.showAll();
    await s.attach();
    expect(s.group.getSnapshot().panes.map((p) => p.content)).toEqual(["top", "perspective", "right", "right"]);
    expect(s.group.getSnapshot().panes[2]!.instance).toBe(0);
    // Another slot, or the content it shows already, changes nothing.
    s.group.showAlone(1);
    await s.attach();
    const before = s.group.getSnapshot();
    s.group.setContent(1, "top");
    s.group.setContent(0, "perspective");
    expect(s.group.getSnapshot()).toBe(before);
  });

  it("does nothing with one view, for a cell that is not there, when a view is alone already, and while a sketch is open", async () => {
    const one = await setup(SINGLE_LAYOUT);
    one.group.showAlone();
    expect(one.group.getSolo()).toBeNull();
    const s = await setup(four);
    const before = s.group.getSnapshot();
    s.group.showAlone(9);
    s.group.showAlone(-1);
    s.group.showAll();
    expect(s.group.getSnapshot()).toBe(before);
    s.group.showAlone(2);
    await s.attach();
    const alone = s.group.getSnapshot();
    s.group.showAlone(0);
    expect(s.group.getSnapshot()).toBe(alone);
    s.group.showAll();
    await s.attach();
    const sketch = { sketchId: "f1", plane: { kind: "originPlane", plane: "xy" }, frame: { normal: { x: 0, y: 0, z: 1 } } } as unknown as SketchView;
    const options = { highlight: "band" as const, colour: "green" as const, showConstraints: true, showDimensions: true };
    s.group.sketchLayer().setSketch(sketch, options);
    const open = s.group.getSnapshot();
    s.group.showAlone(1);
    expect(s.group.getSnapshot()).toBe(open);
    expect(s.group.getSolo()).toBeNull();
  });

  it("a sketch opens in the one view that is alone; the layout can come back only after the sketch is closed", async () => {
    const s = await setup(four);
    s.group.showAlone(1);
    await s.attach();
    const sketch = { sketchId: "f1", plane: { kind: "originPlane", plane: "xy" }, frame: { normal: { x: 0, y: 0, z: 1 } } } as unknown as SketchView;
    const options = { highlight: "band" as const, colour: "green" as const, showConstraints: true, showDimensions: true };
    s.group.sketchLayer().setSketch(sketch, options);
    expect(s.group.getSketchSlot()).toBe(0);
    s.group.showAll();
    expect(s.group.getSolo()).not.toBeNull();
    s.group.sketchLayer().setSketch(null, options);
    s.group.showAll();
    expect(s.group.getSolo()).toBeNull();
  });
});

describe("the start view and Home", () => {
  it("the start direction goes to every view, also to one that starts later", async () => {
    const s = await setup(SINGLE_LAYOUT);
    const start = { direction: [0, -1, 0] as [number, number, number], up: [0, 0, 1] as [number, number, number] };
    s.group.setStartDirection(start);
    expect(s.main.calls.filter((c) => c[0] === "setStartDirection")).toEqual([["setStartDirection", [start]]]);
    s.group.setLayout(four);
    await s.attach();
    for (const slot of [0, 2, 3]) expect(paneAt(s, slot).calls.filter((c) => c[0] === "setStartDirection")).toEqual([["setStartDirection", [start]]]);
    s.group.setStartDirection(null);
    for (const slot of [0, 1, 2, 3]) expect(paneAt(s, slot).calls.at(-1)).toEqual(["setStartDirection", [null]]);
  });

  it("the isometric view goes to the active view; a held direction cannot turn, so for it the isometric view is the joint fit", async () => {
    const s = await setup(four);
    s.group.goIsometric(false);
    expect(paneAt(s, 1).calls.some((c) => c[0] === "goIsometric")).toBe(true);
    for (const slot of [0, 2, 3]) expect(paneAt(s, slot).calls.some((c) => c[0] === "goIsometric")).toBe(false);
    s.group.activate(2);
    s.group.panBy(20, 20);
    s.group.goIsometric(false);
    expect(paneAt(s, 2).calls.some((c) => c[0] === "goIsometric")).toBe(false);
    expect(paneAt(s, 2).view.target).toEqual([0, 0, 0]);
    expect(paneAt(s, 0).view.target).toEqual([0, 0, 0]);
  });

  it("opening a document turns every free view to the start view; the coupled views keep their directions and follow the content again", async () => {
    const s = await setup(four);
    for (const slot of [0, 1, 2, 3]) paneAt(s, slot).follows = false;
    const directions = [0, 2, 3].map((slot) => [paneAt(s, slot).view.azimuth, paneAt(s, slot).view.elevation]);
    s.group.showStartView();
    expect(paneAt(s, 1).calls.filter((c) => c[0] === "showStartView")).toHaveLength(1);
    for (const slot of [0, 2, 3]) {
      expect(paneAt(s, slot).calls.some((c) => c[0] === "showStartView")).toBe(false);
      expect(paneAt(s, slot).follows).toBe(true);
    }
    expect([0, 2, 3].map((slot) => [paneAt(s, slot).view.azimuth, paneAt(s, slot).view.elevation])).toEqual(directions);
  });
});

describe("a group that was disposed still answers", () => {
  it("what a host may ask once more while it lets go (the canvas, the backend, the selection, the view) does not throw", async () => {
    const s = await setup(four);
    s.group.dispose();
    expect(() => s.group.canvas).not.toThrow();
    expect(s.group.canvas).toBe(s.main.canvas);
    expect(() => s.group.backend).not.toThrow();
    expect(() => s.group.getView()).not.toThrow();
    expect(() => s.group.contentBounds()).not.toThrow();
    expect(() => s.group.getGraphics()).not.toThrow();
    expect(() => s.group.setLayoutKind("one")).not.toThrow();
    expect(() => s.group.showAlone(1)).not.toThrow();
    expect(s.group.getSolo()).toBeNull();
  });
});

describe("the section", () => {
  const content = (key: string) => ({ surfaces: [], combs: [], sections: [{ key, bodies: [sceneIdOf("b1", "")], point: [0, 0, 0] as const, normal: [0, 0, 1] as const, showCap: true }] });
  const shown = (s: Setup) => s.group.getSnapshot().panes.map((p) => p.section);
  /** What a view was told last; a view that was told nothing shows it. */
  const told = (s: Setup, slot: number) => paneAt(s, slot).calls.filter((c) => c[0] === "setSectionShown").at(-1)?.[1][0] ?? true;

  it("is shown in every view, can be switched off in one, and no view has a switch while there is none", async () => {
    const s = await setup(four);
    expect(shown(s)).toEqual([null, null, null, null]);
    s.group.setAnalysis(content("a1"));
    expect(shown(s)).toEqual([true, true, true, true]);
    s.group.setSectionShownIn(2, false);
    expect(shown(s)).toEqual([true, true, false, true]);
    expect([0, 1, 2, 3].map((slot) => told(s, slot))).toEqual([true, true, false, true]);
    // The plane moves: the view stays without it. The eye off and on again: the same.
    s.group.setAnalysis(content("a1"));
    s.group.setAnalysis({ surfaces: [], combs: [] });
    expect(shown(s)).toEqual([null, null, null, null]);
    s.group.setAnalysis(content("a1"));
    expect(shown(s)).toEqual([true, true, false, true]);
    s.group.setSectionShownIn(2, true);
    expect(shown(s)).toEqual([true, true, true, true]);
    expect(told(s, 2)).toBe(true);
  });

  it("another one is shown in every view again", async () => {
    const s = await setup(four);
    s.group.setAnalysis(content("a1"));
    s.group.setSectionShownIn(0, false);
    s.group.setAnalysis(content("a2"));
    expect(shown(s)).toEqual([true, true, true, true]);
    expect(told(s, 0)).toBe(true);
  });

  it("a view shown alone keeps its switch, and the others have theirs when they come back; a single view always shows it", async () => {
    const s = await setup(four);
    s.group.setAnalysis(content("a1"));
    s.group.setSectionShownIn(0, false);
    s.group.setSectionShownIn(3, false);
    s.group.showAlone(0);
    await s.attach();
    expect(shown(s)).toEqual([false]);
    s.group.showAll();
    await s.attach();
    expect(shown(s)).toEqual([false, true, true, false]);
    s.group.setLayout(SINGLE_LAYOUT);
    await s.attach();
    expect(shown(s)).toEqual([true]);
    expect(told(s, 0)).toBe(true);
  });

  it("another one that comes while a view is alone is shown in all of them again, also in the ones that come back", async () => {
    const s = await setup(four);
    s.group.setAnalysis(content("a1"));
    s.group.setSectionShownIn(0, false);
    s.group.setSectionShownIn(3, false);
    s.group.showAlone(0);
    await s.attach();
    s.group.setAnalysis(content("a2"));
    s.group.showAll();
    await s.attach();
    expect(shown(s)).toEqual([true, true, true, true]);
    expect([0, 1, 2, 3].map((slot) => told(s, slot))).toEqual([true, true, true, true]);
  });

  it("switched off in a view that is still starting stays off in it", async () => {
    const s = await setup(four);
    s.group.setAnalysis(content("a1"));
    s.group.showAlone(0);
    await s.attach();
    s.group.showAll();
    // The other views are on their way and have no camera and no drawing yet.
    s.group.setSectionShownIn(2, false);
    expect(shown(s)).toEqual([true, true, false, true]);
    await s.attach();
    expect(shown(s)).toEqual([true, true, false, true]);
    expect(told(s, 2)).toBe(false);
  });

  it("switched off in a view that is put away again before it has started is still off when it comes back", async () => {
    const s = await setup(four);
    s.group.setAnalysis(content("a1"));
    s.group.setSectionShownIn(3, false);
    s.group.showAlone(0);
    await s.attach();
    s.group.showAll();
    s.group.showAlone(0);
    s.group.showAll();
    await s.attach();
    expect(shown(s)).toEqual([true, true, true, false]);
    expect(told(s, 3)).toBe(false);
  });

  it("its handle goes to every view and into one that starts later, and a drag in any view is passed on", async () => {
    const s = await setup(SINGLE_LAYOUT);
    const handle = { point: [0, 0, 0] as const, normal: [0, 0, 1] as const, offset: 4, half: [10, 10] as const };
    s.group.setSectionHandle(handle);
    s.group.setLayout(four);
    await s.attach();
    for (const slot of [0, 2, 3]) expect(paneAt(s, slot).calls.filter((c) => c[0] === "setSectionHandle").at(-1)?.[1]).toEqual([handle]);
    const seen: unknown[] = [];
    s.group.on("sectionHandle", (offset, phase) => seen.push([offset, phase]));
    paneAt(s, 2).emit("sectionHandle", 7, "move");
    paneAt(s, 2).emit("sectionHandle", 4, "cancel");
    expect(seen).toEqual([[7, "move"], [4, "cancel"]]);
  });
});
