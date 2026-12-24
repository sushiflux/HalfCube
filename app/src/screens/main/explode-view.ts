// The exploded view of the window: whether it is on, how far the parts stand apart, the guide lines and the depth, and what the 3D view is given for it. The plan
// is worked out once for a document (assembly/explode-scene.ts); the slider only moves the bodies the view has, by their matrices. All of this is the state of the
// window: nothing here writes to the document, and the places of the parts stay what they are. What is dragged by hand is shown here as a document that is not saved
// yet (`drag`); the command explode.setOffsets saves it.
//
// Kept outside React, so a moving slider draws the view and its own panel and not the whole window.
import { bodyNodeId, explodedPlacements, explodeSceneOf, partNodeId, sceneDisplacements, type ExplodeDepth, type ExplodeNode, type ExplodeScene, type ExplodeSceneInput } from "../../assembly/explode-scene.ts";
import { guideLinesOf } from "../../assembly/explode.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Vec3 } from "../../viewport/math.ts";
import type { Placement } from "../../assembly/placement.ts";
import type { SceneId, SceneRef } from "../../viewport/scene-id.ts";
import type { ViewGroup } from "../../viewport/view-group.ts";
import type { PartPlaceRef } from "./part-pick.ts";

export interface ExplodeState {
  /** The view is open; also while it opens and while it goes together again. */
  readonly on: boolean;
  /** It is going together and will be off then. */
  readonly closing: boolean;
  /** How far apart, 0 to 1, as it is drawn now. */
  readonly t: number;
  /** Where the slider stands or is going to. */
  readonly goal: number;
  readonly lines: boolean;
  readonly depth: ExplodeDepth;
  /** There are several levels, so the depth is a choice. */
  readonly levels: boolean;
  /** Counts up when the parts are somewhere else than before with the same t (another document, a drag). */
  readonly revision: number;
}

/** What it needs of the 3D view. */
export type ExplodeTarget = Pick<ViewGroup, "setLivePlacements" | "setGuideLines" | "bodyIds">;

/** What the view works from, given by the window whenever something of it changes. */
export type ExplodeInput = Omit<ExplodeSceneInput, "depth"> & { readonly viewport: ExplodeTarget | null };

/** Time and frames, so a test needs no window. */
export interface ExplodeClock {
  now: () => number;
  frame: (run: () => void) => number;
  cancel: (id: number) => void;
  /** The user asked the system for less motion: nothing glides. */
  still: () => boolean;
}

const windowClock: ExplodeClock = {
  now: () => performance.now(),
  frame: (run) => requestAnimationFrame(run),
  cancel: (id) => cancelAnimationFrame(id),
  still: () => matchMedia("(prefers-reduced-motion: reduce)").matches,
};

/** A glide takes this long, and longer the further it goes (ms). */
const GLIDE_MS = 220;
const GLIDE_WAY_MS = 340;

export class ExplodeView {
  private state: ExplodeState = { on: false, closing: false, t: 0, goal: 1, lines: true, depth: "all", levels: false, revision: 0 };
  /** Where the slider stood last with something apart: the view opens there again. */
  private last = 1;
  private readonly listeners = new Set<() => void>();
  private input: ExplodeInput | null = null;
  private drag: HalfCubeDocument | null = null;
  private quiet = false;
  private made: { input: ExplodeInput; doc: HalfCubeDocument; depth: ExplodeDepth; scene: ExplodeScene } | null = null;
  private moving: number | null = null;
  /** What the view was given last, so it is only told to put everything back when something is out of its place. */
  private shown: ExplodeTarget | null = null;

  private readonly clock: ExplodeClock;

  constructor(clock: ExplodeClock = windowClock) {
    this.clock = clock;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  readonly get = (): ExplodeState => this.state;
  readonly isOn = (): boolean => this.state.on;
  /** Something is out of its place: the view is open and the slider is above 0. */
  readonly isApart = (): boolean => this.state.on && this.state.t > 0;

  /** The plan and the things in it for the document as it is shown now; null before the window gave one. */
  scene(): ExplodeScene | null {
    const { input } = this;
    if (!input) return null;
    const doc = this.drag ?? input.doc;
    const { depth } = this.state;
    const { made } = this;
    if (made && made.input === input && made.doc === doc && made.depth === depth) return made.scene;
    const scene = explodeSceneOf({ ...input, doc, depth });
    this.made = { input, doc, depth, scene };
    return scene;
  }

  /** Where the thing stands from its place now. */
  displacementOf(id: string): Vec3 {
    const scene = this.scene();
    return (scene && sceneDisplacements(scene, this.state.t).get(id)) ?? [0, 0, 0];
  }

  /** Where the bodies stand now that are not at their places; null: the view is closed. */
  placements(): Map<SceneId, Placement> | null {
    const scene = this.state.on ? this.scene() : null;
    return scene && explodedPlacements(scene, sceneDisplacements(scene, this.state.t));
  }

  /** What the window shows; the bodies are put where they belong in the exploded view again, because new bodies come at their places. */
  update(input: ExplodeInput): void {
    const { input: old } = this;
    const same = old !== null && (Object.keys(input) as (keyof ExplodeInput)[]).every((k) => k === "active" || old[k] === input[k]) && old.active.component === input.active.component && old.active.path === input.active.path;
    if (!same) {
      if (old && old.viewport !== input.viewport) this.putBack();
      this.input = input;
    }
    if (!this.state.on) return;
    if (same) this.draw();
    else this.set({ revision: this.state.revision + 1 });
  }

  /** Opens the view and lets it glide to where it stood last. False: there is nothing to take apart. */
  open(): boolean {
    const scene = this.scene();
    if (!scene || scene.bodies.length < 2) return false;
    this.set({ on: true, closing: false, ...(this.state.on ? {} : { t: 0 }) });
    this.glide(this.last);
    return true;
  }

  /** Lets everything glide together and closes; the slider keeps its value for the next time. */
  close(): void {
    if (!this.state.on) return;
    this.drag = null;
    this.set({ closing: true });
    this.glide(0, () => this.collapse());
  }

  /** Closes at once: something is about to work with the real places. */
  collapse(): void {
    this.stop();
    this.drag = null;
    if (!this.state.on) return;
    this.set({ on: false, closing: false, t: 0, goal: this.last });
  }

  /** The slider: at once, or gliding there (a typed value). */
  slideTo(t: number, glide = false): void {
    if (!this.state.on) return;
    const to = Math.min(1, Math.max(0, t));
    if (to > 0) this.last = to;
    if (glide) return this.glide(to);
    this.stop();
    this.set({ t: to, goal: to, closing: false });
  }

  setLines(lines: boolean): void {
    this.set({ lines });
  }

  /** Leaves the guide lines out whatever the panel says: a picture shows the bodies only. */
  setQuiet(quiet: boolean): void {
    if (quiet === this.quiet) return;
    this.quiet = quiet;
    this.draw();
  }

  setDepth(depth: ExplodeDepth): void {
    this.set({ depth, revision: this.state.revision + 1 });
  }

  /** Shows the document with offsets that are not saved yet; null: the drag is over. `now`: the document of this moment, when it was saved. */
  setDrag(doc: HalfCubeDocument | null, now?: HalfCubeDocument): void {
    this.drag = doc;
    if (now && this.input) this.input = { ...this.input, doc: now };
    this.set({ revision: this.state.revision + 1 });
  }

  /** The window goes away. */
  dispose(): void {
    this.stop();
    this.putBack();
    this.listeners.clear();
  }

  private set(change: Partial<ExplodeState>): void {
    this.state = { ...this.state, ...change };
    const levels = this.state.on ? (this.scene()?.levels ?? false) : this.state.levels;
    if (levels !== this.state.levels) this.state = { ...this.state, levels };
    this.draw();
    for (const listener of [...this.listeners]) listener();
  }

  private stop(): void {
    if (this.moving !== null) this.clock.cancel(this.moving);
    this.moving = null;
  }

  private glide(to: number, then?: () => void): void {
    this.stop();
    const from = this.state.t;
    const end = (): void => {
      this.set({ t: to, ...(this.state.closing ? {} : { goal: to }) });
      then?.();
    };
    if (from === to || this.clock.still()) return end();
    if (!this.state.closing) this.set({ goal: to });
    const start = this.clock.now();
    const time = GLIDE_MS + Math.abs(to - from) * GLIDE_WAY_MS;
    const step = (): void => {
      const u = Math.min(1, (this.clock.now() - start) / time);
      if (u >= 1) {
        this.moving = null;
        return end();
      }
      this.moving = this.clock.frame(step);
      this.set({ t: from + (to - from) * (1 - (1 - u) ** 3) });
    };
    this.moving = this.clock.frame(step);
  }

  private putBack(): void {
    this.shown?.setLivePlacements(null);
    this.shown?.setGuideLines(null);
    this.shown = null;
  }

  /** Gives the 3D view the places of this moment. */
  private draw(): void {
    const viewport = this.input?.viewport ?? null;
    const { on, t, lines } = this.state;
    if (!on || !viewport) return this.putBack();
    const scene = this.scene()!;
    const displacements = sceneDisplacements(scene, t);
    this.shown = viewport;
    viewport.setLivePlacements(explodedPlacements(scene, displacements));
    viewport.setGuideLines(lines && !this.quiet && t > 0 ? guideSegments(scene, displacements, new Set(viewport.bodyIds())) : null);
  }
}

/** The guide lines as pairs of points, only of what the view shows: a hidden part leaves no line behind. */
export function guideSegments(scene: ExplodeScene, displacements: ReadonlyMap<string, Vec3>, shown: ReadonlySet<SceneId>): Float64Array {
  const parentOf = new Map(scene.plan.entries.map((e) => [e.id, e.parent]));
  const seen = new Set<string>();
  for (const b of scene.bodies) {
    if (!shown.has(b.id)) continue;
    for (let id: string | null = b.node; id !== null && !seen.has(id); id = parentOf.get(id) ?? null) seen.add(id);
  }
  return Float64Array.from(guideLinesOf(scene.plan, displacements).filter((l) => seen.has(l.id)).flatMap((l) => [...l.from, ...l.to]));
}

/** The one part or body the arrows are for: the body whose face, edge or row is selected (a second click goes on to it), otherwise the chosen part. Null: nothing, or several things. */
export function chosenNode(scene: ExplodeScene, doc: HalfCubeDocument, parts: readonly PartPlaceRef[], selection: readonly SceneRef[]): ExplodeNode | null {
  const inBodies = selection.length > 0 && selection.every((ref) => "bodyId" in ref);
  if (!inBodies && parts.length !== 1) return null;
  if (!inBodies) return scene.nodes.get(partNodeId(doc, parts[0]!.component, parts[0]!.path)) ?? null;
  const bodies = new Set(selection.map((ref) => ("bodyId" in ref ? bodyNodeId(ref.bodyId) : null)));
  if (bodies.size !== 1) return null;
  const [id] = bodies;
  const at = id === null ? undefined : scene.bodies.find((b) => bodyNodeId(b.id) === id)?.node;
  return at === undefined ? null : (scene.nodes.get(at) ?? null);
}

/**
 * Changes when something of the document changes that the exploded view is not for: a step, a value, a place, a connection, what lies in which component. Offsets
 * set by hand, names, colours and eyes are not in it, so the view stays open over them.
 */
export function buildKeyOf(doc: HalfCubeDocument): readonly unknown[] {
  const places = (doc.occurrences ?? []).map(({ id, component, in: inside, place }) => [id, component, inside, place]);
  return [doc.documentId, doc.timeline, doc.parameters, doc.joints, JSON.stringify([places, doc.components.map((c) => [c.id, c.parent, c.bodies.map((b) => b.id)])])];
}

/** The steps a drag snaps to: 1, 2 or 5 times a power of ten, about a hundredth of what is shown, so furniture moves by 5 mm and a small part by less. */
export function dragStep(size: number): number {
  if (!(size > 0) || !Number.isFinite(size)) return 1;
  const raw = size / 100;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [5, 2, 1].find((n) => n * power <= raw * (1 + 1e-9))! * power;
}

