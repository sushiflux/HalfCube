// Lights the 3D view with the lamps of the document while a workspace wants it: at the places the bodies are drawn at in every moment, so a lamp goes along in the
// exploded view, on the turntable and in an animation without anybody telling it.
import type { PlacedBody } from "../assembly/placed-bodies.ts";
import type { Placement } from "../assembly/placement.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { BodyView } from "../model/editors.ts";
import { BoundsOf } from "../render/scene.ts";
import type { SceneId } from "../viewport/scene-id.ts";
import type { Vec3 } from "../viewport/math.ts";
import { documentIdOf, sceneIdOf } from "../viewport/scene-id.ts";
import { litView } from "../viewport/view-lights.ts";
import type { ViewGroup } from "../viewport/view-group.ts";
import { lampsOf } from "../document/lights.ts";
import { worldLights } from "./world-lights.ts";

export interface LampsShown {
  /** The document with the changes that are being dragged (LightEditor.shown). */
  readonly doc: HalfCubeDocument;
  readonly bodies: ReadonlyMap<string, BodyView>;
}

export interface LampsInViewState {
  /** The ids of the lamps that shine and that the view leaves out, somewhere or on a copy of their body, because it draws only the MAX_VIEW_LIGHTS strongest lights; a picture has them all. */
  readonly left: readonly string[];
}

type Scene = Pick<ViewGroup, "setLights" | "onMoved" | "bodiesGiven">;
const ALL: LampsInViewState = { left: [] };

export class LampsInView {
  private scene: Scene | null = null;
  private shown: LampsShown | null = null;
  /** The bodies of the view with what they reach, for as long as they are the same. */
  private given: { from: ReturnType<Scene["bodiesGiven"]>; shown: LampsShown; places: PlacedBody[]; center: Vec3; radius: number } | null = null;
  private moved: ReadonlyMap<SceneId, Placement> | null = null;
  private whole: Placement | undefined;
  private lit = false;
  private state = ALL;
  private readonly listeners = new Set<() => void>();

  /** Lights this view until the answer is called, which leaves it without lamps. */
  attach(scene: Scene): () => void {
    this.scene = scene;
    const off = scene.onMoved((placements, whole) => {
      this.moved = placements;
      this.whole = whole;
      this.light();
    });
    this.light();
    return () => {
      off();
      if (this.lit) scene.setLights([]);
      this.scene = null;
      this.moved = null;
      this.whole = undefined;
      this.lit = false;
      this.light();
    };
  }

  /** The same object until it changes. */
  getState = (): LampsInViewState => this.state;
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  /** What the lamps stand on from now on; null: no lamp lights the view. */
  show(shown: LampsShown | null): void {
    this.shown = shown === null || lampsOf(shown.doc).length === 0 ? null : shown;
    this.light();
  }

  /** What is drawn of the bodies and what it reaches where it belongs; null without any. */
  private bodiesOf(scene: Scene, shown: LampsShown): NonNullable<LampsInView["given"]> | null {
    const from = scene.bodiesGiven();
    if (this.given?.from !== from || this.given.shown.bodies !== shown.bodies) {
      const bounds = new BoundsOf(), places: PlacedBody[] = [];
      for (const { id, at } of from) {
        const { id: body, path } = documentIdOf(id), view = shown.bodies.get(body);
        if (!view) continue;
        places.push({ body, path, at });
        bounds.add(view.bbox, at);
      }
      this.given = places.length === 0 ? null : { from, shown, places, ...bounds.get() };
    } else if (this.given.shown !== shown) this.given = { ...this.given, shown };
    return this.given;
  }

  private light(): void {
    const { scene, moved, whole } = this, shown = scene && this.shown && this.bodiesOf(scene, this.shown);
    if (!shown && !this.lit && this.state === ALL) return;
    const places = shown && moved ? shown.places.map((p) => ({ ...p, at: moved.get(sceneIdOf(p.body, p.path)) ?? p.at })) : (shown?.places ?? []);
    const { lights, left } = litView(shown ? worldLights({ ...shown.shown, radius: shown.radius, places, whole }) : [], shown?.center ?? [0, 0, 0]);
    if (this.lit || lights.length > 0) scene?.setLights(lights);
    this.lit = lights.length > 0;
    if (left.length === this.state.left.length && left.every((id, i) => id === this.state.left[i])) return;
    this.state = left.length === 0 ? ALL : { left };
    for (const listener of [...this.listeners]) listener();
  }
}
