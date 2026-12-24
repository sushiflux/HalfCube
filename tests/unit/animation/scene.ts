// Documents for the tests of the animations: parts at places, joined by frames given directly (no reference has to be found), and moves in a short form.
import { IDENTITY_PLACEMENT, type Placement } from "../../../app/src/assembly/placement.ts";
import { valuesForDocument } from "../../../app/src/assembly/apply-joints.ts";
import type { JointFrames } from "../../../app/src/assembly/joint-frames.ts";
import { storedPlace } from "../../../app/src/document/occurrences.ts";
import type { Animation, AnimationMove, HalfCubeDocument, Joint, JointSide, NamedView } from "../../../app/src/document/types.ts";
import { frameAt, motionOf, pictureOf, stageOf, type Motion, type Picture } from "../../../app/src/animation/index.ts";
import type { AnimationClock, AnimationTarget } from "../../../app/src/animation/index.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import type { LinkedParts } from "../assembly/linkage.ts";
import { animationBase } from "../../fixtures/engine/animation-cases.ts";

export interface Scene {
  doc: HalfCubeDocument;
  frames: Map<string, JointFrames>;
  boxOf: (id: string) => { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } } | undefined;
}

const box = { min: { x: 0, y: -5, z: 0 }, max: { x: 40, y: 5, z: 10 } };

/** Part `p` is the occurrence "p" of a component of its own with the body "b-p", a box from 0 to 40 along X. */
export function sceneOf({ parts, joints }: LinkedParts, change: (joint: Joint) => Partial<Joint> = () => ({})): Scene {
  const { animations: _animations, views: _views, joints: _joints, ...base } = animationBase();
  const side = (part: string): JointSide => ({ path: [part], ref: { kind: "bodyEdge", edge: { body: `b-${part}`, edge: "f1:e" } } });
  const doc: HalfCubeDocument = {
    ...base,
    timeline: [],
    components: [{ ...base.components[0]!, bodies: [] }, ...parts.map((p) => ({ id: `h-${p.id}`, name: p.id, color: 0, bodies: [{ id: `b-${p.id}`, name: p.id, visible: true, createdBy: `f-${p.id}` }] }))],
    occurrences: parts.map((p) => ({ id: p.id, component: `h-${p.id}`, in: "root", ...(storedPlace(p.placement) ? { place: storedPlace(p.placement)! } : {}), ...(p.fixed ? { fixed: true as const } : {}) })),
    joints: joints.map((j) => {
      const joint: Joint = { id: j.id, name: j.id, in: "root", kind: j.spec.type, a: side(j.a), b: side(j.b), moves: "b", values: valuesForDocument(j.spec.type, j.values) };
      return { ...joint, ...change(joint) };
    }),
  };
  const ok = (frame: LinkedParts["joints"][number]["frameA"]): JointFrames["a"] => (frame ? { state: "ok", frame, local: frame, xDerived: false } : { state: "lost", reason: "missing" });
  return { doc, frames: new Map(joints.map((j) => [j.id, { a: ok(j.frameA), b: ok(j.frameB) }])), boxOf: () => box };
}

type Loose<T> = T extends unknown ? Omit<T, "id" | "start" | "duration"> & { id?: string; start?: number; duration?: number } : never;

/** An animation of these moves: from 0, one second, evenly, unless they say something else; the ids are z1, z2 ... in their order. */
export const animationOf = (moves: readonly Loose<AnimationMove>[], more: Partial<Animation> = {}): Animation => ({
  id: "z100",
  name: "Test",
  ...more,
  moves: moves.map((m, i) => ({ id: `z${i + 1}`, start: 0, duration: 1000, even: true, ...m })),
});

export const motionIn = (scene: Scene, moves: readonly Loose<AnimationMove>[], more: Partial<Animation> = {}): Motion => motionOf(stageOf(scene), animationOf(moves, more));
export const pictureAt = (motion: Motion, time: number): Picture => pictureOf(motion, frameAt(motion, time));
/** Where the body of a part is; undefined: where the model has it. */
export const placeIn = (picture: Picture, part: string): Placement | undefined => picture.places.get(sceneIdOf(`b-${part}`, part));

export const degreesAboutZ = (p: Placement | undefined): number => {
  const [, , z, w] = (p ?? IDENTITY_PLACEMENT).turn;
  return (2 * Math.atan2(z, w) * 180) / Math.PI;
};

export const xyz = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const aboutZ = (degrees: number) => ({ x: 0, y: 0, z: Math.sin((degrees * Math.PI) / 360), w: Math.cos((degrees * Math.PI) / 360) });

export const viewFrom = (id: string, eye: ReturnType<typeof xyz>, target = xyz()): NamedView =>
  ({ id, name: id, key: null, pose: { target, eye, up: xyz(0, 0, 1), projection: "perspective", orthoHeight: 100 } });

export class TestClock implements AnimationClock {
  time = 0;
  frames = 0;
  private run: (() => void) | null = null;
  now = () => this.time;
  frame = (run: () => void) => {
    this.run = run;
    return 1;
  };
  cancel = () => {
    this.run = null;
  };
  /** Lets one frame pass, `ms` after the last one; false when none was waited for. */
  tick(ms = 16): boolean {
    const { run } = this;
    this.run = null;
    this.time += ms;
    if (run) this.frames++;
    run?.();
    return run !== null;
  }
}

export class TestTarget implements AnimationTarget {
  shown: Parameters<AnimationTarget["show"]>[0] = null;
  shows = 0;
  looks: Parameters<AnimationTarget["look"]>[0][] = [];
  turned = new Set<() => void>();
  show: AnimationTarget["show"] = (picture) => {
    this.shown = picture;
    this.shows++;
  };
  look: AnimationTarget["look"] = (pose) => void this.looks.push(pose);
  onTurned: AnimationTarget["onTurned"] = (listener) => {
    this.turned.add(listener);
    return () => this.turned.delete(listener);
  };
  /** The user turns the view. */
  turn(): void {
    for (const listener of this.turned) listener();
  }
}
