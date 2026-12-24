// The picture of a moment: where every body lies and how much of it is there. In this order: the parts that are moved freely, then the joints (a part can hang on
// one that was moved), then the exploded view on top of where the parts are, then what is faded. Pure, and nothing of it goes into the document.
import { valuesForSolving } from "../assembly/apply-joints.ts";
import { explodedPlacements, turnedDisplacements } from "../assembly/explode-scene.ts";
import { composePlacements, conjugate, invertPlacement, placementsClose, SNAP_TOLERANCE, type Placement, type Quat } from "../assembly/placement.ts";
import { solveTree } from "../assembly/tree.ts";
import type { SceneId } from "../viewport/scene-id.ts";
import { quatMultiply } from "../viewport/rotation.ts";
import type { LoopCourse, LoopState } from "./loops.ts";
import { putLead, shifted, type Frame, type Motion } from "./motion.ts";
import type { Stage, StageAssembly } from "./stage.ts";

export interface Picture {
  readonly time: number;
  /** The bodies that are not where the model has them, in the coordinates of the document. */
  readonly places: ReadonlyMap<SceneId, Placement>;
  /** How much of a body is there (0 gone, 1 all of it), for those that are not all there. Its own opacity is not in it. */
  readonly fades: ReadonlyMap<SceneId, number>;
  /** The places of parts that are not where the model has them (by path, in the coordinates of the document), without the exploded view. */
  readonly partPlaces: ReadonlyMap<string, Placement>;
  /** Where the joints the animation moves really stand, as the document stores the values. */
  readonly joints: ReadonlyMap<string, readonly number[]>;
  readonly camera: Frame["camera"];
  readonly text: Frame["text"];
}

const NO_LOOPS: ReadonlyMap<string, LoopCourse> = new Map();

/** `loops`: what was computed for the loops, by space (loops.ts). A loop that is not in it stays as the model has it. */
export function pictureOf(motion: Motion, frame: Frame, loops: ReadonlyMap<string, LoopCourse> = NO_LOOPS): Picture {
  const { stage } = motion;
  const joints = new Map(frame.joints);
  const states = new Map<string, LoopState>();
  for (const [space, course] of loops) {
    const state = course.at(frame.time);
    if (state) states.set(space, state);
  }
  // The loop says where its joints are; joints outside it that are linked to them go by that.
  for (const drive of motion.drives) {
    for (const { joint, ratio } of drive.group.members) {
      const values = [...states.values()].find((s) => s.joints.has(joint.id))?.joints.get(joint.id);
      if (!values) continue;
      putLead(joints, drive, values[drive.index]! / ratio);
      break;
    }
  }
  for (const state of states.values()) for (const [id, values] of state.joints) joints.set(id, values);

  const locals = new Map<string, Placement>();
  for (const place of stage.places) {
    const own = place.occurrences.at(-1);
    const by = own !== undefined && frame.places.get(own);
    if (by) locals.set(own, shifted(place.local, by));
  }
  for (const assembly of stage.assemblies) placeByJoints(assembly, joints, states.get(assembly.space) ?? null, locals);

  // The places, the outer ones first. One that nothing moves keeps the numbers of the model.
  const now: (Placement | null)[] = [];
  for (const place of stage.places) {
    const outer = stage.places[place.around];
    const local = locals.get(place.occurrences.at(-1) ?? "");
    const around = now[place.around] ?? null;
    now.push(outer && (local || around) ? composePlacements(around ?? outer.at, local ?? place.local) : null);
  }

  const partPlaces = new Map<string, Placement>();
  stage.places.forEach((place, i) => {
    const at = now[i];
    if (at) partPlaces.set(place.path, at);
  });

  const moved = new Map<SceneId, Placement>();
  for (const b of stage.bodies) {
    const by = frame.places.get(b.body);
    const at = now[b.place];
    if (by) moved.set(b.id, composePlacements(at ?? stage.places[b.place]!.at, by));
    else if (at) moved.set(b.id, at);
  }
  if (frame.explode > 0) {
    const scene = stage.explosion();
    for (const [id, at] of explodedPlacements(scene, turnedDisplacements(scene, frame.explode, turnsOf(stage, now)), moved)) moved.set(id, at);
  }

  const places = new Map<SceneId, Placement>();
  const fades = new Map<SceneId, number>();
  for (const b of stage.bodies) {
    const at = moved.get(b.id);
    if (at && !placementsClose(at, stage.places[b.place]!.at, SNAP_TOLERANCE)) places.set(b.id, at);
    if (frame.fades.size === 0) continue;
    const there = stage.places[b.place]!.occurrences.reduce((n, o) => n * (frame.fades.get(o) ?? 1), frame.fades.get(b.body) ?? 1);
    if (there < 1) fades.set(b.id, there);
  }
  return { time: frame.time, places, fades, partPlaces, joints, camera: frame.camera, text: frame.text };
}

/** How each place is turned from where the model has it, asked by its path. */
function turnsOf(stage: Stage, now: readonly (Placement | null)[]): (path: string) => Quat | null {
  const turns = new Map<string, Quat>();
  stage.places.forEach((place, i) => {
    const at = now[i];
    if (at) turns.set(place.path, quatMultiply(at.turn, conjugate(place.at.turn)));
  });
  return (path) => turns.get(path) ?? null;
}

/** Puts the parts of a space where its joints have them. A space where nothing moves is not computed: it is as the model has it. */
function placeByJoints(assembly: StageAssembly, joints: ReadonlyMap<string, readonly number[]>, state: LoopState | null, locals: Map<string, Placement>): void {
  const { loop } = assembly;
  if (assembly.joints.some((j) => joints.has(j.id) || locals.has(j.a) || locals.has(j.b))) {
    const parts = assembly.parts.map((p) => {
      const placement = locals.get(p.id);
      return placement ? { ...p, placement } : p;
    });
    const tree = solveTree(parts, assembly.joints.map((j) => {
      const values = joints.get(j.id);
      return values ? { ...j, values: valuesForSolving(j.spec.type, values) } : j;
    }));
    for (const used of tree.used) locals.set(used.to, tree.placements.get(used.to)!);
  }
  if (!loop) return;
  for (const p of loop.parts) {
    if (p.fixed) continue;
    const at = state?.parts.get(p.id);
    const anchor = loop.anchorOf.get(p.id);
    const to = anchor === undefined ? undefined : locals.get(anchor);
    if (!to) {
      if (at) locals.set(p.id, at);
      continue;
    }
    const from = loop.parts.find((x) => x.id === anchor)!.placement;
    locals.set(p.id, composePlacements(to, composePlacements(invertPlacement(from), at ?? p.placement)));
  }
}
