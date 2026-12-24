// Joints: two parts of an assembly connected so that one moves on the other (HalfCubeDocument.joints).
//
// A joint lies in a component (`in`, whose folder of joints shows it) and works in that component's space (occurrences.ts): it joins two parts of that space, or
// one part with the geometry of the space itself. A side names its part by the way to it, the occurrences from the space inwards (`path`): the first one lies in the
// space of the joint and is what the joint moves or holds, the others only say which inner part the geometry belongs to. An empty path is the geometry of the space
// itself, which never moves. The geometry is a GeomRef with the persistent names the steps use, in the coordinates of the component of the last occurrence; it is
// never read across a space, and never in a part's first position: assembly/joint-frames.ts turns it into a frame from the last rebuild, and a reference it cannot
// find there is a lost reference ("Bezug fehlt"), never an error of the document.
//
// What the joints of a document must keep is in joint-rules.ts. Here: the pure functions every change of the document uses to keep them right. A change of the
// occurrences that takes away what a joint stands on drops that joint (settleJoints, also run by every commit of the store), the way deleting a part deletes its
// joints; giving a component a space of its own, or taking it back, rewrites the paths instead, so the joints stay where they are (jointsWithOwnSpace,
// jointsWithoutOwnSpace).
import { MAX_COMPONENT_DEPTH } from "../engine/generated/protocol.ts";
import { componentOf, componentOfBody, ROOT_COMPONENT } from "./components.ts";
import { withCurrentFormat } from "./create.ts";
import type { GeomRef, HalfCubeDocument, Joint, JointSide, Occurrence } from "./types.ts";

export { MAX_DOCUMENT_JOINTS } from "../engine/generated/protocol.ts";

type Doc = Pick<HalfCubeDocument, "components" | "occurrences" | "timeline" | "joints">;

export const jointsOf = (doc: Pick<HalfCubeDocument, "joints">): readonly Joint[] => doc.joints ?? [];

/** The joints in the folder of one component, in the order of the list. */
export const jointsOfComponent = (doc: Pick<HalfCubeDocument, "joints">, component: string): Joint[] => jointsOf(doc).filter((j) => j.in === component);

/** The part a side lies on: the id of its first occurrence, or null for the geometry of the space itself. */
export const sidePart = (side: Pick<JointSide, "path">): string | null => side.path[0] ?? null;

/** The side that moved when the joint was made, and the one that stayed. */
export const movingSide = (joint: Pick<Joint, "a" | "b" | "moves">): JointSide => (joint.moves === "a" ? joint.a : joint.b);
export const stayingSide = (joint: Pick<Joint, "a" | "b" | "moves">): JointSide => (joint.moves === "a" ? joint.b : joint.a);

/** The document with this list of joints, in the form it is stored: no empty list, and the format version that goes with it. */
export const withJoints = (doc: HalfCubeDocument, joints: readonly Joint[]): HalfCubeDocument => withCurrentFormat({ ...doc, joints: [...joints] });

// ------------------------------------------------------------------------------------------------ spaces

/**
 * The component whose space each component lies in, by id, for any document that has a tree of components, also one whose occurrences are not right (a circle
 * gives root). The same as occurrences.ts spacesOf on a document that passed its check; this one is also safe on the way to it.
 */
export function spaceLookup(doc: Pick<HalfCubeDocument, "components" | "occurrences">): (component: string) => string | undefined {
  const placed = new Set((doc.occurrences ?? []).map((o) => o.component));
  const byId = new Map(doc.components.map((c) => [c.id, c]));
  const known = new Map<string, string>();
  return (component: string): string | undefined => {
    if (!byId.has(component)) return undefined;
    const way: string[] = [];
    let at: string | undefined = component;
    let found: string | undefined;
    for (let steps = 0; at !== undefined && found === undefined; steps++) {
      const hit = known.get(at);
      if (hit !== undefined) found = hit;
      else if (at === ROOT_COMPONENT || placed.has(at) || steps > doc.components.length) found = at === ROOT_COMPONENT || placed.has(at) ? at : ROOT_COMPONENT;
      else {
        way.push(at);
        const c = byId.get(at);
        at = c === undefined ? undefined : (c.parent ?? ROOT_COMPONENT);
      }
    }
    const space = found ?? ROOT_COMPONENT;
    for (const c of way) known.set(c, space);
    return space;
  };
}

/** What is wrong with the way a side names its part, or null: the sentence of the document check (joint-rules.ts) without the place in the document. */
export type SideFault =
  | { kind: "tooLong"; length: number }
  | { kind: "unknown"; index: number; occurrence: string }
  | { kind: "outside"; index: number; occurrence: string; space: string };

/**
 * Checks the path of a side: every occurrence exists, the first lies in `space` and each further one in the space of the component of the one before. Gives the
 * occurrences on the way, or what is wrong.
 */
export function walkPath(
  path: readonly string[],
  space: string,
  occurrence: (id: string) => Occurrence | undefined,
  spaceOfComponent: (component: string) => string | undefined,
): { ok: true; occurrences: Occurrence[] } | { ok: false; fault: SideFault } {
  if (path.length > MAX_COMPONENT_DEPTH) return { ok: false, fault: { kind: "tooLong", length: path.length } };
  const out: Occurrence[] = [];
  let here = space;
  for (const [index, id] of path.entries()) {
    const o = occurrence(id);
    if (!o) return { ok: false, fault: { kind: "unknown", index, occurrence: id } };
    if (spaceOfComponent(o.in) !== here) return { ok: false, fault: { kind: "outside", index, occurrence: id, space: here } };
    out.push(o);
    here = o.component;
  }
  return { ok: true, occurrences: out };
}

/** Why a joint cannot stand in the document as it is now (its component, its paths, its two parts), or null. The rules of joint-rules.ts that a change of the components and occurrences can break. */
export type JointFault =
  | { kind: "unknownComponent"; component: string }
  | { kind: "side"; side: "a" | "b"; fault: SideFault }
  | { kind: "samePart"; part: string | null };

/** The faults of the joints of a document by joint, with what the check reads made once. Only the joints that have one are in the map. */
export function jointFaults(doc: Pick<HalfCubeDocument, "components" | "occurrences" | "joints">): Map<Joint, JointFault> {
  const out = new Map<Joint, JointFault>();
  const list = jointsOf(doc);
  if (list.length === 0) return out;
  const spaceOfComponent = spaceLookup(doc);
  const occurrences = new Map((doc.occurrences ?? []).map((o) => [o.id, o]));
  const occurrence = (id: string): Occurrence | undefined => occurrences.get(id);
  for (const j of list) {
    const space = spaceOfComponent(j.in);
    if (space === undefined) {
      out.set(j, { kind: "unknownComponent", component: j.in });
      continue;
    }
    let fault: JointFault | null = null;
    for (const side of ["a", "b"] as const) {
      const walked = walkPath(j[side].path, space, occurrence, spaceOfComponent);
      if (!walked.ok) {
        fault = { kind: "side", side, fault: walked.fault };
        break;
      }
    }
    if (fault === null && sidePart(j.a) === sidePart(j.b)) fault = { kind: "samePart", part: sidePart(j.a) };
    if (fault !== null) out.set(j, fault);
  }
  return out;
}

/**
 * The document without the joints that lost what they stand on: a component, an occurrence on the way, or the second part. The same object when nothing goes. Every
 * commit of the store runs it, so no change of the components or occurrences can leave a joint that names nothing; the changes that can keep a joint rewrite it
 * before (jointsWithOwnSpace, jointsWithoutOwnSpace, withJointsMoved).
 */
export function settleJoints(doc: HalfCubeDocument): HalfCubeDocument {
  const list = jointsOf(doc);
  if (list.length === 0) return doc.joints === undefined ? doc : withCurrentFormat(doc);
  const faults = jointFaults(doc);
  if (faults.size === 0) return doc;
  // A joint that follows one that goes moves on its own afterwards.
  return withJoints(doc, withoutLostLinks(list.filter((j) => !faults.has(j))));
}

/** The joints without the links to joints that are not in the list: such a joint moves on its own. The same entries where nothing changes. */
export function withoutLostLinks(list: readonly Joint[]): Joint[] {
  const ids = new Set(list.map((j) => j.id));
  return list.map((j) => {
    if (!j.link || ids.has(j.link.joint)) return j;
    const { link: _link, ...rest } = j;
    return rest;
  });
}

// ------------------------------------------------------------------------------------------------ what a side holds on to

/** The component in whose space a reference with an empty path lies: that of the body, step or sketch it names; null for the origin (that of the space itself) and for what the document does not have. */
export function holderOfRef(doc: Pick<HalfCubeDocument, "components" | "timeline">, ref: GeomRef): string | null {
  const stepComponent = (id: string): string | null => doc.timeline.find((f) => f.id === id)?.component ?? null;
  switch (ref.kind) {
    case "originPlane":
    case "originAxis":
    case "originPoint":
      return null;
    case "bodyFace":
      return componentOfBody(doc, ref.face.body)?.id ?? null;
    case "bodyEdge":
      return componentOfBody(doc, ref.edge.body)?.id ?? null;
    case "bodyVertex":
      return componentOfBody(doc, ref.vertex.body)?.id ?? null;
    case "construction":
    case "coordinateSystem":
    case "curve3d":
      return stepComponent(ref.step);
    case "sketchCurve":
    case "sketchPoint":
      return stepComponent(ref.sketch);
  }
}

// ------------------------------------------------------------------------------------------------ spaces given and taken

/**
 * The joints once `component` has a space of its own through the new occurrence `occurrence` (occurrences.ts giveOwnSpace), from those of the document before.
 * None of them moves anything: wherever a path enters the space the component leaves and goes on to something now inside it, the new occurrence (which is not
 * moved) is put in between, and a joint of that space whose two sides are then both inside moves into the component's space, where its paths say the same as
 * before. A joint that stood in the folder of a component that is now inside but joins something outside goes to the folder of the component the new occurrence
 * lies in.
 */
export function jointsWithOwnSpace(before: Doc, component: string, occurrence: Occurrence): Joint[] | undefined {
  const list = before.joints;
  if (list === undefined) return undefined;
  const spaceBefore = spaceLookup(before);
  const space = spaceBefore(component);
  if (space === undefined) return [...list];
  // What shares the component's space once it has one: the component and the ones below it that have none.
  const placed = new Set((before.occurrences ?? []).map((o) => o.component));
  const inside = new Set<string>([component]);
  for (const c of before.components) {
    if (placed.has(c.id)) continue;
    for (let at = c.parent, n = 0; at !== undefined && !placed.has(at) && n <= before.components.length; at = componentOf(before, at)?.parent, n++) {
      if (at === component) {
        inside.add(c.id);
        break;
      }
    }
  }
  const occurrences = new Map((before.occurrences ?? []).map((o) => [o.id, o]));
  // The side with the new occurrence wherever its way goes from the space the component leaves to something inside it.
  const through = (side: JointSide, from: string | undefined): JointSide => {
    const path: string[] = [];
    let here = from;
    for (const id of side.path) {
      const o = occurrences.get(id);
      if (here === space && o !== undefined && inside.has(o.in)) path.push(occurrence.id);
      path.push(id);
      here = o?.component;
    }
    const holder = here === space ? holderOfRef(before, side.ref) : null;
    if (holder !== null && inside.has(holder)) path.push(occurrence.id);
    return path.length === side.path.length ? side : { ...side, path };
  };
  return list.map((j) => {
    const own = spaceBefore(j.in);
    const a = through(j.a, own);
    const b = through(j.b, own);
    if (own !== space) return a === j.a && b === j.b ? j : { ...j, a, b };
    const folderInside = inside.has(j.in);
    if (a.path[0] === occurrence.id && b.path[0] === occurrence.id) {
      // Both sides inside: the joint belongs to the component's space, where the paths start behind the new occurrence.
      return { ...j, ...(folderInside ? {} : { in: component }), a: { ...a, path: a.path.slice(1) }, b: { ...b, path: b.path.slice(1) } };
    }
    return { ...j, ...(folderInside ? { in: occurrence.in } : {}), a, b };
  });
}

/**
 * The joints once the occurrence `occurrence` is gone because its component goes back into the space around it (occurrences.ts takeOwnSpace): it was not moved, so
 * leaving it out of every path names the same geometry at the same place. A joint whose two sides are then on the same part is dropped by settleJoints.
 */
export function jointsWithoutOwnSpace(before: Pick<HalfCubeDocument, "joints">, occurrence: string): Joint[] | undefined {
  const list = before.joints;
  if (list === undefined) return undefined;
  const without = (side: JointSide): JointSide => (side.path.includes(occurrence) ? { ...side, path: side.path.filter((id) => id !== occurrence) } : side);
  return list.map((j) => (j.a.path.includes(occurrence) || j.b.path.includes(occurrence) ? { ...j, a: without(j.a), b: without(j.b) } : j));
}

/** The joints in the folder of `from` in that of `to`: what a component that is taken apart leaves (both share a space). */
export function withJointsMoved(doc: HalfCubeDocument, from: string, to: string): HalfCubeDocument {
  return jointsOf(doc).some((j) => j.in === from) ? withJoints(doc, jointsOf(doc).map((j) => (j.in === from ? { ...j, in: to } : j))) : doc;
}
