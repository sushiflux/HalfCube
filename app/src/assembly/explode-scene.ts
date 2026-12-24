// The exploded view of a document: which parts and bodies there are below the active component, how big they are and what joins them, read from the document as
// it is shown (its places and the boxes of its bodies), and the plan made of it (explode.ts). A part is a component at a place, a component without a place of
// its own counts as one too, and so does every body. What lies outside the active component is not in it and stays where it is.
//
// Nothing here changes a place: the answer is where each body is drawn for a slider position. Pure, tested in Node.
import { componentOf, parentOf } from "../document/components.ts";
import type { ExplodeChange } from "../document/explode-offsets.ts";
import { jointsOf, sidePart, spaceLookup } from "../document/joints.ts";
import { hasOwnSpace, occurrencesOf } from "../document/occurrences.ts";
import type { Component, HalfCubeDocument, Occurrence } from "../document/types.ts";
import type { BoundingBox } from "../engine/generated/protocol.ts";
import type { Bounds } from "../viewport/math.ts";
import { add } from "../viewport/math.ts";
import type { ScenePlaces } from "../viewport/placed-content.ts";
import { sceneIdOf, type SceneId } from "../viewport/scene-id.ts";
import { jointSpecOf } from "./apply-joints.ts";
import { tupleOf, xyzOf } from "./doc-vectors.ts";
import { displacementsAt, jointExplodeAxis, planExplosion, type ExplodeJoint, type ExplodePart, type ExplodePlan } from "./explode.ts";
import type { JointFrames } from "./joint-frames.ts";
import { joinBoxes } from "./part-box.ts";
import { placedBox } from "./placed-bodies.ts";
import { applyDirection, applyPlacement, IDENTITY_PLACEMENT, invertPlacement, type Placement, type Quat, type Vec3 } from "./placement.ts";

/** One level, the parts as wholes; or every part and every body. */
export type ExplodeDepth = "one" | "all";

export interface ExplodeNode {
  readonly id: string;
  readonly kind: "part" | "body";
  /** The component the part is, or the one the body lies in. */
  readonly component: string;
  /** The place of that component. */
  readonly path: string;
  readonly body?: string;
  readonly bounds: Bounds;
  /** Held in its place: it takes no offset. */
  readonly fixed: boolean;
}

export interface ExplodeScene {
  readonly plan: ExplodePlan;
  readonly nodes: ReadonlyMap<string, ExplodeNode>;
  /** Every body drawn, the part or body it moves with and where it lies in the view. */
  readonly bodies: readonly { readonly id: SceneId; readonly node: string; readonly at: Placement }[];
  /** There is more than one level to spread, so the choice between one level and all means something. */
  readonly levels: boolean;
}

export interface ExplodeSceneInput {
  readonly doc: HalfCubeDocument;
  readonly places: ScenePlaces;
  readonly active: { readonly component: string; readonly path: string };
  /** The box of a body in its own coordinates; undefined for one that is not built. */
  readonly boxOf: (body: string) => BoundingBox | undefined;
  readonly frames: ReadonlyMap<string, JointFrames>;
  readonly depth: ExplodeDepth;
}

/** The node of a component at a place: the way to it, or the component itself where it has no place of its own. */
export const partNodeId = (doc: HalfCubeDocument, component: string, path: string): string => (hasOwnSpace(doc, component) ? path : (sceneIdOf(component, path) as unknown as string));
export const bodyNodeId = (body: SceneId): string => body as unknown as string;

interface Found {
  node: ExplodeNode;
  parent: string | null;
  offset: Vec3 | undefined;
  box: BoundingBox;
}

/** What lies directly in each component, so the walk does not search the document at every step. */
function contentsOf(doc: HalfCubeDocument): { folders: ReadonlyMap<string, readonly Component[]>; occurrences: ReadonlyMap<string, readonly Occurrence[]>; byId: ReadonlyMap<string, Component> } {
  const folders = new Map<string, Component[]>();
  const occurrences = new Map<string, Occurrence[]>();
  const placed = new Set(occurrencesOf(doc).map((o) => o.component));
  for (const c of doc.components) {
    const parent = placed.has(c.id) ? null : parentOf(doc, c);
    if (parent !== null) (folders.get(parent) ?? folders.set(parent, []).get(parent)!).push(c);
  }
  for (const o of occurrencesOf(doc)) (occurrences.get(o.in) ?? occurrences.set(o.in, []).get(o.in)!).push(o);
  return { folders, occurrences, byId: new Map(doc.components.map((c) => [c.id, c])) };
}

const boundsOf = (b: BoundingBox): Bounds => ({ min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] });

export function explodeSceneOf(input: ExplodeSceneInput): ExplodeScene {
  const { doc, places, active, boxOf, frames, depth } = input;
  const { folders, occurrences, byId } = contentsOf(doc);
  const atOf = new Map(places.all.map((p) => [p.path, p.at]));
  const found = new Map<string, Found>();
  const bodies: { id: SceneId; node: string; at: Placement }[] = [];
  const children = new Map<string | null, string[]>();

  const put = (f: Found): void => {
    found.set(f.node.id, f);
    (children.get(f.parent) ?? children.set(f.parent, []).get(f.parent)!).push(f.node.id);
  };
  const turned = (at: Placement | undefined, v: { x: number; y: number; z: number } | undefined): Vec3 | undefined => (v === undefined ? undefined : at ? applyDirection(at, tupleOf(v)) : tupleOf(v));

  /** Everything in a component at a place; the boxes of what is in it. Nothing lies in itself in a valid document, `trail` ends a damaged one. */
  const walk = (component: string, path: string, parent: string | null, trail: ReadonlySet<string>): BoundingBox[] => {
    if (trail.has(component)) return [];
    const inside = new Set(trail).add(component);
    const at = atOf.get(path);
    const boxes: BoundingBox[] = [];
    for (const b of byId.get(component)?.bodies ?? []) {
      const own = boxOf(b.id);
      if (!own) continue;
      const box = at ? placedBox(own, at) : own;
      const id = sceneIdOf(b.id, path);
      put({ node: { id: bodyNodeId(id), kind: "body", component, path, body: b.id, bounds: boundsOf(box), fixed: false }, parent, offset: turned(at, b.explode), box });
      bodies.push({ id, node: bodyNodeId(id), at: at ?? IDENTITY_PLACEMENT });
      boxes.push(box);
    }
    const part = (child: string, childPath: string, id: string, occurrence: Occurrence | null): void => {
      const box = joinBoxes(walk(child, childPath, id, inside));
      if (!box) return;
      put({ node: { id, kind: "part", component: child, path: childPath, bounds: boundsOf(box), fixed: occurrence?.fixed === true }, parent, offset: turned(at, occurrence?.explode), box });
      boxes.push(box);
    };
    for (const c of folders.get(component) ?? []) part(c.id, path, sceneIdOf(c.id, path) as unknown as string, null);
    for (const o of occurrences.get(component) ?? []) {
      const childPath = path === "" ? o.id : `${path}/${o.id}`;
      part(o.component, childPath, childPath, o);
    }
    return boxes;
  };
  walk(active.component, active.path, null, new Set());

  // The level the view starts with: the first one that holds more than one thing.
  let start: string | null = null;
  for (let only = children.get(start); only?.length === 1 && children.has(only[0]!); only = children.get(start)) start = only[0]!;
  const levels = [...children].some(([parent, list]) => parent !== start && list.length > 1);

  const kept = new Set<string>();
  if (depth === "one") {
    for (const id of children.get(start) ?? []) kept.add(id);
    for (let id = start; id !== null; id = found.get(id)!.parent) kept.add(id);
  }
  const shown = (id: string): boolean => depth === "all" || kept.has(id);

  const parts: ExplodePart[] = [];
  const nodes = new Map<string, ExplodeNode>();
  for (const [id, { node, parent, offset }] of found) {
    if (!shown(id)) continue;
    nodes.set(id, node);
    const { min, max } = node.bounds;
    const middle = (i: 0 | 1 | 2): number => (min[i] + max[i]) / 2;
    const reach = (i: 0 | 1 | 2): number => (max[i] - min[i]) / 2;
    parts.push({ id, parent, centre: [middle(0), middle(1), middle(2)], half: [reach(0), reach(1), reach(2)], ...(node.fixed ? { fixed: true } : {}), ...(offset ? { offset } : {}) });
  }
  const nodeOf = (id: string): string => {
    let at = id;
    while (!shown(at)) at = found.get(at)!.parent!;
    return at;
  };
  return { plan: planExplosion(parts, jointsAt(doc, frames, places, (id) => (found.has(id) ? nodeOf(id) : undefined))), nodes, bodies: depth === "all" ? bodies : bodies.map((b) => ({ ...b, node: nodeOf(b.node) })), levels };
}

/** The joints at every place of their space, between the nodes that are there. */
function jointsAt(doc: HalfCubeDocument, frames: ReadonlyMap<string, JointFrames>, places: ScenePlaces, nodeOf: (id: string) => string | undefined): ExplodeJoint[] {
  const joints = jointsOf(doc).filter((j) => !j.suppressed);
  if (joints.length === 0) return [];
  const spaceOf = spaceLookup(doc);
  const atOf = new Map(places.all.map((p) => [p.path, p.at]));
  return joints.flatMap((j): ExplodeJoint[] => {
    const space = spaceOf(j.in);
    if (space === undefined) return [];
    const frame = frames.get(j.id)?.a;
    return places.all.flatMap(({ path }): ExplodeJoint[] => {
      if (places.spaceAt(path) !== space) return [];
      const wayTo = (part: string | null): string | null => (part === null ? null : path === "" ? part : `${path}/${part}`);
      const from = wayTo(sidePart(j.a));
      const to = wayTo(sidePart(j.b));
      const a = from === null ? null : nodeOf(from);
      const b = to === null ? null : nodeOf(to);
      if (a === undefined || b === undefined) return [];
      const at = atOf.get(from ?? path) ?? IDENTITY_PLACEMENT;
      const axis = frame?.state === "ok" ? jointExplodeAxis(jointSpecOf(j), frame.frame, at) : null;
      const point = axis?.point ?? (frame?.state === "ok" ? applyPlacement(at, frame.frame.origin) : undefined);
      return [{ id: path === "" ? j.id : `${j.id}@${path}`, a, b, axis, ...(point ? { point } : {}) }];
    });
  });
}

/**
 * Where every body is drawn for a slider position; those that do not move are left out, so nothing at all is moved at 0. `moved`: where bodies lie at the moment
 * while parts move (an animation); a body that is not in it lies at its place.
 */
export function explodedPlacements(scene: ExplodeScene, displacements: ReadonlyMap<string, Vec3>, moved?: ReadonlyMap<SceneId, Placement>): Map<SceneId, Placement> {
  const out = new Map<SceneId, Placement>();
  for (const b of scene.bodies) {
    const by = displacements.get(b.node);
    if (!by || (by[0] === 0 && by[1] === 0 && by[2] === 0)) continue;
    const at = moved?.get(b.id) ?? b.at;
    out.set(b.id, { move: add(at.move, by), turn: at.turn });
  }
  return out;
}

export const sceneDisplacements = (scene: ExplodeScene, t: number): Map<string, Vec3> => displacementsAt(scene.plan, t);

/**
 * The same while parts move: what lies in a part comes off it the way the part is turned at the moment. `turnedBy` says how a place is turned from where the
 * document has it, by its path; null: it is not.
 */
export function turnedDisplacements(scene: ExplodeScene, t: number, turnedBy: (path: string) => Quat | null): Map<string, Vec3> {
  return displacementsAt(scene.plan, t, (parent) => {
    const holder = scene.nodes.get(parent);
    return holder ? turnedBy(holder.path) : null;
  });
}

/** How far a part or a body was dragged by hand, as a vector of the view; nothing for a component without a place of its own, which keeps no offset itself. */
export function handOffsetOf(doc: HalfCubeDocument, places: ScenePlaces, node: ExplodeNode): Vec3 {
  const inView = (offset: { x: number; y: number; z: number } | undefined, path: string): Vec3 => {
    if (offset === undefined) return [0, 0, 0];
    const at = places.all.find((p) => p.path === path)?.at;
    return at ? applyDirection(at, tupleOf(offset)) : tupleOf(offset);
  };
  if (node.kind === "body") return inView(componentOf(doc, node.component)?.bodies.find((b) => b.id === node.body)?.explode, node.path);
  if (!hasOwnSpace(doc, node.component)) return [0, 0, 0];
  const [id, ...around] = node.path.split("/").reverse();
  return inView(occurrencesOf(doc).find((o) => o.id === id)?.explode, around.reverse().join("/"));
}

/**
 * What the document stores when a part or a body is dragged by `by` (a vector of the view, for the view fully open): the new offset of its place or its body. A
 * component without a place of its own has nothing to store it at, so each thing in it gets it. Null when nothing of it can be dragged.
 */
export function draggedOffsets(doc: HalfCubeDocument, places: ScenePlaces, node: ExplodeNode, by: Vec3): ExplodeChange | null {
  if (node.fixed) return null;
  const local = (path: string): Vec3 => {
    const at = places.all.find((p) => p.path === path)?.at;
    return at ? applyDirection(invertPlacement(at), by) : by;
  };
  const plus = (before: { x: number; y: number; z: number } | undefined, path: string): { x: number; y: number; z: number } => xyzOf(add(before ? tupleOf(before) : [0, 0, 0], local(path)));
  const around = node.path.split("/").slice(0, -1).join("/");
  const occurrenceChanges = new Map<string, { x: number; y: number; z: number }>();
  const bodyChanges = new Map<string, { x: number; y: number; z: number }>();
  if (node.kind === "body") {
    const body = componentOf(doc, node.component)?.bodies.find((b) => b.id === node.body);
    if (!body) return null;
    bodyChanges.set(body.id, plus(body.explode, node.path));
  } else if (hasOwnSpace(doc, node.component)) {
    const o = occurrencesOf(doc).find((x) => x.id === node.path.split("/").at(-1));
    if (!o) return null;
    occurrenceChanges.set(o.id, plus(o.explode, around));
  } else {
    const { folders, occurrences, byId } = contentsOf(doc);
    const open = [node.component];
    for (let c = open.pop(); c !== undefined; c = open.pop()) {
      for (const b of byId.get(c)?.bodies ?? []) bodyChanges.set(b.id, plus(b.explode, node.path));
      for (const o of occurrences.get(c) ?? []) if (!o.fixed) occurrenceChanges.set(o.id, plus(o.explode, node.path));
      open.push(...(folders.get(c) ?? []).map((f) => f.id));
    }
  }
  return occurrenceChanges.size + bodyChanges.size === 0 ? null : { occurrences: occurrenceChanges, bodies: bodyChanges };
}
