// What an animation plays with and does not change: the parts and bodies of a document where the model has them, the joints with their frames, and the plan of the
// exploded view. Made once for a state of the document; every picture of every animation is worked out from it (picture.ts).
//
// Everything is in the coordinates of the document, whatever part is worked on in the window.
import { spaceAssemblies } from "../assembly/apply-joints.ts";
import { explodeSceneOf, type ExplodeScene, type ExplodeSceneInput } from "../assembly/explode-scene.ts";
import type { JointFrames } from "../assembly/joint-frames.ts";
import { partBox } from "../assembly/part-box.ts";
import { applyDirection, IDENTITY_PLACEMENT, type Placement, type Vec3 } from "../assembly/placement.ts";
import { planAssembly } from "../assembly/solve.ts";
import type { TreeJoint, TreePart } from "../assembly/tree.ts";
import { ROOT_COMPONENT } from "../document/components.ts";
import { expandPlaces, occurrencesOf, placementOf } from "../document/occurrences.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { scenePlaces } from "../screens/main/scene-places.ts";
import { TOP_PATH, sceneIdOf, type SceneId } from "../viewport/scene-id.ts";

/** A place of the document, after the one it lies in. */
export interface StagePlace {
  readonly path: string;
  /** The place it lies in, by its position in the list; -1 for the space of the document. */
  readonly around: number;
  /** The occurrences on the way, the last one is the part itself. */
  readonly occurrences: readonly string[];
  /** Where the model has it, in the document and in the space around it. */
  readonly at: Placement;
  readonly local: Placement;
}

export interface StageBody {
  readonly id: SceneId;
  readonly body: string;
  /** Its place, by the position in the list of places. */
  readonly place: number;
}

/** The parts of a space whose joints form loops: only the engine can say where they are (loops.ts). */
export interface StageLoop {
  readonly space: string;
  readonly parts: readonly TreePart[];
  readonly joints: readonly TreeJoint[];
  /** For a part that hangs on one that nothing holds: that one. When it is moved, the whole loop goes along as it is. */
  readonly anchorOf: ReadonlyMap<string, string>;
}

/** The joints and parts of one space. A part that stands still for its joints is fixed here, also one that nothing holds and that is only taken as still. */
export interface StageAssembly {
  readonly space: string;
  readonly parts: readonly TreePart[];
  /** The joints outside loops: the tree walk places their parts at once. */
  readonly joints: readonly TreeJoint[];
  readonly loop: StageLoop | null;
}

/** Why a part cannot be moved by itself: it is held in its place, or a joint says where it is. */
export type PartHold = "fixed" | "joint";

export interface Stage {
  readonly doc: HalfCubeDocument;
  readonly frames: ReadonlyMap<string, JointFrames>;
  readonly places: readonly StagePlace[];
  readonly bodies: readonly StageBody[];
  readonly assemblies: readonly StageAssembly[];
  /** Why a part (an occurrence or a body) cannot be moved by itself; null: it can. */
  readonly holdOf: (part: string) => PartHold | null;
  /** From the origin of a part to the middle of the box around it, in the axes of the space it lies in. */
  readonly middleOf: (part: string) => Vec3;
  /** The plan of the exploded view of everything, made when it is first asked for. */
  readonly explosion: () => ExplodeScene;
}

export interface StageInput {
  readonly doc: HalfCubeDocument;
  readonly frames: ReadonlyMap<string, JointFrames>;
  /** The box of a body in its own coordinates; undefined for one that is not built. */
  readonly boxOf: ExplodeSceneInput["boxOf"];
}

const NO_WAY: Vec3 = [0, 0, 0];

/** Which of the parts taken as still each part of the loops hangs on. A part that hangs on really fixed ones is not in it. */
function anchorsIn(joints: readonly TreeJoint[], still: ReadonlySet<string>, assumed: ReadonlySet<string>): Map<string, string> {
  const next = new Map<string, string[]>();
  for (const { a, b } of joints) {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const out = new Map<string, string>();
  for (const anchor of assumed) {
    const open = [...(next.get(anchor) ?? [])];
    for (let part = open.pop(); part !== undefined; part = open.pop()) {
      if (still.has(part) || out.has(part)) continue;
      out.set(part, anchor);
      open.push(...next.get(part)!);
    }
  }
  return out;
}

export function stageOf({ doc, frames, boxOf }: StageInput): Stage {
  const occurrences = new Map(occurrencesOf(doc).map((o) => [o.id, o]));
  const position = new Map<string, number>();
  const places = expandPlaces(doc).map((p, i): StagePlace => {
    position.set(p.path, i);
    const own = p.occurrences.at(-1);
    const around = own === undefined ? -1 : position.get(p.path.includes("/") ? p.path.slice(0, p.path.lastIndexOf("/")) : TOP_PATH)!;
    return { path: p.path, around, occurrences: p.occurrences, at: p.at, local: own === undefined ? IDENTITY_PLACEMENT : placementOf(occurrences.get(own)!) };
  });
  const scene = scenePlaces(doc);
  const bodies = doc.components.flatMap((c) => c.bodies.flatMap((b) => scene.placesOf("body", b.id).map((p): StageBody => ({ id: sceneIdOf(b.id, p.path), body: b.id, place: position.get(p.path)! }))));

  const led = new Set<string>();
  const assemblies = spaceAssemblies(doc, frames).map(({ space, parts, joints }): StageAssembly => {
    const { tree, ask } = planAssembly({ parts, joints });
    for (const used of tree.used) led.add(used.to);
    for (const part of ask?.parts ?? []) if (!part.fixed) led.add(part.id);
    const still = new Set([...tree.anchors.fixed, ...tree.anchors.assumed]);
    const looped = new Set(ask?.joints.map((j) => j.id));
    return {
      space,
      parts: parts.map((p) => (still.has(p.id) ? { ...p, fixed: true } : p)),
      joints: joints.filter((j) => !looped.has(j.id)),
      loop: ask && { space, parts: ask.parts, joints: ask.joints, anchorOf: anchorsIn(ask.joints, still, new Set(tree.anchors.assumed)) },
    };
  });

  const middles = new Map<string, Vec3>();
  const middleOf = (part: string): Vec3 => {
    const known = middles.get(part);
    if (known) return known;
    const occurrence = occurrences.get(part);
    const box = occurrence ? partBox(doc, occurrence.component, boxOf) : boxOf(part);
    const middle: Vec3 = box ? [(box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2] : NO_WAY;
    const out = occurrence ? applyDirection(placementOf(occurrence), middle) : middle;
    middles.set(part, out);
    return out;
  };

  let explosion: ExplodeScene | null = null;
  return {
    doc,
    frames,
    places,
    bodies,
    assemblies,
    holdOf: (part) => (occurrences.get(part)?.fixed ? "fixed" : led.has(part) ? "joint" : null),
    middleOf,
    explosion: () => (explosion ??= explodeSceneOf({ doc, places: scene, active: { component: ROOT_COMPONENT, path: TOP_PATH }, boxOf, frames, depth: "all" })),
  };
}
