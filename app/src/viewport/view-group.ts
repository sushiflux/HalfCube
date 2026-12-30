// The multi-view behind the Viewport interface: up to four views (panes), each a viewport of its own on a canvas of its own, that
// the rest of the app talks to as if it were one. Content and display state (bodies, sketches, preview, selection, grid, display
// style, graphics options ...) go to every pane and are replayed into a pane that starts later; camera commands (fit, standard
// views, saved views, projection) go to the active pane; picking and the hits under the pointer go to the pane under the point,
// and region drags are moved between the pane's own coordinates and those of the whole view area. The coupled standard views
// (view-layout.ts) keep their direction and share pan and zoom: a move in one of them is applied to the others at once.
// Every pane renders on demand on its own, so a pane nobody touches draws nothing (its rest image finishes and it stops).
// The layout model itself (which cell shows what, the coupling math) is pure and lives in view-layout.ts.
import type { ViewLight } from "./view-lights.ts";
import type { AxisKey, PageRect, Projection, StandardViewName, StartDirection, TipDirection, TurnDirection, ViewState } from "./camera.ts";
import type { Bounds, Vec3 } from "./math.ts";
import type { Region } from "./region-select.ts";
import type { HitEntry, SelectFilter } from "./select-model.ts";
import type { ConstructionPickable } from "./construction-pick.ts";
import type { PaleContent } from "./pale.ts";
import type { CrossingMarks } from "./crossing-marks.ts";
import type { CosmeticThread } from "./thread-cosmetic.ts";
import type { SketchLayer } from "./sketch/types.ts";
import type { BodyViewLook } from "../materials/appearance.ts";
import type { SurfacePixelSource } from "../materials/surface-pixels.ts";
import { applyPlacement, type Placement, type Quat } from "../assembly/placement.ts";
import { startDirectionIn } from "./view-frame.ts";
import type { SceneId } from "./scene-id.ts";
import type {
  AnalysisContent,
  BackendInfo,
  BodyData,
  CameraPose,
  DisplayStyle,
  EntityRef,
  ExtrudeHandle,
  FitTarget,
  FrameStats,
  MoveHandlesData,
  OrbitMode,
  OrbitPivotMode,
  OriginInfo,
  OriginParts,
  PaneViewport,
  PickKind,
  PickResult,
  PlaneFrame,
  PlaneId,
  PlanePoint,
  PasteTargetData,
  PictureLook,
  PreviewData,
  ProfileData,
  ProfileOptions,
  RendererRequest,
  SectionHandle,
  SketchData,
  SurfaceHit,
  Viewport,
  ViewportEvents,
} from "./types.ts";
import type { GraphicsOptions } from "./graphics.ts";
import type { NavigationPreset, WheelZoomDirection } from "./navigation.ts";
import type { ViewportStyle } from "./style.ts";
import {
  SINGLE_LAYOUT,
  assignInstances,
  contentDirection,
  contentProjection,
  coupledView,
  distanceForScale,
  fitCoupled,
  isLocked,
  layoutGrid,
  layoutsEqual,
  paneTitle,
  shiftRegion,
  sketchSlotFor,
  soloLayout,
  viewForContent,
  withContent,
  withCoupling,
  withKind,
  type LayoutKind,
  type PaneTitle,
  type ViewContent,
  type ViewLayout,
} from "./view-layout.ts";

/** One pane as the React side draws it. */
export interface PaneInfo {
  slot: number;
  /** Stable id of the running view in this cell (the React key); 0 is the view the window started with. */
  instance: number;
  content: ViewContent;
  /** The direction is held (a coupled standard view). */
  locked: boolean;
  /** What the name in the header says, derived from the camera (a standard view turned away says "perspective" or "orthographic"). */
  title: PaneTitle;
  /** CSS grid area of the cell. */
  area: string;
  /** The running view; null while it is still starting. */
  viewport: PaneViewport<SceneId> | null;
  /** The view of this cell could not start (the other panes keep working). */
  failed: boolean;
  /** Whether this view is cut by the section; null while there is no section to show. */
  section: boolean | null;
}

/** One view of a larger layout shown alone: the layout that comes back and the cell the view came from. */
export interface SoloInfo {
  layout: ViewLayout;
  slot: number;
}

export interface GroupSnapshot {
  /** The layout of the views that are shown now (one view while one is shown alone). */
  layout: ViewLayout;
  /** Set while one view is shown alone: the full layout behind it. */
  solo: SoloInfo | null;
  active: number;
  /** The pane a sketch is open in (null = none); the active pane stays there until the sketch is closed. */
  sketchSlot: number | null;
  panes: readonly PaneInfo[];
  columns: string;
  rows: string;
}

export interface ViewGroupOptions {
  layout?: ViewLayout;
  /** Starts the view of a further pane in its host element (the same options as the first one). */
  createPane: (host: HTMLElement) => Promise<PaneViewport<SceneId>>;
  /** A further pane could not start (the group keeps working with the others). */
  onPaneError?: (error: Error) => void;
  /** The layout changed (the host keeps it, e.g. in the address bar). While one view is shown alone this is the full layout behind it. */
  onLayout?: (layout: ViewLayout) => void;
}

/** The camera of a view as it was when it left the screen (a view shown alone hides the others), to put it back later. */
interface SavedCamera {
  view: ViewState;
  /** The camera had not been moved by the user: it follows the content again. */
  follows: boolean;
  /** The section was switched off in this view. */
  sectionOff: boolean;
}

/** One view shown alone: the layout that comes back, the cell the view came from and the cameras of every cell. */
interface Solo {
  layout: ViewLayout;
  slot: number;
  cameras: readonly (SavedCamera | null)[];
}

interface Instance {
  id: number;
  host: HTMLElement | null;
  viewport: PaneViewport<SceneId> | null;
  /** What the pane shows; a change turns its camera. */
  content: ViewContent | null;
  title: PaneTitle;
  offs: (() => void)[];
  disposed: boolean;
  starting: boolean;
  failed: boolean;
  /** The section is switched off in this view (its header); kept only as long as the view is there. */
  sectionOff: boolean;
}

type Listeners = { [E in keyof ViewportEvents<SceneId>]: Set<ViewportEvents<SceneId>[E]> };

/** The state that every pane gets, in the order it is replayed into a new pane. */
type ReplayKey =
  | "setStyle"
  | "setSky"
  | "setStartDirection"
  | "setNavigationPreset"
  | "setWheelZoomDirection"
  | "setReducedMotion"
  | "setDisplayStyle"
  | "setSeeThrough"
  | "setOrbitMode"
  | "setOrbitPivotMode"
  | "setOrbitPivot"
  | "setGridVisible"
  | "setPictureLook"
  | "setLights"
  | "setOriginVisible"
  | "setOriginParts"
  | "setBodies"
  | "setLivePlacements"
  | "setLiveFades"
  | "setSurfacePictures"
  | "setBodyLooks"
  | "setPale"
  | "setSketches"
  | "setPreview"
  | "setPreviewPickable"
  | "setPreviewOutline"
  | "setHoverExpander"
  | "setProfiles"
  | "setAnalysis"
  | "setExtrudeHandle"
  | "setSectionHandle"
  | "setMoveHandles"
  | "setPasteTarget"
  | "setGuideLines"
  | "setPlaneChoice"
  | "setConstructionPickables"
  | "setCrossingMarks"
  | "setCosmeticThreads"
  | "setPickKinds"
  | "setPickScope"
  | "setSelectFilter"
  | "setSelectThrough"
  | "setMarkFill"
  | "setRegionInput"
  | "setSelection";
const replayOrder: readonly ReplayKey[] = [
  "setStyle",
  "setSky",
  "setStartDirection",
  "setNavigationPreset",
  "setWheelZoomDirection",
  "setReducedMotion",
  "setDisplayStyle",
  "setSeeThrough",
  "setOrbitMode",
  "setOrbitPivotMode",
  "setOrbitPivot",
  "setGridVisible",
  "setPictureLook",
  "setLights",
  "setOriginVisible",
  "setOriginParts",
  "setBodies",
  "setLivePlacements",
  "setLiveFades",
  "setSurfacePictures",
  "setBodyLooks",
  "setPale",
  "setSketches",
  "setPreview",
  "setPreviewPickable",
  "setPreviewOutline",
  "setHoverExpander",
  "setProfiles",
  "setAnalysis",
  "setExtrudeHandle",
  "setSectionHandle",
  "setMoveHandles",
  "setPasteTarget",
  "setGuideLines",
  "setPlaneChoice",
  "setConstructionPickables",
  "setCrossingMarks",
  "setCosmeticThreads",
  "setPickKinds",
  "setPickScope",
  "setSelectFilter",
  "setSelectThrough",
  "setMarkFill",
  "setRegionInput",
  "setSelection",
];

/** What a picture of the view shows: the model as it is drawn, without what only serves working with it (marks, handles, previews, the grid, the origin). */
const pictureKeys: readonly ReplayKey[] = ["setStyle", "setSky", "setDisplayStyle", "setBodies", "setSurfacePictures", "setBodyLooks", "setPale", "setSketches", "setCosmeticThreads"];

/** What the views show at one moment, for a view of its own that draws pictures of it (picture-view.ts). Nothing that changes later changes it. */
export interface ShownContent {
  readonly calls: readonly { readonly key: ReplayKey; readonly args: readonly unknown[] }[];
  readonly opacities: ReadonlyMap<SceneId, number>;
  readonly graphics: GraphicsOptions;
  readonly displayStyle: DisplayStyle;
  readonly renderer: RendererRequest;
}

/** Gives a view what the views showed. */
export function showContent(viewport: PaneViewport<SceneId>, shown: ShownContent): void {
  for (const { key, args } of shown.calls) {
    (viewport[key] as unknown as (...a: unknown[]) => void).apply(viewport, [...args]);
    if (key === "setBodies") for (const [id, opacity] of shown.opacities) viewport.setBodyOpacity(id, opacity);
  }
}

/** The test hooks of a pane (dev channel), forwarded to the active pane. */
type HookPane = Record<string, ((...args: unknown[]) => unknown) | undefined>;

export class ViewGroup implements Viewport<SceneId> {
  private readonly root: HTMLElement;
  private readonly options: ViewGroupOptions;
  private readonly instances = new Map<number, Instance>();
  /** The view the window started with, kept for good: it answers the group's questions even after the group is disposed. */
  private readonly first: PaneViewport<SceneId>;
  private layout: ViewLayout;
  /** Set while one view of a larger layout is shown alone (layout is then the layout of that one view). */
  private solo: Solo | null = null;
  /** Cameras to put into views that start later (by instance id): what they showed before they were taken off the screen. */
  private readonly restore = new Map<number, SavedCamera>();
  /** Instance id per slot. */
  private ids: number[];
  private nextId = 1;
  private activeSlot: number;
  private sketchSlotIndex: number | null = null;
  /** The pane that holds the ids lit by sketchLayer().setRelated, or null when none are lit. */
  private relatedPane: PaneViewport<SceneId> | null = null;
  /** True while the sketch pane is a coupled view whose direction is released for the sketch. */
  private sketchUnlocked = false;
  private readonly listeners: Listeners = {
    hover: new Set(),
    pick: new Set(),
    contextMenu: new Set(),
    view: new Set(),
    originHover: new Set(),
    extrudeHandle: new Set(),
    sectionHandle: new Set(),
    sectionArrow: new Set(),
    moveHandles: new Set(),
    graphics: new Set(),
    regionDrag: new Set(),
    hits: new Set(),
  };
  private readonly replay = new Map<ReplayKey, unknown[]>();
  private readonly opacities = new Map<SceneId, number>();
  /** The section that is shown now (null: none), and the last one there was: another one is shown in every view again. */
  private sectionKey: string | null = null;
  private lastSectionKey: string | null = null;
  private graphicsPatch: Partial<GraphicsOptions> = {};
  /** Set while the group itself moves panes (coupling, broadcast): their view events are not passed on to the coupling again. */
  private propagating = false;
  private broadcasting = false;
  private hoverSlot: number | null = null;
  private regionSlot: number | null = null;
  private pickGuard: ((pick: PickResult<SceneId>) => boolean) | null = null;
  private hitsSlot: number | null = null;
  private readonly storeListeners = new Set<() => void>();
  private snapshot: GroupSnapshot;
  private readonly sketchListeners = new Set<() => void>();
  private sketchOff: (() => void) | null = null;
  private sketchTarget: PaneViewport<SceneId> | null = null;
  private readonly resizeObserver: ResizeObserver;
  private resyncRaf = 0;
  private disposed = false;

  constructor(main: PaneViewport<SceneId>, mainHost: HTMLElement, root: HTMLElement, options: ViewGroupOptions) {
    this.root = root;
    this.first = main;
    this.options = options;
    this.layout = options.layout ?? SINGLE_LAYOUT;
    const assigned = assignInstances([], null, this.layout, 1);
    this.ids = assigned.ids;
    this.nextId = assigned.nextId;
    this.activeSlot = Math.max(0, this.ids.indexOf(0));
    this.resizeObserver = new ResizeObserver(() => this.scheduleResync());
    for (const id of this.ids) this.instances.set(id, this.newInstance(id));
    const first = this.instances.get(0)!;
    first.host = mainHost;
    this.resizeObserver.observe(mainHost);
    this.adopt(first, main);
    const mainContent = this.layout.contents[this.activeSlot] ?? "perspective";
    // The single view stays exactly as it starts; a start layout without a perspective cell turns the first view.
    if (mainContent !== "perspective") this.turnToContent(first, mainContent, true);
    this.applyLocks();
    this.snapshot = this.buildSnapshot();
  }

  // --- the layout and the active pane ---------------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.storeListeners.add(listener);
    return () => { this.storeListeners.delete(listener); };
  };

  getSnapshot = (): GroupSnapshot => this.snapshot;

  getLayout(): ViewLayout {
    return this.layout;
  }

  getActiveSlot(): number {
    return this.activeSlot;
  }

  /** The pane a sketch is open in, or null. */
  getSketchSlot(): number | null {
    return this.sketchSlotIndex;
  }

  /** The running view of a cell (null while it starts or for a cell outside the layout). For the host's overlays and the tests. */
  paneViewport(slot: number): PaneViewport<SceneId> | null {
    const id = this.ids[slot];
    return id === undefined ? null : (this.instances.get(id)?.viewport ?? null);
  }

  paneCount(): number {
    return this.ids.length;
  }

  /** Whether the active pane holds its direction (orbiting is off there). */
  activeLocked(): boolean {
    return this.lockedAt(this.activeSlot);
  }

  /** A split of the area: every view gets the content that split has by default. One view shown alone ends (the split replaces it). */
  setLayoutKind(kind: LayoutKind): void {
    if (this.solo && this.solo.layout.kind === kind) {
      this.showAll();
      return;
    }
    this.setLayout(withKind(this.solo?.layout ?? this.layout, kind));
  }

  /** What a view shows. While one view is shown alone it is the only one (slot 0), and the full layout behind it follows. */
  setContent(slot: number, content: ViewContent): void {
    if (!this.solo) {
      this.setLayout(withContent(this.layout, slot, content));
      return;
    }
    if (this.disposed || this.sketchSlotIndex !== null || slot !== 0 || this.layout.contents[0] === content) return;
    const remembered = withContent(this.solo.layout, this.solo.slot, content);
    this.solo = { ...this.solo, layout: remembered };
    this.transition(withContent(this.layout, 0, content));
  }

  setCoupled(coupled: boolean): void {
    if (!this.solo) {
      this.setLayout(withCoupling(this.layout, coupled));
      return;
    }
    // Alone, a view has nothing to be coupled with; the switch is kept for the layout that comes back.
    if (this.disposed || this.sketchSlotIndex !== null || this.solo.layout.coupled === coupled) return;
    this.solo = { ...this.solo, layout: withCoupling(this.solo.layout, coupled) };
    this.layout = withCoupling(this.layout, coupled);
    this.notify();
    this.options.onLayout?.(this.solo.layout);
  }

  /** The full layout and the cell of the view that is shown alone, or null. */
  getSolo(): SoloInfo | null {
    return this.solo ? { layout: this.solo.layout, slot: this.solo.slot } : null;
  }

  /**
   * A new layout; refused while a sketch is open (the sketch stays in its pane). One view shown alone ends: the layout replaces it and
   * every view of it starts from the content it has by default.
   */
  setLayout(next: ViewLayout): void {
    if (this.disposed || this.sketchSlotIndex !== null) return;
    if (this.solo) {
      this.solo = null;
      this.restore.clear();
      if (layoutsEqual(next, this.layout)) {
        this.notify();
        this.options.onLayout?.(next);
        return;
      }
    } else if (layoutsEqual(next, this.layout)) {
      return;
    }
    this.transition(next);
  }

  /**
   * Shows one view of the layout alone, over the whole area (default: the active one). The others are taken off the screen and
   * their cameras kept; "showAll" brings the layout back with them. Does nothing with one view, while one is alone already, and
   * while a sketch is open.
   */
  showAlone(slot: number = this.activeSlot): void {
    if (this.disposed || this.sketchSlotIndex !== null || this.solo || this.ids.length < 2 || slot < 0 || slot >= this.ids.length) return;
    const cameras = this.ids.map((id) => this.cameraOf(this.instances.get(id)));
    this.solo = { layout: this.layout, slot, cameras };
    this.transition(soloLayout(this.layout, slot), { mainSlot: 0 });
    // The view that is alone keeps the camera it had, whatever view the first one was before.
    const own = cameras[slot];
    const first = this.instances.get(0);
    if (own && first) {
      this.putCamera(first, own);
      this.notify();
    }
  }

  /** The views of the layout come back, each with the camera it had; the view that was alone keeps what it did while alone. */
  showAll(): void {
    const solo = this.solo;
    if (!solo || this.disposed || this.sketchSlotIndex !== null) return;
    this.solo = null;
    this.transition(solo.layout, { mainSlot: solo.slot, cameras: solo.cameras });
  }

  /** Moves from the current layout to `next`: views that stay keep their camera, new ones start, the ones that go are disposed. */
  private transition(next: ViewLayout, options: { mainSlot?: number; cameras?: readonly (SavedCamera | null)[] } = {}): void {
    const activeId = this.ids[this.activeSlot];
    const wasLocked = new Set(this.ids.filter((_, slot) => this.lockedAt(slot)));
    const { ids, nextId } = assignInstances(this.ids, this.layout, next, this.nextId, options.mainSlot);
    for (const id of this.ids) if (!ids.includes(id)) this.disposeInstance(id);
    this.layout = next;
    this.ids = ids;
    this.nextId = nextId;
    for (const id of ids) if (!this.instances.has(id)) this.instances.set(id, this.newInstance(id));
    // A view that comes back from being taken off the screen gets its camera when it has started.
    if (options.cameras) ids.forEach((id, slot) => {
      const saved = options.cameras![slot];
      if (!saved || id === 0) return;
      this.restore.set(id, saved);
      this.instances.get(id)!.sectionOff = saved.sectionOff;
    });
    // A single view has no header, so nothing in it could switch the section on again: it always shows it.
    if (ids.length === 1 && !this.solo) for (const instance of this.instances.values()) this.putSection(instance, false);
    const kept = activeId === undefined ? -1 : ids.indexOf(activeId);
    this.activeSlot = kept >= 0 ? kept : Math.max(0, ids.indexOf(0));
    ids.forEach((id, slot) => {
      const instance = this.instances.get(id)!;
      if (instance.viewport && instance.content !== next.contents[slot]) this.turnToContent(instance, next.contents[slot]!);
    });
    this.applyLocks();
    // A coupled pane that was coupled before keeps the shared pan and zoom; otherwise the coupled panes are fitted together.
    const preferred = options.mainSlot !== undefined && this.lockedAt(options.mainSlot) && this.instances.get(0)?.viewport ? options.mainSlot : ids.findIndex((id, slot) => this.lockedAt(slot) && wasLocked.has(id) && this.instances.get(id)?.viewport);
    this.settleCoupling(preferred);
    this.notify();
    this.emitActiveView();
    this.options.onLayout?.(this.solo ? this.solo.layout : next);
  }

  /** The camera of a view for putting it back later; of one that is still starting the camera it is about to get (null for a new one). */
  private cameraOf(instance: Instance | undefined): SavedCamera | null {
    const vp = instance?.viewport;
    if (instance && !vp) return this.restore.get(instance.id) ?? null;
    return instance && vp ? { view: vp.getTargetView(), follows: vp.followsContent(), sectionOff: instance.sectionOff } : null;
  }

  /** Puts a camera into a view at once (a view that has not started yet gets it when it has). */
  private putCamera(instance: Instance, saved: SavedCamera): void {
    const vp = instance.viewport;
    if (!vp) {
      this.restore.set(instance.id, saved);
      return;
    }
    // The group moves the view itself: its view events are no move for the coupling (settleCoupling decides afterwards).
    const was = this.propagating;
    this.propagating = true;
    try {
      vp.setDirectionLock(null);
      vp.setProjection(saved.view.projection ?? "perspective", false);
      vp.setView(saved.view, false);
    } finally {
      this.propagating = was;
    }
    if (saved.follows) vp.followContent();
    this.putSection(instance, saved.sectionOff);
    // The layout holds the direction again where it wants to (a coupled view).
    this.applyLocks();
  }

  /** Makes a pane the active one (keyboard, saved views and "Einpassen" act on it); ignored while a sketch holds another pane. */
  activate(slot: number): void {
    if (slot < 0 || slot >= this.ids.length) return;
    const next = this.sketchSlotIndex ?? slot;
    if (next === this.activeSlot) return;
    this.activeSlot = next;
    this.notify();
    this.emitActiveView();
  }

  /** Activates the pane under a client point (the navigation modes of the bar start their own drags). */
  activateAt(clientX: number, clientY: number): void {
    const slot = this.slotAt(clientX, clientY);
    if (slot !== null) this.activate(slot);
  }

  /** The host element of a cell was mounted: its view starts there. */
  attachHost(instanceId: number, host: HTMLElement | null): void {
    if (!host || this.disposed) return;
    const instance = this.instances.get(instanceId);
    if (!instance || instance.disposed || instance.host === host) return;
    instance.host = host;
    this.resizeObserver.observe(host);
    if (instance.viewport || instance.starting) return;
    instance.starting = true;
    this.options.createPane(host).then(
      (viewport) => {
        instance.starting = false;
        if (instance.disposed || this.disposed) {
          viewport.dispose();
          return;
        }
        this.adopt(instance, viewport);
        this.replayInto(viewport);
        // Its switch in the header works before it has started.
        viewport.setSectionShown(!instance.sectionOff);
        const slot = this.ids.indexOf(instance.id);
        if (slot >= 0) this.turnToContent(instance, this.layout.contents[slot]!, true);
        // A view that was taken off the screen and comes back has its camera from before; a new one fits the content.
        const saved = this.restore.get(instance.id);
        this.restore.delete(instance.id);
        if (saved) this.putCamera(instance, saved);
        this.applyLocks();
        if (slot >= 0 && this.lockedAt(slot)) {
          // A coupled view that comes back takes pan and zoom from the first view when that one is coupled too (it is the view that was
          // alone and may have moved); otherwise the coupled views settle on the first one the user had moved.
          const first = this.ids.indexOf(0);
          if (saved && first >= 0 && first !== slot && this.lockedAt(first)) this.syncCoupled(first);
          else this.settleCoupling(-1, saved ? -1 : slot);
        }
        this.notify();
        if (slot === this.activeSlot) this.emitActiveView();
      },
      (error: unknown) => {
        instance.starting = false;
        instance.failed = true;
        this.notify();
        this.options.onPaneError?.(error instanceof Error ? error : new Error(String(error)));
      },
    );
  }

  // --- content and display state: every pane --------------------------------------------------------------------------

  setStyle(style: ViewportStyle): void { this.broadcast("setStyle", [style]); }
  setNavigationPreset(preset: NavigationPreset): void { this.broadcast("setNavigationPreset", [preset]); }
  setWheelZoomDirection(direction: WheelZoomDirection): void { this.broadcast("setWheelZoomDirection", [direction]); }
  setReducedMotion(mode: boolean | "auto"): void { this.broadcast("setReducedMotion", [mode]); }

  setBodies(bodies: readonly BodyData<SceneId>[]): void {
    this.opacities.clear();
    this.replay.delete("setLivePlacements");
    this.replay.delete("setLiveFades");
    this.broadcast("setBodies", [bodies]);
    this.refitCoupled();
    for (const listener of [...this.moveListeners]) listener(null);
  }

  /** The ids of the bodies that were given last, shown or not. */
  bodyIds(): SceneId[] {
    return this.bodiesGiven().map((b) => b.id);
  }
  /** The bodies that were given last and where they belong. */
  bodiesGiven(): readonly Pick<BodyData<SceneId>, "id" | "at">[] {
    return (this.replay.get("setBodies")?.[0] as readonly BodyData<SceneId>[] | undefined) ?? [];
  }

  /**
   * Where bodies are while they are dragged: every pane draws them there, without a new fit of the coupled views (the content is the same). `whole`: how everything
   * together is turned, on a turntable; only for who listens (onMoved).
   */
  setLivePlacements(placements: ReadonlyMap<SceneId, Placement> | null, whole?: Placement): void {
    this.broadcast("setLivePlacements", [placements]);
    for (const listener of [...this.moveListeners]) listener(placements, whole);
  }
  private readonly moveListeners = new Set<(placements: ReadonlyMap<SceneId, Placement> | null, whole?: Placement) => void>();
  /** Told where bodies are drawn for the moment, whoever moves them (null: where they belong, also when there are other bodies). The caller of setLivePlacements waits for the listener. */
  onMoved(listener: (placements: ReadonlyMap<SceneId, Placement> | null, whole?: Placement) => void): () => void {
    this.moveListeners.add(listener);
    return () => void this.moveListeners.delete(listener);
  }
  setLiveFades(fades: ReadonlyMap<SceneId, number> | null): void { this.broadcast("setLiveFades", [fades]); }

  setSketches(sketches: readonly SketchData<SceneId>[]): void {
    this.broadcast("setSketches", [sketches]);
    this.refitCoupled();
  }

  setPreview(preview: PreviewData<SceneId> | null): void { this.broadcast("setPreview", [preview]); }
  setPreviewPickable(on: boolean): void { this.broadcast("setPreviewPickable", [on]); }
  setPreviewOutline(ids: readonly SceneId[]): void { this.broadcast("setPreviewOutline", [ids]); }
  setHoverExpander(expand: ((ref: EntityRef<SceneId>) => readonly EntityRef<SceneId>[]) | null): void { this.broadcast("setHoverExpander", [expand]); }
  setProfiles(profiles: readonly ProfileData<SceneId>[] | null, options?: ProfileOptions): void { this.broadcast("setProfiles", [profiles, options]); }
  setAnalysis(content: AnalysisContent<SceneId> | null): void {
    this.broadcast("setAnalysis", [content]);
    const key = content?.sections?.[0]?.key ?? null;
    if (key === this.sectionKey) return;
    this.sectionKey = key;
    if (key !== null && key !== this.lastSectionKey) {
      this.lastSectionKey = key;
      for (const instance of this.instances.values()) this.putSection(instance, false);
      // The views that are off the screen now come back with this section too: they were switched off for another one.
      if (this.solo) this.solo = { ...this.solo, cameras: this.solo.cameras.map((c) => c && { ...c, sectionOff: false }) };
    }
    this.notify();
  }

  /** Switches the section off or on in one view; the others and the document stay as they are. */
  setSectionShownIn(slot: number, on: boolean): void {
    const id = this.ids[slot];
    const instance = id === undefined ? undefined : this.instances.get(id);
    if (!instance || instance.sectionOff === !on) return;
    this.putSection(instance, !on);
    this.notify();
    if (slot === this.activeSlot) this.emitActiveView();
  }

  /** Asked for every click on something before it is passed on: a click it answers with false reaches nobody. Null: every click is passed on. */
  setPickGuard(guard: ((pick: PickResult<SceneId>) => boolean) | null): void {
    this.pickGuard = guard;
  }

  private putSection(instance: Instance, off: boolean): void {
    instance.sectionOff = off;
    // A view that is still starting takes this with the camera it gets then.
    const saved = this.restore.get(instance.id);
    if (saved) this.restore.set(instance.id, { ...saved, sectionOff: off });
    instance.viewport?.setSectionShown(!off);
  }

  setExtrudeHandle(handle: ExtrudeHandle | null): void { this.broadcast("setExtrudeHandle", [handle]); }
  setSectionHandle(handle: SectionHandle | null): void { this.broadcast("setSectionHandle", [handle]); }
  sectionBox(): DOMRect | null { return this.active().sectionBox(); }
  setMoveHandles(data: MoveHandlesData | null): void { this.broadcast("setMoveHandles", [data]); }
  setPasteTarget(data: PasteTargetData | null): void { this.broadcast("setPasteTarget", [data]); }
  setGuideLines(segments: Float64Array | null): void { this.broadcast("setGuideLines", [segments]); }
  setGridVisible(visible: boolean): void { this.broadcast("setGridVisible", [visible]); }
  setPictureLook(look: PictureLook | null): void { this.broadcast("setPictureLook", [look]); }
  setLights(lights: readonly ViewLight[]): void { this.broadcast("setLights", [lights]); }
  setOriginVisible(visible: boolean): void { this.broadcast("setOriginVisible", [visible]); }
  setOriginParts(parts: OriginParts): void { this.broadcast("setOriginParts", [parts]); }
  setPlaneChoice(on: boolean): void { this.broadcast("setPlaneChoice", [on]); }
  setDisplayStyle(style: DisplayStyle): void { this.broadcast("setDisplayStyle", [style]); }
  /** The see-through look while the right Alt key is held: every pane, in sketch mode too. */
  setSeeThrough(on: boolean): void { this.broadcast("setSeeThrough", [on]); }
  setConstructionPickables(items: readonly ConstructionPickable<SceneId>[] | null): void { this.broadcast("setConstructionPickables", [items]); }
  setCrossingMarks(marks: CrossingMarks | null): void { this.broadcast("setCrossingMarks", [marks]); }
  setCosmeticThreads(items: readonly CosmeticThread<SceneId>[] | null): void { this.broadcast("setCosmeticThreads", [items]); }
  setPickKinds(kinds: readonly PickKind[] | null): void { this.broadcast("setPickKinds", [kinds]); }
  setPickScope(takes: ((ref: EntityRef<SceneId>) => boolean) | null): void { this.broadcast("setPickScope", [takes]); }
  setSelectFilter(filter: SelectFilter): void { this.broadcast("setSelectFilter", [filter]); }
  setSelectThrough(on: boolean): void { this.broadcast("setSelectThrough", [on]); }
  setMarkFill(on: boolean): void { this.broadcast("setMarkFill", [on]); }
  setRegionInput(on: boolean): void { this.broadcast("setRegionInput", [on]); }
  setSelection(refs: readonly EntityRef<SceneId>[]): void { this.broadcast("setSelection", [refs]); }
  setOrbitPivot(point: Vec3 | null): void { this.broadcast("setOrbitPivot", [point]); }
  setOrbitPivotMode(mode: OrbitPivotMode): void { this.broadcast("setOrbitPivotMode", [mode]); }
  /** The orbit mode is one switch for every pane (like the display style and the grid). */
  setOrbitMode(mode: OrbitMode, animate?: boolean): void {
    this.replay.set("setOrbitMode", [mode, false]);
    this.forEachPane((vp) => vp.setOrbitMode(mode, animate));
  }

  setGraphics(options: Partial<GraphicsOptions>): void {
    this.graphicsPatch = { ...this.graphicsPatch, ...options };
    this.forEachPane((vp) => vp.setGraphics(options));
  }

  setSurfacePictures(source: SurfacePixelSource | null): void { this.broadcast("setSurfacePictures", [source]); }
  setBodyLooks(looks: ReadonlyMap<SceneId, BodyViewLook>): void { this.broadcast("setBodyLooks", [looks]); }

  setPale(pale: PaleContent<SceneId>): void { this.broadcast("setPale", [pale]); }

  setBodyOpacity(bodyId: SceneId, opacity: number): void {
    this.opacities.set(bodyId, opacity);
    this.forEachPane((vp) => vp.setBodyOpacity(bodyId, opacity));
  }

  setHover(ref: EntityRef<SceneId> | null): void {
    this.forEachPane((vp) => vp.setHover(ref));
  }

  cancelRegionDrag(): void {
    this.forEachPane((vp) => vp.cancelRegionDrag());
  }

  requestRender(): void {
    this.forEachPane((vp) => vp.requestRender());
  }

  resetFrameStats(): void {
    this.forEachPane((vp) => vp.resetFrameStats());
  }

  getGraphics(): GraphicsOptions { return this.main().getGraphics(); }
  getDisplayStyle(): DisplayStyle { return this.main().getDisplayStyle(); }
  getSeeThrough(): boolean { return this.main().getSeeThrough(); }
  offerPick(ref: EntityRef<SceneId>): boolean { return this.main().offerPick(ref); }
  getSelectFilter(): SelectFilter { return this.main().getSelectFilter(); }
  getSelectThrough(): boolean { return this.main().getSelectThrough(); }
  getOrbitPivotMode(): OrbitPivotMode { return this.main().getOrbitPivotMode(); }
  getOrbitMode(): OrbitMode { return this.main().getOrbitMode(); }
  getBodyOpacity(bodyId: SceneId): number | null { return this.main().getBodyOpacity(bodyId); }
  getBodyLook(bodyId: SceneId): BodyViewLook | null { return this.main().getBodyLook(bodyId); }
  getSelection(): readonly EntityRef<SceneId>[] { return this.main().getSelection(); }
  getHover(): EntityRef<SceneId> | null { return (this.hoverSlot !== null ? this.paneViewport(this.hoverSlot) : null)?.getHover() ?? this.main().getHover(); }
  contentBounds(): Bounds { return this.main().contentBounds(); }
  originInfo(): OriginInfo { return this.active().originInfo(); }

  // --- camera: the active pane ------------------------------------------------------------------------------------------

  getView(): ViewState { return this.active().getView(); }
  setView(view: ViewState, animate?: boolean): void { this.active().setView(view, animate); }
  alignToAxis(key: AxisKey, animate?: boolean): void { this.active().alignToAxis(key, animate); }
  flipView(animate?: boolean): void { this.active().flipView(animate); }
  getTargetView(): ViewState { return this.active().getTargetView(); }
  fittedView(view: ViewState): ViewState { return this.active().fittedView(view); }
  turnView(direction: TurnDirection, animate?: boolean): void { this.active().turnView(direction, animate); }
  tipView(direction: TipDirection, animate?: boolean): void { this.active().tipView(direction, animate); }
  showStandardView(name: StandardViewName, animate?: boolean): void { this.active().showStandardView(name, animate); }
  zoomToSelection(animate?: boolean): boolean { return this.active().zoomToSelection(animate); }
  zoomToTarget(target: FitTarget<SceneId> | readonly FitTarget<SceneId>[], animate?: boolean): boolean { return this.active().zoomToTarget(target, animate); }
  orbitBy(dxPx: number, dyPx: number): void { this.active().orbitBy(dxPx, dyPx); }
  panBy(dxPx: number, dyPx: number): void { this.active().panBy(dxPx, dyPx); }
  zoomBy(factor: number, clientX?: number, clientY?: number): void { this.active().zoomBy(factor, clientX, clientY); }
  beginOrbit(clientX?: number, clientY?: number): void { this.active().beginOrbit(clientX, clientY); }
  endOrbit(): void { this.forEachPane((vp) => vp.endOrbit()); }
  previousView(animate?: boolean): boolean { return this.active().previousView(animate); }
  nextView(animate?: boolean): boolean { return this.active().nextView(animate); }
  setProjection(projection: Projection, animate?: boolean): void { this.active().setProjection(projection, animate); }
  getProjection(): Projection { return this.active().getProjection(); }
  getCameraPose(): CameraPose { return this.active().getCameraPose(); }
  setCameraPose(pose: CameraPose, animate?: boolean): void { this.active().setCameraPose(pose, animate); }

  /** "Einpassen": the active pane; when it is coupled, every coupled pane together (they share pan and zoom). */
  fitAll(animate?: boolean): void {
    if (this.activeLocked()) this.fitCoupledPanes(animate ?? true, false);
    else this.active().fitAll(animate);
  }

  /** Beside a window that lies over the active pane; a coupled pane shares its place with the others and stays. */
  fitBeside(window: PageRect, animate?: boolean): boolean {
    return this.activeLocked() ? false : this.active().fitBeside(window, animate);
  }

  /** The start view of the active pane; a coupled pane cannot turn, so for it this is the joint fit. */
  goHome(animate?: boolean): void {
    if (this.activeLocked()) this.fitCoupledPanes(animate ?? true, false);
    else this.active().goHome(animate);
  }

  /** The standard isometric view of the active pane, fitted (a coupled pane cannot turn: the joint fit). */
  goIsometric(animate?: boolean): void {
    if (this.activeLocked()) this.fitCoupledPanes(animate ?? true, false);
    else this.active().goIsometric(animate);
  }

  /** The start view of the document: every pane returns to it with Home (and a pane that starts later learns it). Moves nothing. */
  /**
   * Every pane works in other coordinates from now on (PaneViewport.changeFrame); what the group was told in the old ones and would tell a pane that starts
   * later is converted with them. The content is the host's to give again.
   */
  changeFrame(at: Placement, sky: Quat): void {
    this.replay.set("setSky", [sky]);
    const start = this.replay.get("setStartDirection")?.[0] as StartDirection | null | undefined;
    if (start) this.replay.set("setStartDirection", [startDirectionIn(at, start)]);
    const pivot = this.replay.get("setOrbitPivot")?.[0] as Vec3 | null | undefined;
    if (pivot) this.replay.set("setOrbitPivot", [applyPlacement(at, pivot)]);
    this.broadcasting = true;
    try {
      this.forEachPane((vp) => vp.changeFrame(at, sky));
    } finally {
      this.broadcasting = false;
    }
  }

  setStartDirection(start: StartDirection | null): void { this.broadcast("setStartDirection", [start]); }

  /** A document was opened: every free pane turns to the start view; the coupled panes keep their directions and are fitted together again. */
  showStartView(): void {
    let coupled = false;
    this.ids.forEach((id, slot) => {
      const vp = this.instances.get(id)?.viewport;
      if (!vp) return;
      if (this.lockedAt(slot)) {
        coupled = true;
        vp.followContent();
      } else {
        vp.showStartView();
      }
    });
    if (coupled) this.refitCoupled();
  }

  whenIdle(): Promise<void> {
    return Promise.all(this.readyPanes().map((vp) => vp.whenIdle())).then(() => undefined);
  }

  capture(maxSide: number): Promise<Uint8Array | null> {
    return this.main().capture(maxSide);
  }

  // --- picking: the pane under the point --------------------------------------------------------------------------------

  pick(clientX: number, clientY: number, withProfiles = true): PickResult<SceneId> | null {
    return this.paneAtOrActive(clientX, clientY).pick(clientX, clientY, withProfiles);
  }

  pickAny(clientX: number, clientY: number): PickResult<SceneId> | null {
    return this.paneAtOrActive(clientX, clientY).pickAny(clientX, clientY);
  }

  pointOnPlane(clientX: number, clientY: number, plane: PlaneId | PlaneFrame): PlanePoint | null {
    return this.paneAtOrActive(clientX, clientY).pointOnPlane(clientX, clientY, plane);
  }

  surfaceAt(clientX: number, clientY: number): SurfaceHit<SceneId> | null {
    return this.paneAtOrActive(clientX, clientY).surfaceAt(clientX, clientY);
  }

  worldToClient(p: Vec3): { x: number; y: number; depth: number } | null {
    return this.active().worldToClient(p);
  }

  hitStack(clientX: number, clientY: number): HitEntry<SceneId>[] {
    return this.paneAtOrActive(clientX, clientY).hitStack(clientX, clientY);
  }

  cycleHit(delta: number): void {
    ((this.hitsSlot !== null ? this.paneViewport(this.hitsSlot) : null) ?? this.active()).cycleHit(delta);
  }

  /** A region in the coordinates of the whole view area (as the regionDrag events give them): evaluated in the pane it was drawn in. */
  selectRegion(region: Region, options?: { through?: boolean; filter?: SelectFilter }): EntityRef<SceneId>[] {
    const slot = this.regionSlot ?? this.activeSlot;
    const pane = this.paneViewport(slot) ?? this.active();
    const [dx, dy] = this.offsetOf(pane);
    return pane.selectRegion(shiftRegion(region, -dx, -dy), options);
  }

  on<E extends keyof ViewportEvents<SceneId>>(event: E, listener: ViewportEvents<SceneId>[E]): () => void {
    const set = this.listeners[event] as Set<ViewportEvents<SceneId>[E]>;
    set.add(listener);
    return () => { set.delete(listener); };
  }

  // --- the sketch layer: the pane the sketch was opened in ----------------------------------------------------------------

  private readonly sketchProxy: SketchLayer = {
    setSketch: (view, options) => {
      if (view && this.sketchSlotIndex === null) this.openSketch([view.frame.normal.x, view.frame.normal.y, view.frame.normal.z]);
      this.sketchPane().sketchLayer().setSketch(view, options);
      if (!view && this.sketchSlotIndex !== null) this.closeSketch();
    },
    setPreview: (preview) => this.sketchPane().sketchLayer().setPreview(preview),
    setHover: (hit) => this.sketchPane().sketchLayer().setHover(hit),
    setSelection: (ids) => this.sketchPane().sketchLayer().setSelection(ids),
    setRelated: (ids) => {
      const target = this.sketchPane();
      // The ids lit in a pane that is not the sketch's pane any more (the sketch closed and another view became active, a pane was replaced) go out there:
      // the call that switches them off arrives at the pane that is current now, not at the one that holds them.
      if (this.relatedPane !== null && this.relatedPane !== target) this.relatedPane.sketchLayer().setRelated?.([]);
      target.sketchLayer().setRelated?.(ids);
      this.relatedPane = ids.length > 0 ? target : null;
    },
    hoveredId: () => this.sketchPane().sketchLayer().hoveredId?.() ?? null,
    pick: (x, y, tolerancePx) => this.sketchPane().sketchLayer().pick(x, y, tolerancePx),
    hiddenIds: () => this.sketchPane().sketchLayer().hiddenIds?.() ?? new Set<string>(),
    snapFractions: (x, y) => this.sketchPane().sketchLayer().snapFractions(x, y),
    snapCorner: (x, y) => this.sketchPane().sketchLayer().snapCorner?.(x, y) ?? null,
    toSketch: (x, y) => this.sketchPane().sketchLayer().toSketch(x, y),
    toScreen: (u, v) => this.sketchPane().sketchLayer().toScreen(u, v),
    pxPerMm: () => this.sketchPane().sketchLayer().pxPerMm(),
    dimensionAnchors: () => this.sketchPane().sketchLayer().dimensionAnchors(),
    liveAnchors: () => this.sketchPane().sketchLayer().liveAnchors(),
    constraintAnchors: () => this.sketchPane().sketchLayer().constraintAnchors(),
    subscribe: (listener) => {
      this.sketchListeners.add(listener);
      this.retargetSketch(false);
      return () => { this.sketchListeners.delete(listener); };
    },
    alignToSketch: (animate) => this.sketchPane().sketchLayer().alignToSketch(animate),
    focusOn: (ids, animate) => this.sketchPane().sketchLayer().focusOn(ids, animate),
  };

  sketchLayer(): SketchLayer {
    return this.sketchProxy;
  }

  // --- what the Viewport interface reports for the group ------------------------------------------------------------------

  get backend(): BackendInfo {
    return this.main().backend;
  }

  get canvas(): HTMLCanvasElement {
    return this.main().canvas;
  }

  /** Frames drawn by all panes together. */
  get renderCount(): number {
    return this.readyPanes().reduce((sum, vp) => sum + vp.renderCount, 0);
  }

  resourceStats(): { geometries: number; textures: number; buffers: number; bufferBytes: number } {
    const out = { geometries: 0, textures: 0, buffers: 0, bufferBytes: 0 };
    for (const vp of this.readyPanes()) {
      const s = vp.resourceStats();
      out.geometries += s.geometries;
      out.textures += s.textures;
      out.buffers += s.buffers;
      out.bufferBytes += s.bufferBytes;
    }
    return out;
  }

  frameStats(): FrameStats {
    return this.active().frameStats();
  }

  // Test hooks of the dev channel: the active pane's (paneViewport gives those of any other pane).
  batchInfo(...args: unknown[]): unknown { return this.hook("batchInfo", args); }
  setBatchFrom(...args: unknown[]): unknown { return this.hook("setBatchFrom", args); }
  restInfo(...args: unknown[]): unknown { return this.hook("restInfo", args); }
  benchmarkFrames(...args: unknown[]): unknown { return this.hook("benchmarkFrames", args); }
  perfFrames(...args: unknown[]): unknown { return this.hook("perfFrames", args); }
  recentCpuTimes(...args: unknown[]): unknown { return this.hook("recentCpuTimes", args); }
  recordFrames(...args: unknown[]): unknown { return this.hook("recordFrames", args); }
  graphicsInfo(...args: unknown[]): unknown { return this.hook("graphicsInfo", args); }
  analysisInfo(...args: unknown[]): unknown { return this.hook("analysisInfo", args); }
  sketchArcLevel(...args: unknown[]): unknown { return this.hook("sketchArcLevel", args); }
  debugLoseGraphics(...args: unknown[]): unknown { return this.hook("debugLoseGraphics", args); }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.resyncRaf !== 0) cancelAnimationFrame(this.resyncRaf);
    this.resizeObserver.disconnect();
    this.sketchOff?.();
    this.sketchOff = null;
    for (const id of [...this.instances.keys()]) this.disposeInstance(id);
    this.storeListeners.clear();
  }

  // --- internals ----------------------------------------------------------------------------------------------------------

  private newInstance(id: number): Instance {
    return { id, host: null, viewport: null, content: null, title: "perspective", offs: [], disposed: false, starting: false, failed: false, sectionOff: false };
  }

  private adopt(instance: Instance, viewport: PaneViewport<SceneId>): void {
    instance.viewport = viewport;
    const slot = () => this.ids.indexOf(instance.id);
    instance.content = this.layout.contents[slot()] ?? "perspective";
    instance.title = paneTitle(viewport.getView());
    const emit = <E extends keyof ViewportEvents<SceneId>>(event: E, ...args: Parameters<ViewportEvents<SceneId>[E]>) => {
      for (const l of this.listeners[event]) (l as (...a: Parameters<ViewportEvents<SceneId>[E]>) => void)(...args);
    };
    instance.offs.push(
      viewport.on("view", (view) => {
        const s = slot();
        if (s < 0) return;
        const title = paneTitle(view);
        if (title !== instance.title) {
          instance.title = title;
          this.notify();
        }
        if (s === this.activeSlot) emit("view", view);
        if (!this.propagating && !this.broadcasting && this.lockedAt(s)) this.syncCoupled(s);
      }),
      viewport.on("hover", (pick) => {
        this.hoverSlot = slot();
        emit("hover", pick);
      }),
      viewport.on("pick", (pick, modifiers) => {
        const s = slot();
        if (s >= 0) this.activate(s);
        if (pick && this.pickGuard && !this.pickGuard(pick)) return;
        emit("pick", pick, modifiers);
      }),
      viewport.on("contextMenu", (pick, at) => {
        const s = slot();
        if (s >= 0) this.activate(s);
        emit("contextMenu", pick, at);
      }),
      viewport.on("originHover", (hover) => emit("originHover", hover)),
      viewport.on("extrudeHandle", (distance, phase) => emit("extrudeHandle", distance, phase)),
      viewport.on("sectionHandle", (offset, phase, side) => emit("sectionHandle", offset, phase, side)),
      viewport.on("sectionArrow", (side) => emit("sectionArrow", side)),
      viewport.on("moveHandles", (event) => emit("moveHandles", event)),
      viewport.on("graphics", (event) => emit("graphics", event)),
      viewport.on("regionDrag", (event) => {
        if (event.phase === "start") this.regionSlot = slot();
        const [dx, dy] = this.offsetOf(viewport);
        emit("regionDrag", { ...event, start: [event.start[0] + dx, event.start[1] + dy], point: [event.point[0] + dx, event.point[1] + dy] });
      }),
      viewport.on("hits", (info) => {
        if (info === null) {
          if (this.hitsSlot === slot()) this.hitsSlot = null;
          emit("hits", null);
          return;
        }
        this.hitsSlot = slot();
        const [dx, dy] = this.offsetOf(viewport);
        emit("hits", { ...info, x: info.x + dx, y: info.y + dy });
      }),
    );
    if (this.sketchListeners.size > 0) this.retargetSketch();
  }

  private disposeInstance(id: number): void {
    const instance = this.instances.get(id);
    if (!instance) return;
    instance.disposed = true;
    for (const off of instance.offs.splice(0)) off();
    if (instance.host) this.resizeObserver.unobserve(instance.host);
    if (this.sketchTarget && this.sketchTarget === instance.viewport) {
      this.sketchOff?.();
      this.sketchOff = null;
      this.sketchTarget = null;
    }
    instance.viewport?.dispose();
    instance.viewport = null;
    this.restore.delete(id);
    this.instances.delete(id);
  }

  private broadcast(key: ReplayKey, args: unknown[]): void {
    this.replay.set(key, args);
    this.broadcasting = true;
    try {
      this.forEachPane((vp) => (vp[key] as unknown as (...a: unknown[]) => void).apply(vp, args));
    } finally {
      this.broadcasting = false;
    }
  }

  /** Everything the panes were told so far, into a pane that has just started. */
  private replayInto(viewport: PaneViewport<SceneId>): void {
    this.broadcasting = true;
    try {
      for (const key of replayOrder) {
        const args = this.replay.get(key);
        if (args) (viewport[key] as unknown as (...a: unknown[]) => void).apply(viewport, args);
        if (key === "setBodies") for (const [id, opacity] of this.opacities) viewport.setBodyOpacity(id, opacity);
      }
      if (Object.keys(this.graphicsPatch).length > 0) viewport.setGraphics(this.graphicsPatch);
    } finally {
      this.broadcasting = false;
    }
  }

  /** What the views show now, apart from the camera and from where bodies are drawn for the moment only. */
  shownContent(): ShownContent {
    return {
      calls: pictureKeys.flatMap((key) => {
        const args = this.replay.get(key);
        return args ? [{ key, args: [...args] }] : [];
      }),
      opacities: new Map(this.opacities),
      graphics: this.getGraphics(),
      displayStyle: this.getDisplayStyle(),
      renderer: this.backend.requested,
    };
  }

  private forEachPane(action: (viewport: PaneViewport<SceneId>) => void): void {
    for (const vp of this.readyPanes()) action(vp);
  }

  /** The running panes, in slot order. */
  private readyPanes(): PaneViewport<SceneId>[] {
    const out: PaneViewport<SceneId>[] = [];
    for (const id of this.ids) {
      const vp = this.instances.get(id)?.viewport;
      if (vp) out.push(vp);
    }
    return out;
  }

  /** The view the window started with: it always runs, and after the group is disposed it still answers (a host may ask once more). */
  private main(): PaneViewport<SceneId> {
    return this.first;
  }

  private active(): PaneViewport<SceneId> {
    return this.paneViewport(this.activeSlot) ?? this.main();
  }

  private sketchPane(): PaneViewport<SceneId> {
    return (this.sketchSlotIndex !== null ? this.paneViewport(this.sketchSlotIndex) : null) ?? this.active();
  }

  private lockedAt(slot: number): boolean {
    return isLocked(this.layout, slot) && !(this.sketchUnlocked && slot === this.sketchSlotIndex);
  }

  /** The pane whose canvas holds a client point (null outside every pane). */
  private slotAt(clientX: number, clientY: number): number | null {
    for (let slot = 0; slot < this.ids.length; slot++) {
      const host = this.instances.get(this.ids[slot]!)?.host;
      if (!host) continue;
      const r = host.getBoundingClientRect();
      if (clientX >= r.left && clientX < r.right && clientY >= r.top && clientY < r.bottom) return slot;
    }
    return null;
  }

  private paneAtOrActive(clientX: number, clientY: number): PaneViewport<SceneId> {
    const slot = this.slotAt(clientX, clientY);
    return (slot !== null ? this.paneViewport(slot) : null) ?? this.active();
  }

  /** Where a pane's canvas sits in the whole view area, CSS px. */
  private offsetOf(viewport: PaneViewport<SceneId>): [number, number] {
    const a = viewport.canvas.getBoundingClientRect();
    const b = this.root.getBoundingClientRect();
    return [a.left - b.left, a.top - b.top];
  }

  private hook(name: string, args: unknown[]): unknown {
    const fn = (this.active() as unknown as HookPane)[name];
    if (typeof fn !== "function") throw new Error(`The view has no ${name}.`);
    return fn.apply(this.active(), args);
  }

  /** Turns a pane to what it shows now: its direction and projection; target and zoom stay. A new pane also fits the content. */
  private turnToContent(instance: Instance, content: ViewContent, fresh = false): void {
    const vp = instance.viewport;
    if (!vp) return;
    instance.content = content;
    const follows = vp.followsContent();
    // The group turns the pane itself: its view events are no move for the coupling (settleCoupling decides afterwards).
    const wasPropagating = this.propagating;
    this.propagating = true;
    try {
      vp.setDirectionLock(null);
      vp.setProjection(contentProjection(content), false);
      vp.setView(viewForContent(vp.getTargetView(), content), false);
      if (fresh) vp.fitAll(false);
    } finally {
      this.propagating = wasPropagating;
    }
    // A pane the user has not moved yet keeps following the content (setView and fitAll count as a move).
    if (fresh || follows) vp.followContent();
  }

  /** Holds or releases the direction of every pane as the layout (and an open sketch) wants it. */
  private applyLocks(): void {
    this.propagating = true;
    try {
      this.ids.forEach((id, slot) => {
        const vp = this.instances.get(id)?.viewport;
        if (!vp) return;
        const want = this.lockedAt(slot) ? contentDirection(this.layout.contents[slot]!) : null;
        const have = vp.getDirectionLock();
        if (want === null && have !== null) vp.setDirectionLock(null);
        else if (want !== null && (have === null || have.azimuth !== want.azimuth || have.elevation !== want.elevation)) vp.setDirectionLock(want);
      });
    } finally {
      this.propagating = false;
    }
  }

  /** Gives every other coupled pane the target and the millimetres per pixel of this one. */
  private syncCoupled(sourceSlot: number): void {
    const source = this.paneViewport(sourceSlot);
    if (!source) return;
    const sourceHeight = this.heightOf(sourceSlot);
    const view = source.getView();
    this.propagating = true;
    try {
      this.ids.forEach((id, slot) => {
        if (slot === sourceSlot || !this.lockedAt(slot)) return;
        const vp = this.instances.get(id)?.viewport;
        if (!vp) return;
        const follows = vp.followsContent();
        vp.setView(coupledView(view, sourceHeight, this.layout.contents[slot]!, this.heightOf(slot)), false);
        if (follows && source.followsContent()) vp.followContent();
      });
    } finally {
      this.propagating = false;
    }
  }

  /**
   * Fits the coupled panes together: the same target and scale, chosen so the content shows in each of them. `onlyFollowing` limits
   * it to panes that still follow the content (the user has not moved them), as after new content.
   */
  private fitCoupledPanes(animate: boolean, onlyFollowing: boolean): void {
    const slots = this.ids.flatMap((id, slot) => (this.lockedAt(slot) && this.instances.get(id)?.viewport ? [slot] : []));
    if (slots.length === 0) return;
    const panes = slots.map((slot) => this.paneViewport(slot)!);
    if (onlyFollowing && !panes.every((vp) => vp.followsContent())) return;
    const fit = fitCoupled(
      this.main().contentBounds(),
      slots.map((slot) => ({ content: this.layout.contents[slot]!, widthPx: this.widthOf(slot), heightPx: this.heightOf(slot) })),
    );
    this.propagating = true;
    try {
      slots.forEach((slot, i) => {
        const vp = panes[i]!;
        const view = viewForContent({ target: fit.target, azimuth: 0, elevation: 0, distance: distanceForScale(fit.mmPerPx, this.heightOf(slot)) }, this.layout.contents[slot]!);
        vp.setView(view, animate);
        if (onlyFollowing) vp.followContent();
      });
    } finally {
      this.propagating = false;
    }
  }

  /** After new content: the coupled panes that still follow it are fitted together (each pane alone would pick its own scale). */
  private refitCoupled(): void {
    this.fitCoupledPanes(false, true);
  }

  /**
   * Brings the coupled panes into one target and scale: fitted together while none of them was moved by the user, otherwise taken
   * from `preferred` (when it is coupled and running) or from the first one the user has moved. `skip` is a pane that just started
   * and has nothing of its own to give.
   */
  private settleCoupling(preferred: number, skip = -1): void {
    const slots = this.ids.flatMap((id, slot) => (this.lockedAt(slot) && this.instances.get(id)?.viewport ? [slot] : []));
    if (slots.length === 0) return;
    const others = slots.filter((slot) => slot !== skip);
    if (others.every((slot) => this.paneViewport(slot)!.followsContent())) {
      this.fitCoupledPanes(false, true);
      return;
    }
    const source = others.includes(preferred) ? preferred : others.find((slot) => !this.paneViewport(slot)!.followsContent())!;
    this.syncCoupled(source);
  }

  private heightOf(slot: number): number {
    return Math.max(1, this.instances.get(this.ids[slot]!)?.host?.clientHeight ?? 1);
  }

  private widthOf(slot: number): number {
    return Math.max(1, this.instances.get(this.ids[slot]!)?.host?.clientWidth ?? 1);
  }

  /** A pane changed its size: the coupled panes take the scale again from one of them (the active one if it is coupled). */
  private scheduleResync(): void {
    if (this.resyncRaf !== 0 || this.disposed) return;
    this.resyncRaf = requestAnimationFrame(() => {
      this.resyncRaf = 0;
      this.settleCoupling(this.activeLocked() ? this.activeSlot : -1);
      // The camera is the same, its picture on the page is not: whoever places something over the view follows.
      this.emitActiveView();
    });
  }

  /** normal: of the sketch frame (an origin plane or a body face); a sloped face opens in a view that is free to turn. */
  private openSketch(normal: Vec3): void {
    let { slot, unlock } = sketchSlotFor(this.layout, this.activeSlot, normal);
    if (!this.paneViewport(slot)) {
      // The chosen pane is still starting: the sketch opens in the first view, free to turn for the time of the sketch.
      slot = Math.max(0, this.ids.indexOf(0));
      unlock = this.lockedAt(slot);
    }
    this.activeSlot = slot;
    this.sketchSlotIndex = slot;
    this.sketchUnlocked = unlock;
    this.applyLocks();
    this.retargetSketch();
    this.notify();
    this.emitActiveView();
  }

  private closeSketch(): void {
    const slot = this.sketchSlotIndex;
    this.sketchSlotIndex = null;
    const relock = this.sketchUnlocked;
    this.sketchUnlocked = false;
    if (relock) {
      this.applyLocks();
      this.settleCoupling(-1, slot ?? -1);
    }
    this.retargetSketch();
    this.notify();
  }

  /** The sketch listeners follow the pane the sketch layer stands for. */
  private retargetSketch(tell = true): void {
    const target = this.sketchPane();
    if (target === this.sketchTarget && this.sketchOff) return;
    this.sketchOff?.();
    this.sketchTarget = target;
    this.sketchOff = target.sketchLayer().subscribe(() => {
      for (const l of this.sketchListeners) l();
    });
    if (tell) for (const l of this.sketchListeners) l();
  }

  private emitActiveView(): void {
    const view = this.active().getView();
    for (const l of this.listeners.view) l(view);
  }

  private buildSnapshot(): GroupSnapshot {
    const grid = layoutGrid(this.layout.kind);
    return {
      layout: this.layout,
      solo: this.getSolo(),
      active: this.activeSlot,
      sketchSlot: this.sketchSlotIndex,
      columns: grid.columns,
      rows: grid.rows,
      panes: this.ids.map((id, slot) => {
        const instance = this.instances.get(id);
        return {
          slot,
          instance: id,
          content: this.layout.contents[slot]!,
          locked: this.lockedAt(slot),
          title: instance?.title ?? "perspective",
          area: grid.areas[slot] ?? "auto",
          viewport: instance?.viewport ?? null,
          failed: instance?.failed ?? false,
          section: this.sectionKey === null ? null : !(instance?.sectionOff ?? false),
        };
      }),
    };
  }

  private notify(): void {
    this.snapshot = this.buildSnapshot();
    for (const l of this.storeListeners) l();
  }
}
