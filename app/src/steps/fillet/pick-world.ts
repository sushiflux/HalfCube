// What the view shows while the fillet dialog is open, and what the clicks in it mean. The dialog previews the fillet: the body in the view is the
// result of the values typed so far, so the rounded edges are gone from it (a fillet face stands in their place), while the edges the step can name
// are the edges of the body BEFORE the step. So the sets are kept against that "base" (the body as the steps before left it: its edges with their
// persistent names and tangent chains, edge-chain.ts), and a thing of the shown body is translated to the base:
//
//   - an edge of the shown body is the base edge of the same name; an edge the step made itself (its name carries the step's own id) is none;
//   - a fillet face the step made (<step>:fillet:<edge name>) stands for the base edge it was made from, so a click on it takes that edge's chain out
//     of its set again; a corner face (<step>:corner:<vertex name>) fills the meeting of several chains and stands for none of them;
//   - the marks and the hover show a base edge as what the shown body has of it: the edge while it is there, the fillet face made from it.
//
// Pure functions, run in Node; the command owns the sets and the view.
import type { BodyEdgeRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { chainEdgeIds, setEdgeIds, type ChainBody, type EdgeSet } from "../common/edge-chain.ts";
import { cornerFacePrefix, filletFacePrefix } from "./spec.ts";

/** The base of the picks: the body as the steps before the fillet left it, and the id of the fillet step (its faces and edges carry it). */
export interface PickWorld {
  featureId: string;
  base: readonly ChainBody[];
}

/** The part of a shown body the translation reads. */
export type ShownBody = Pick<BodyView, "id" | "edges" | "faces">;

/** Why a thing of the view is no edge of the base. */
export type BaseRefusal =
  /** No edge of a body (a sketch line, an axis), or a face that is no fillet face of this step. */
  | "notEdge"
  /** An edge the fillet makes itself (the border of a fillet face): it is not there before the step. */
  | "madeByStep"
  /** A corner face of this step: it fills where several chains meet and belongs to none of them. */
  | "corner";

/** A name the step gave (its own id leads the name or one of the names it joins): the steps before it cannot name it. */
const madeByStep = (name: string, featureId: string): boolean => name.startsWith(`${featureId}:`) || name.includes(`|${featureId}:`);

function baseBody(world: PickWorld, bodyId: string): ChainBody | undefined {
  return world.base.find((b) => b.id === bodyId);
}

/** The index of the base edge a name stands for: its own name or its reference name. */
function baseEdgeIndex(body: ChainBody, name: string, refName?: string): number {
  const exact = body.edges.findIndex((e) => e.name === name);
  if (exact >= 0) return exact;
  return refName === undefined ? -1 : body.edges.findIndex((e) => e.name === refName || e.refName === refName);
}

/**
 * The base edge a thing of the shown body stands for, as an entity of the base (its edge number is the index in the base body's edges): an edge of the
 * shown body by its name, a fillet face of the step by the name of its edge. Faces and edges of anything else, edges the step made and its corner faces
 * are refused.
 */
export function baseEdgeOf(ref: EntityRef, shown: readonly ShownBody[], world: PickWorld): { ref: EntityRef } | { refusal: BaseRefusal } {
  const body = shown.find((b) => b.id === (ref.kind === "edge" || ref.kind === "face" ? ref.bodyId : ""));
  const base = baseBody(world, ref.kind === "edge" || ref.kind === "face" ? ref.bodyId : "");
  if (ref.kind === "edge") {
    const edge = body?.edges[ref.edgeId];
    if (!edge || !base) return { refusal: "notEdge" };
    if (madeByStep(edge.name, world.featureId)) return { refusal: "madeByStep" };
    const index = baseEdgeIndex(base, edge.name, edge.refName);
    return index >= 0 ? { ref: { kind: "edge", bodyId: ref.bodyId, edgeId: index } } : { refusal: "notEdge" };
  }
  if (ref.kind === "face") {
    const face = body?.faces[ref.faceId];
    if (!face || !base) return { refusal: "notEdge" };
    if (face.name.startsWith(cornerFacePrefix(world.featureId))) return { refusal: "corner" };
    const prefix = filletFacePrefix(world.featureId);
    if (!face.name.startsWith(prefix)) return { refusal: "notEdge" };
    const index = baseEdgeIndex(base, face.name.slice(prefix.length));
    return index >= 0 ? { ref: { kind: "edge", bodyId: ref.bodyId, edgeId: index } } : { refusal: "notEdge" };
  }
  return { refusal: "notEdge" };
}

/** What the shown body has of a base edge: the edge itself while it is there, and the fillet face the step made from it. */
function shownOfBaseEdge(bodyId: string, edgeName: string, shown: ShownBody | undefined, featureId: string): EntityRef[] {
  if (!shown) return [];
  const out: EntityRef[] = [];
  const edgeId = shown.edges.findIndex((e) => e.name === edgeName);
  if (edgeId >= 0) out.push({ kind: "edge", bodyId, edgeId });
  const faceName = `${filletFacePrefix(featureId)}${edgeName}`;
  const faceId = shown.faces.findIndex((f) => f.name === faceName);
  if (faceId >= 0) out.push({ kind: "face", bodyId, faceId });
  return out;
}

/** The entities of the shown model for base edges of a body (each once): what the marks and the hover paint. */
function shownOfBaseEdges(bodyId: string, edgeIds: readonly number[], shown: readonly ShownBody[], world: PickWorld): EntityRef[] {
  const base = baseBody(world, bodyId);
  const body = shown.find((b) => b.id === bodyId);
  if (!base) return [];
  return edgeIds.flatMap((id) => {
    const edge = base.edges[id];
    return edge ? shownOfBaseEdge(bodyId, edge.name, body, world.featureId) : [];
  });
}

const entityKey = (ref: EntityRef): string => (ref.kind === "edge" ? `e:${ref.bodyId}:${ref.edgeId}` : ref.kind === "face" ? `f:${ref.bodyId}:${ref.faceId}` : "");

/** The marks of the sets in the shown model: every edge a set rounds (its named edges with their whole chains), as the edge or the face made from it. */
export function setMarks(sets: readonly EdgeSet[], shown: readonly ShownBody[], world: PickWorld): EntityRef[] {
  const seen = new Set<string>();
  const out: EntityRef[] = [];
  for (const set of sets) {
    const found = setEdgeIds(set, world.base);
    if (!found) continue;
    for (const ref of shownOfBaseEdges(found.bodyId, found.edgeIds, shown, world)) {
      const key = entityKey(ref);
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      out.push(ref);
    }
  }
  return out;
}

/** The hover expander of the view: an edge (or a fillet face of the step) marks the whole chain it would round, so the user sees beforehand what is rounded. */
export function chainHover(shown: () => readonly ShownBody[], world: () => PickWorld | null): (ref: EntityRef) => readonly EntityRef[] {
  return (ref) => {
    const w = world();
    if (!w) return [];
    const s = shown();
    const found = baseEdgeOf(ref, s, w);
    if ("refusal" in found || found.ref.kind !== "edge") return [];
    const base = baseBody(w, found.ref.bodyId);
    if (!base) return [];
    return shownOfBaseEdges(found.ref.bodyId, chainEdgeIds(base, found.ref.edgeId), s, w);
  };
}

/** How many edges a set rounds (its named edges with their chains) in the base; null when the base does not have its body. */
export function roundedEdgeCount(set: EdgeSet, world: PickWorld): number | null {
  const found = setEdgeIds(set, world.base);
  return found && baseBody(world, found.bodyId) ? found.edgeIds.length : null;
}

/** The edges of a selection of the shown body that the step can name, as references (the first selected edge's body, one name per chain). */
export function edgeRefsOfSelection(selection: readonly EntityRef[], shown: readonly ShownBody[], world: PickWorld): BodyEdgeRef[] {
  const out: BodyEdgeRef[] = [];
  const taken = new Set<string>();
  let bodyId: string | null = null;
  for (const ref of selection) {
    if (ref.kind !== "edge") continue;
    const found = baseEdgeOf(ref, shown, world);
    if ("refusal" in found || found.ref.kind !== "edge") continue;
    bodyId ??= found.ref.bodyId;
    if (found.ref.bodyId !== bodyId) continue;
    const body = baseBody(world, bodyId);
    const edge = body?.edges[found.ref.edgeId];
    if (!body || !edge || taken.has(`${bodyId}:${found.ref.edgeId}`)) continue;
    for (const id of chainEdgeIds(body, found.ref.edgeId)) taken.add(`${bodyId}:${id}`);
    out.push({ body: bodyId, edge: edge.refName ?? edge.name });
  }
  return out;
}

/** The base edge a stored edge name of the step's faces stands for (the text after `<step>:fillet:`), as an entity of the base; null when it is gone. */
export function baseEdgeByName(bodyId: string, edgeName: string, world: PickWorld): EntityRef | null {
  const base = baseBody(world, bodyId);
  if (!base) return null;
  const index = baseEdgeIndex(base, edgeName, edgeName);
  return index >= 0 ? { kind: "edge", bodyId, edgeId: index } : null;
}
