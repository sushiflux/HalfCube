// The shared edge sets of a fillet and a chamfer (steps/common/edge-chain.ts): the tangent chains from BodyEdge.chain, the hover that marks the
// whole chain, a click that toggles a whole chain, the rule "one body", the marks of what the sets round, and the selection as a first set.
import { describe, expect, it } from "vitest";
import type { BodyEdgeRef } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import {
  chainEdgeIds,
  chainEntities,
  chainHoverExpander,
  chainSize,
  edgeIdsOfRef,
  edgeRefOf,
  edgeSetClick,
  edgesOfSelection,
  removeSet,
  setEdgeCount,
  setEdgeEntities,
  setOfChain,
  setsBody,
  storedNameReaches,
  type EdgeSet,
} from "../../../app/src/steps/common/edge-chain.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";

const edgeAt = (edgeId: number, bodyId = "b1"): EntityRef => ({ kind: "edge", bodyId, edgeId });
const ref = (edge: string, body = "b1"): BodyEdgeRef => ({ body, edge });

// b1: a box whose top outline is one tangent chain (edges 0..3, chain 1), a lone vertical edge (4), a cut edge in two pieces (5, 6) and an edge
// that carries a shorter reference name (7). b2: another body with one edge.
function bodies(preview = false): BodyView[] {
  const base = (id: string, edges: BodyView["edges"]): BodyView => ({
    id,
    featureId: "f2",
    meshKey: "k",
    preview,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [],
    edges,
    mesh: { positions: new Float32Array(), normals: new Float32Array(), indices: new Uint32Array(), triangleFace: new Uint32Array(), edgePoints: new Float32Array() },
  });
  return [
    base("b1", [
      { name: "f2:end:l1", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f3:fillet:f2:lateral:p2|f2:end", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:end:l2", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f3:fillet:f2:lateral:p3|f2:end", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:lateral:p1", pointStart: 0, pointCount: 2 },
      { name: "f2:start:l3#1", pointStart: 0, pointCount: 2 },
      { name: "f2:start:l3#2", pointStart: 0, pointCount: 2 },
      { name: "f2:start:l4#1", refName: "f2:start:l4", pointStart: 0, pointCount: 2 },
    ]),
    base("b2", [{ name: "f9:end:l1", pointStart: 0, pointCount: 2 }]),
  ];
}

interface FilletLike extends EdgeSet {
  radius: number;
}
const set = (radius: number, ...edges: BodyEdgeRef[]): FilletLike => ({ edges, radius });

describe("the tangent chain of an edge", () => {
  it("is every edge with the same chain number, the edge itself included, in the body's order", () => {
    const [b1] = bodies();
    expect(chainEdgeIds(b1!, 2)).toEqual([0, 1, 2, 3]);
    expect(chainSize(b1!, 1)).toBe(4);
  });

  it("is the edge alone without a number, and nothing for an id the body does not have", () => {
    const [b1] = bodies();
    expect(chainEdgeIds(b1!, 4)).toEqual([4]);
    expect(chainEdgeIds(b1!, 99)).toEqual([]);
    expect(chainSize(b1!, 99)).toBe(0);
  });

  it("is what the hover marks: the whole chain of an edge, read from the bodies at every hover; nothing for faces or preview bodies", () => {
    let shown = bodies();
    const expand = chainHoverExpander(() => shown);
    expect(expand(edgeAt(0))).toEqual([0, 1, 2, 3].map((i) => edgeAt(i)));
    expect(expand({ kind: "face", bodyId: "b1", faceId: 0 })).toEqual([]);
    shown = bodies(true);
    expect(expand(edgeAt(0))).toEqual([]);
    expect(chainEntities(edgeAt(4), bodies())).toEqual([edgeAt(4)]);
  });
});

describe("names and the edges they reach", () => {
  it("a view edge is stored by its reference name, else its own name", () => {
    expect(edgeRefOf(edgeAt(7), bodies())).toEqual(ref("f2:start:l4"));
    expect(edgeRefOf(edgeAt(4), bodies())).toEqual(ref("f2:lateral:p1"));
    expect(edgeRefOf({ kind: "face", bodyId: "b1", faceId: 0 }, bodies())).toBeNull();
    expect(edgeRefOf(edgeAt(4), bodies(true))).toBeNull();
  });

  it("a stored name reaches its edge, its pieces after a cut, and nothing else", () => {
    expect(storedNameReaches({ name: "f2:start:l3#1" }, "f2:start:l3")).toBe(true);
    expect(storedNameReaches({ name: "f2:start:l30" }, "f2:start:l3")).toBe(false);
    expect(edgeIdsOfRef(ref("f2:start:l3"), bodies())).toEqual([5, 6]);
    expect(edgeIdsOfRef(ref("f2:start:l4"), bodies())).toEqual([7]);
    expect(edgeIdsOfRef(ref("gone"), bodies())).toEqual([]);
  });
});

describe("a click on an edge", () => {
  it("adds the edge to the active set and leaves the other sets as they are", () => {
    const sets = [set(2, ref("f2:lateral:p1")), set(3)];
    const click = edgeSetClick(sets, 1, edgeAt(0), bodies());
    expect(click).toEqual({ sets: [sets[0], set(3, ref("f2:end:l1"))], change: "added", set: 1 });
    // The set that is not touched is the same object as before.
    expect("sets" in click ? click.sets[0] : null).toBe(sets[0]);
  });

  it("on any edge of a chain a set names takes the chain out of that set, whichever set is active", () => {
    const sets = [set(2, ref("f2:end:l1"), ref("f2:lateral:p1")), set(3)];
    expect(edgeSetClick(sets, 1, edgeAt(2), bodies())).toEqual({ sets: [set(2, ref("f2:lateral:p1")), set(3)], change: "removed", set: 0 });
  });

  it("on a piece of a cut edge takes the stored name of the whole edge out", () => {
    const sets = [set(2, ref("f2:start:l3"))];
    expect(edgeSetClick(sets, 0, edgeAt(6), bodies())).toEqual({ sets: [set(2)], change: "removed", set: 0 });
  });

  it("refuses an edge of another body and anything that is no edge of a shown body", () => {
    const sets = [set(2, ref("f2:lateral:p1"))];
    expect(edgeSetClick(sets, 0, edgeAt(0, "b2"), bodies())).toEqual({ refusal: "otherBody" });
    expect(edgeSetClick(sets, 0, { kind: "face", bodyId: "b1", faceId: 1 }, bodies())).toEqual({ refusal: "notEdge" });
    expect(edgeSetClick(sets, 0, edgeAt(0), bodies(true))).toEqual({ refusal: "notEdge" });
    expect(edgeSetClick([], 0, edgeAt(0), bodies())).toEqual({ refusal: "notEdge" });
  });

  it("with the active index out of range adds to the last set", () => {
    expect(edgeSetClick([set(2), set(3)], 7, edgeAt(4), bodies())).toEqual({ sets: [set(2), set(3, ref("f2:lateral:p1"))], change: "added", set: 1 });
  });
});

describe("what the sets round", () => {
  it("marks every named edge with its whole chain and the pieces of a cut edge, each once", () => {
    const sets = [set(2, ref("f2:end:l2")), set(3, ref("f2:start:l3"), ref("f2:end:l1"))];
    expect(setEdgeEntities(sets, bodies())).toEqual([0, 1, 2, 3, 5, 6].map((i) => edgeAt(i)));
    expect(setEdgeCount(sets[0]!, bodies())).toBe(4);
    expect(setEdgeCount(set(2), bodies())).toBeNull();
    expect(setEdgeCount(sets[0]!, bodies(true))).toBeNull();
  });

  it("tells which set holds the chain of an edge and which body the sets work on", () => {
    const sets = [set(2), set(3, ref("f2:end:l1"))];
    expect(setOfChain(sets, edgeAt(3), bodies())).toBe(1);
    expect(setOfChain(sets, edgeAt(4), bodies())).toBe(-1);
    expect(setsBody(sets)).toBe("b1");
    expect(setsBody([set(2)])).toBeNull();
  });
});

describe("the selection and the list of sets", () => {
  it("the selected edges of the first body become the first set, one name per chain", () => {
    const selection: EntityRef[] = [{ kind: "face", bodyId: "b1", faceId: 0 }, edgeAt(1), edgeAt(3), edgeAt(4), edgeAt(0, "b2")];
    expect(edgesOfSelection(selection, bodies())).toEqual([ref("f3:fillet:f2:lateral:p2|f2:end"), ref("f2:lateral:p1")]);
  });

  it("a set is taken out with the active one following, and the last set stays", () => {
    const sets = [set(1), set(2), set(3)];
    expect(removeSet(sets, 0, 2)).toEqual({ sets: [set(2), set(3)], active: 1 });
    expect(removeSet(sets, 2, 2)).toEqual({ sets: [set(1), set(2)], active: 1 });
    expect(removeSet(sets, 1, 0)).toEqual({ sets: [set(1), set(3)], active: 0 });
    expect(removeSet([set(1)], 0, 0)).toEqual({ sets: [set(1)], active: 0 });
  });
});
