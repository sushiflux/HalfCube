// What the view shows while the chamfer dialog is open, and what the clicks in it mean. The dialog previews the chamfer: the body in the view is the
// result of the values typed so far, so the edges that are chamfered are gone from it (a chamfer face stands in their place), while the edges the
// step can name are the edges of the body BEFORE the step. So the sets are kept against that "base" (the body as the steps before left it: its edges
// with their persistent names and tangent chains), and a thing of the shown body is translated to the base:
//
//   - an edge of the shown body is the base edge of the same name; an edge the step made itself (its name carries the step's own id) is none;
//   - a chamfer face the step made (<step>:chamfer:<edge name>) stands for the base edge it was made from, so a click on it takes the edge out again;
//   - the marks and the hover show a base edge as what the shown body has of it: the edge while it is there, the chamfer face made from it.
//
// Pure functions, run in Node; the command owns the sets and the view.
import type { BodyEdgeRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { chainEdgeIds, setEdgeIds, type ChainBody, type EdgeSet } from "../common/edge-chain.ts";
import type { EntityRef } from "../../viewport/types.ts";

/** The base of the picks: the body as the steps before the chamfer left it, and the id of the chamfer step (its faces and edges carry it). */
export interface PickWorld {
  featureId: string;
  base: readonly ChainBody[];
}

/** The part of a shown body the translation reads. */
export type ShownBody = Pick<BodyView, "id" | "edges" | "faces">;

/** The prefix of the name of every face and edge the step made. */
const faceRolePrefix = (featureId: string): string => `${featureId}:chamfer:`;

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

/** Why a thing of the view is no edge of the base. */
export type BaseRefusal = "notEdge" | "madeByStep";

/**
 * The base edge a thing of the shown body stands for, as an entity of the base (its edge number is the index in the base body's edges): an edge of the
 * shown body by its name, a chamfer face of the step by the name of its edge. Faces and edges of anything else, and edges the step made, are refused.
 */
export function baseEdgeOf(ref: EntityRef, shown: readonly ShownBody[], world: PickWorld): { ref: EntityRef } | { refusal: BaseRefusal } {
  if (ref.kind === "edge") {
    const body = shown.find((b) => b.id === ref.bodyId);
    const edge = body?.edges[ref.edgeId];
    const base = baseBody(world, ref.bodyId);
    if (!edge || !base) return { refusal: "notEdge" };
    if (madeByStep(edge.name, world.featureId)) return { refusal: "madeByStep" };
    const index = baseEdgeIndex(base, edge.name, edge.refName);
    return index >= 0 ? { ref: { kind: "edge", bodyId: ref.bodyId, edgeId: index } } : { refusal: "notEdge" };
  }
  if (ref.kind === "face") {
    const body = shown.find((b) => b.id === ref.bodyId);
    const face = body?.faces[ref.faceId];
    const base = baseBody(world, ref.bodyId);
    const prefix = faceRolePrefix(world.featureId);
    if (!face || !base || !face.name.startsWith(prefix)) return { refusal: "notEdge" };
    const index = baseEdgeIndex(base, face.name.slice(prefix.length));
    return index >= 0 ? { ref: { kind: "edge", bodyId: ref.bodyId, edgeId: index } } : { refusal: "notEdge" };
  }
  return { refusal: "notEdge" };
}

/** What the shown body has of a base edge: the edge itself while it is there, and the chamfer face the step made from it. */
function shownOfBaseEdge(bodyId: string, edgeName: string, shown: ShownBody | undefined, featureId: string): EntityRef[] {
  if (!shown) return [];
  const out: EntityRef[] = [];
  const edgeId = shown.edges.findIndex((e) => e.name === edgeName);
  if (edgeId >= 0) out.push({ kind: "edge", bodyId, edgeId });
  const faceName = `${faceRolePrefix(featureId)}${edgeName}`;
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

/** The marks of the sets in the shown model: every edge a set chamfers (its named edges with their whole chains), as the edge or the face made from it. */
export function setMarks(sets: readonly EdgeSet[], shown: readonly ShownBody[], world: PickWorld): EntityRef[] {
  const seen = new Set<string>();
  const out: EntityRef[] = [];
  for (const set of sets) {
    const found = setEdgeIds(set, world.base);
    if (!found) continue;
    for (const ref of shownOfBaseEdges(found.bodyId, found.edgeIds, shown, world)) {
      const key = ref.kind === "edge" ? `e:${ref.bodyId}:${ref.edgeId}` : ref.kind === "face" ? `f:${ref.bodyId}:${ref.faceId}` : "";
      if (key === "" || seen.has(key)) continue;
      seen.add(key);
      out.push(ref);
    }
  }
  return out;
}

/** The hover expander of the view: an edge (or a chamfer face of the step) marks the whole chain it would chamfer, so the user sees beforehand what is cut. */
export function chainHover(shown: () => readonly ShownBody[], world: () => PickWorld): (ref: EntityRef) => readonly EntityRef[] {
  return (ref) => {
    const w = world();
    const s = shown();
    const found = baseEdgeOf(ref, s, w);
    if ("refusal" in found || found.ref.kind !== "edge") return [];
    const base = baseBody(w, found.ref.bodyId);
    if (!base) return [];
    return shownOfBaseEdges(found.ref.bodyId, chainEdgeIds(base, found.ref.edgeId), s, w);
  };
}

/** The names a stored reference of a set carries, as the shown body's edges name them (for the status line: how many edges a set chamfers). */
export function chamferedEdgeCount(set: EdgeSet, world: PickWorld): number | null {
  const found = setEdgeIds(set, world.base);
  return found ? found.edgeIds.length : null;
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
