// Edges of a body chosen in sets for a fillet or a chamfer: the shared rules of what a click, the hover and the
// marks in the view do, so both dialogs behave the same.
//
// The kernel always rounds (or chamfers) the whole tangent chain of a given edge: the edges that continue it smoothly come along (OCCT's
// fillet builder cannot leave them out). The engine numbers these chains per body (protocol BodyEdge.chain: the
// same number for every edge of a chain of two or more, none for an edge that is a chain of its own), so the app shows and picks them without
// knowing the geometry:
//
//   - the hover over an edge marks its whole chain (chainHoverExpander for Viewport.setHoverExpander), so the user sees beforehand what is rounded;
//   - a click on an edge toggles its whole chain: when any edge of that chain is named in a set (the edge itself or another edge of the chain,
//     in any set), the names of that chain leave their set; otherwise the clicked edge joins the active set. A chain is therefore never in two
//     sets, and never named twice in one: the engine refuses a chain that two sets reach (fillet_chain_shared, chamfer_chain_shared), and a second name of the same
//     chain would only be one more reference that a change before the step can lose;
//   - every set works on the edges of one body (the step changes one body): an edge of another body is refused;
//   - the marks in the view show every edge a set rounds: its named edges with their whole chains (setEdgeEntities).
//
// A stored name reaches the edges the engine finds for it as a set (naming/resolve.hpp, RefUse::Set): the edge that carries it (as its name
// or as its reference name) or, when a change before the step cut it, every piece of it (the name followed by #1, #2 ...). The chain
// numbers belong to one answer of the engine; nothing here stores them.
//
// Pure functions, run in Node; the command owns the view and the state.
import type { BodyEdgeRef } from "../../document/types.ts";
import type { BodyView } from "../../model/editors.ts";
import { isNamedBy, referenceName } from "../../model/reference-names.ts";
import type { EntityRef } from "../../viewport/types.ts";

/** What a set of a fillet or a chamfer has at least: the edges it names. The other fields (radius, distances) are the kind's. */
export interface EdgeSet {
  edges: readonly BodyEdgeRef[];
}

/** The edges of a body the view shows: the body's id and its edges in the order of the view's edge ids. */
export type ChainBody = Pick<BodyView, "id" | "edges" | "preview">;

/** Why a click does not change the sets. */
export type EdgeSetRefusal =
  /** The thing is no edge of a body the model shows (a face, a sketch line, an edge of a preview body, an edge the model does not have). */
  | "notEdge"
  /** The sets name edges of another body already; a fillet or chamfer changes one body. */
  | "otherBody";

/** What a click on an edge did: the sets after it, whether the chain left a set or joined the active one, and the index of that set. */
export type EdgeSetClick<T extends EdgeSet> = { sets: T[]; change: "added" | "removed"; set: number } | { refusal: EdgeSetRefusal };

/** The body of a view edge, when the shown model has it as a body of its own (a preview body has no stored names yet). */
function bodyOf(bodies: readonly ChainBody[], bodyId: string): ChainBody | undefined {
  return bodies.find((b) => b.id === bodyId && !b.preview);
}

/**
 * The view ids of the edges of the tangent chain an edge belongs to, the edge itself included, in the body's edge order. An edge without a
 * chain number is a chain of its own; an id the body does not have gives nothing.
 */
export function chainEdgeIds(body: Pick<BodyView, "edges">, edgeId: number): number[] {
  const edge = body.edges[edgeId];
  if (!edge) return [];
  const chain = edge.chain;
  if (chain === undefined || chain <= 0) return [edgeId];
  const ids: number[] = [];
  body.edges.forEach((e, i) => {
    if (e.chain === chain) ids.push(i);
  });
  return ids;
}

/** How many edges the tangent chain of an edge has (1 for an edge alone; 0 for an id the body does not have). */
export const chainSize = (body: Pick<BodyView, "edges">, edgeId: number): number => chainEdgeIds(body, edgeId).length;

/** The view entities of the whole chain of an edge of the view (the edge itself included); nothing for anything that is no edge of a shown body. */
export function chainEntities(ref: EntityRef, bodies: readonly ChainBody[]): EntityRef[] {
  if (ref.kind !== "edge") return [];
  const body = bodyOf(bodies, ref.bodyId);
  if (!body) return [];
  return chainEdgeIds(body, ref.edgeId).map((edgeId) => ({ kind: "edge" as const, bodyId: ref.bodyId, edgeId }));
}

/**
 * The hover expander of the view while edges are chosen for a fillet or a chamfer: an edge under the pointer marks its whole chain with it. The
 * bodies are read at every hover (the shown model changes with each preview).
 */
export function chainHoverExpander(bodies: () => readonly ChainBody[]): (ref: EntityRef) => readonly EntityRef[] {
  return (ref) => chainEntities(ref, bodies());
}

/** The reference a set stores for an edge of the view (its body and the name a new reference stores); null for anything else. */
export function edgeRefOf(ref: EntityRef, bodies: readonly ChainBody[]): BodyEdgeRef | null {
  if (ref.kind !== "edge") return null;
  const edge = bodyOf(bodies, ref.bodyId)?.edges[ref.edgeId];
  return edge ? { body: ref.bodyId, edge: referenceName(edge) } : null;
}

/** Whether the stored name reaches the edge: it is the edge's name or reference name, or the edge is a piece of it (the name with #1, #2 ...). */
export function storedNameReaches(edge: Pick<BodyView["edges"][number], "name" | "refName">, stored: string): boolean {
  return isNamedBy(edge, stored) || edge.name.startsWith(`${stored}#`) || (edge.refName?.startsWith(`${stored}#`) ?? false);
}

/** The view ids of the edges a stored edge reference reaches in the shown model (one, the pieces of a cut edge, or none when it is gone). */
export function edgeIdsOfRef(ref: BodyEdgeRef, bodies: readonly ChainBody[]): number[] {
  const body = bodyOf(bodies, ref.body);
  if (!body) return [];
  const ids: number[] = [];
  body.edges.forEach((e, i) => {
    if (storedNameReaches(e, ref.edge)) ids.push(i);
  });
  return ids;
}

/** The view ids of every edge a set rounds in the shown model: its named edges with their whole chains, each once, in the body's edge order. */
export function setEdgeIds(set: EdgeSet, bodies: readonly ChainBody[]): { bodyId: string; edgeIds: number[] } | null {
  const first = set.edges[0];
  if (!first) return null;
  const body = bodyOf(bodies, first.body);
  if (!body) return { bodyId: first.body, edgeIds: [] };
  const ids = new Set<number>();
  for (const ref of set.edges) {
    if (ref.body !== first.body) continue;
    for (const id of edgeIdsOfRef(ref, bodies)) for (const c of chainEdgeIds(body, id)) ids.add(c);
  }
  return { bodyId: first.body, edgeIds: [...ids].sort((a, b) => a - b) };
}

/** The view entities that mark what the sets round (every set's edges with their chains), for Viewport.setSelection. */
export function setEdgeEntities(sets: readonly EdgeSet[], bodies: readonly ChainBody[]): EntityRef[] {
  const seen = new Set<string>();
  const out: EntityRef[] = [];
  for (const set of sets) {
    const found = setEdgeIds(set, bodies);
    if (!found) continue;
    for (const edgeId of found.edgeIds) {
      const key = `${found.bodyId}:${edgeId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ kind: "edge", bodyId: found.bodyId, edgeId });
    }
  }
  return out;
}

/** How many edges a set rounds in the shown model (its named edges with their chains); null when the model does not show its body. */
export function setEdgeCount(set: EdgeSet, bodies: readonly ChainBody[]): number | null {
  const found = setEdgeIds(set, bodies);
  if (!found || !bodyOf(bodies, found.bodyId)) return null;
  return found.edgeIds.length;
}

/** The body the sets work on: the body of the first named edge of any set; null while no set names an edge. */
export function setsBody(sets: readonly EdgeSet[]): string | null {
  for (const set of sets) if (set.edges[0]) return set.edges[0].body;
  return null;
}

/** The index of the set that names an edge of the view or another edge of its chain; -1 when none does. */
export function setOfChain(sets: readonly EdgeSet[], ref: EntityRef, bodies: readonly ChainBody[]): number {
  if (ref.kind !== "edge") return -1;
  const body = bodyOf(bodies, ref.bodyId);
  if (!body) return -1;
  const chain = new Set(chainEdgeIds(body, ref.edgeId));
  return sets.findIndex((set) => set.edges.some((e) => e.body === ref.bodyId && edgeIdsOfRef(e, bodies).some((id) => chain.has(id))));
}

/**
 * What a click on a thing of the view does to the sets (see the head of this file): an edge whose chain a set names leaves that set together
 * with every other name of its chain in that set; any other edge of the sets' body joins the active set. `active` out of range counts as the last
 * set. The sets that are not touched are the same objects as before.
 */
export function edgeSetClick<T extends EdgeSet>(sets: readonly T[], active: number, ref: EntityRef, bodies: readonly ChainBody[]): EdgeSetClick<T> {
  const picked = edgeRefOf(ref, bodies);
  if (!picked || ref.kind !== "edge") return { refusal: "notEdge" };
  const body = bodyOf(bodies, ref.bodyId)!;
  const chain = new Set(chainEdgeIds(body, ref.edgeId));
  const inChain = (e: BodyEdgeRef) => e.body === ref.bodyId && edgeIdsOfRef(e, bodies).some((id) => chain.has(id));
  const holder = sets.findIndex((set) => set.edges.some(inChain));
  if (holder >= 0) {
    const next = sets.map((set, i) => (i === holder ? { ...set, edges: set.edges.filter((e) => !inChain(e)) } : set));
    return { sets: next, change: "removed", set: holder };
  }
  const owner = setsBody(sets);
  if (owner !== null && owner !== picked.body) return { refusal: "otherBody" };
  const at = sets.length === 0 ? -1 : active >= 0 && active < sets.length ? active : sets.length - 1;
  if (at < 0) return { refusal: "notEdge" };
  const next = sets.map((set, i) => (i === at ? { ...set, edges: [...set.edges, picked] } : set));
  return { sets: next, change: "added", set: at };
}

/**
 * The edges of the view's selection as the first set of a new step: the edges of the first selected edge's body, one name per chain (a second
 * edge of a chain that is chosen already adds nothing). Faces and other things of the selection are left out.
 */
export function edgesOfSelection(selection: readonly EntityRef[], bodies: readonly ChainBody[]): BodyEdgeRef[] {
  const out: BodyEdgeRef[] = [];
  const taken = new Set<number>();
  let bodyId: string | null = null;
  for (const ref of selection) {
    if (ref.kind !== "edge") continue;
    const picked = edgeRefOf(ref, bodies);
    if (!picked) continue;
    bodyId ??= picked.body;
    if (picked.body !== bodyId || taken.has(ref.edgeId)) continue;
    for (const id of chainEdgeIds(bodyOf(bodies, ref.bodyId)!, ref.edgeId)) taken.add(id);
    out.push(picked);
  }
  return out;
}

/** The sets without the one at `index` (the last set stays: a step has at least one); the active index that follows from it. */
export function removeSet<T extends EdgeSet>(sets: readonly T[], index: number, active: number): { sets: T[]; active: number } {
  if (sets.length <= 1 || index < 0 || index >= sets.length) return { sets: [...sets], active };
  const next = sets.filter((_, i) => i !== index);
  const moved = active > index ? active - 1 : active === index ? Math.min(index, next.length - 1) : active;
  return { sets: next, active: moved };
}
