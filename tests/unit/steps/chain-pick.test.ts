// The shared chain selection (steps/common/chain-pick.ts): what a click on a curve of a sketch or an edge of a body does to an ordered chain of
// links, the closed curves that stand alone, the stored links as marks in the view, and the texts of the chain.
import { describe, expect, it } from "vitest";
import type { Feature, GeomRef } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import {
  chainClick,
  chainElementOf,
  chainMove,
  chainOf,
  chainRemoveAt,
  chainTexts,
  entitiesOfChain,
  entityOfChainRef,
  isChainRef,
  polylineIsClosed,
  sameChainRef,
  type ChainRef,
  type ChainWorld,
} from "../../../app/src/steps/common/chain-pick.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";

const line = (curve: string, sketch = "f1"): ChainRef => ({ kind: "sketchCurve", sketch, curve });
const edge = (name: string, body = "b1"): ChainRef => ({ kind: "bodyEdge", edge: { body, edge: name } });
const sketchEntity = (n: number, sketchId = "f1") => ({ kind: "sketch", sketchId, entityId: n }) as const;
const edgeEntity = (edgeId: number, bodyId = "b1") => ({ kind: "edge", bodyId, edgeId }) as const;

// The sketch f1 of the box has the lines l1 to l4; f8 is a copy of it with a circle c9, f7 a copy that holds a text t5.
function timeline(): Feature[] {
  const doc = faceJoinDocument();
  const sketch = doc.timeline.find((f) => f.id === "f1")!;
  if (sketch.type !== "sketch") throw new Error("the fixture has no sketch f1");
  const withCircle: Feature = {
    ...sketch,
    id: "f8",
    name: "Skizze8",
    sketch: { ...sketch.sketch, circles: [{ id: "c9", center: sketch.sketch.points[0]!.id, radius: 3, construction: false }] },
  };
  const withText: Feature = { ...sketch, id: "f7", name: "Skizze7", sketch: { ...sketch.sketch, texts: [{ id: "t5" } as never] } };
  return [...doc.timeline, withCircle, withText];
}

// Body b1: an open edge (a straight run), a closed one (a circle of four points) and an edge named by the persistent name of a later step.
function body(preview = false): BodyView {
  return {
    id: "b1",
    featureId: "f2",
    meshKey: "k",
    preview,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [],
    edges: [
      { name: "f2:lateral:p1", pointStart: 0, pointCount: 3 },
      { name: "f4:end:c1", pointStart: 3, pointCount: 5 },
      { name: "f2:start:l1", refName: "f2:start:l1#1", pointStart: 8, pointCount: 2 },
    ],
    mesh: {
      positions: new Float32Array(),
      normals: new Float32Array(),
      indices: new Uint32Array(),
      triangleFace: new Uint32Array(),
      // [0..2] a run along z, [3..7] a closed loop around (1, 0, 0), [8..9] a short run.
      edgePoints: new Float32Array([0, 0, 0, 0, 0, 5, 0, 0, 10, 1, 0, 0, 0, 1, 0, -1, 0, 0, 0, -1, 0, 1, 0, 0, 5, 5, 0, 6, 5, 0]),
    },
  };
}

const world = (preview = false): ChainWorld => ({ bodies: [body(preview)], timeline: timeline() });

describe("a thing of the view as a link", () => {
  it("is the curve of a sketch, the view numbering its curves by the digits of their ids", () => {
    expect(chainElementOf(sketchEntity(2), world())).toEqual({ geom: line("l2"), closed: false });
    expect(chainElementOf(sketchEntity(1, "f8"), world())).toEqual({ geom: line("l1", "f8"), closed: false });
  });

  it("is a closed curve for a circle, and says nothing about the rest", () => {
    expect(chainElementOf(sketchEntity(9, "f8"), world())).toEqual({ geom: line("c9", "f8"), closed: true });
  });

  it("is an edge of a body by its persistent name, closed when its polyline ends where it starts", () => {
    expect(chainElementOf(edgeEntity(0), world())).toEqual({ geom: edge("f2:lateral:p1"), closed: false });
    expect(chainElementOf(edgeEntity(1), world())).toEqual({ geom: edge("f4:end:c1"), closed: true });
    expect(chainElementOf(edgeEntity(2), world())).toEqual({ geom: edge("f2:start:l1#1"), closed: false });
  });

  it("is nothing for a face, a body, a text, a curve the document has not or a body the view does not show", () => {
    for (const ref of [
      { kind: "body", bodyId: "b1" },
      { kind: "face", bodyId: "b1", faceId: 0 },
      { kind: "vertex", bodyId: "b1", vertexId: 0 },
      { kind: "plane", plane: "xy" },
      sketchEntity(77),
      sketchEntity(5, "f7"),
      sketchEntity(1, "f99"),
      edgeEntity(9),
      edgeEntity(0, "b9"),
    ] as const) {
      expect(chainElementOf(ref, world())).toEqual({ refusal: "notUsable" });
    }
    // The preview of a dialog is not a model the chain can name.
    expect(chainElementOf(edgeEntity(0), world(true))).toEqual({ refusal: "notUsable" });
  });
});

describe("a click on the chain", () => {
  it("adds a link at the end, curves and edges mixed, curves of several sketches", () => {
    const first = chainClick(sketchEntity(1), world(), []);
    expect(first).toEqual({ chain: [line("l1")], change: "added" });
    const second = chainClick(edgeEntity(0), world(), [line("l1")]);
    expect(second).toEqual({ chain: [line("l1"), edge("f2:lateral:p1")], change: "added" });
    const third = chainClick(sketchEntity(1, "f8"), world(), [line("l1"), edge("f2:lateral:p1")]);
    expect(third).toEqual({ chain: [line("l1"), edge("f2:lateral:p1"), line("l1", "f8")], change: "added" });
  });

  it("takes a link out that is chosen already, wherever it stands, and keeps the order of the rest", () => {
    const chain = [line("l1"), line("l2"), line("l3")];
    expect(chainClick(sketchEntity(2), world(), chain)).toEqual({ chain: [line("l1"), line("l3")], change: "removed" });
    expect(chainClick(sketchEntity(1), world(), chain)).toEqual({ chain: [line("l2"), line("l3")], change: "removed" });
  });

  it("keeps a closed curve as a chain of its own: nothing before it, nothing after it, and it can leave again", () => {
    expect(chainClick(sketchEntity(9, "f8"), world(), [])).toEqual({ chain: [line("c9", "f8")], change: "added" });
    expect(chainClick(sketchEntity(9, "f8"), world(), [line("l1")])).toEqual({ refusal: "closedWithOthers" });
    expect(chainClick(edgeEntity(1), world(), [line("l1")])).toEqual({ refusal: "closedWithOthers" });
    expect(chainClick(sketchEntity(1), world(), [line("c9", "f8")])).toEqual({ refusal: "afterClosed" });
    expect(chainClick(edgeEntity(0), world(), [edge("f4:end:c1")])).toEqual({ refusal: "afterClosed" });
    expect(chainClick(sketchEntity(9, "f8"), world(), [line("c9", "f8")])).toEqual({ chain: [], change: "removed" });
  });

  it("refuses what is no link, and does not change the chain it was given", () => {
    const chain = [line("l1")];
    expect(chainClick({ kind: "face", bodyId: "b1", faceId: 0 }, world(), chain)).toEqual({ refusal: "notUsable" });
    expect(chain).toEqual([line("l1")]);
  });
});

describe("the links as stored", () => {
  it("compare by what they name, not by the object", () => {
    expect(sameChainRef(line("l1"), { ...line("l1") })).toBe(true);
    expect(sameChainRef(line("l1"), line("l2"))).toBe(false);
    expect(sameChainRef(line("l1"), line("l1", "f8"))).toBe(false);
    expect(sameChainRef(edge("e1"), edge("e1"))).toBe(true);
    expect(sameChainRef(edge("e1"), edge("e1", "b2"))).toBe(false);
    expect(sameChainRef(line("l1"), edge("l1"))).toBe(false);
  });

  it("keep only curves and edges when a field holds other references", () => {
    const mixed: GeomRef[] = [line("l1"), { kind: "originAxis", axis: "x" }, edge("e1"), { kind: "bodyFace", face: { body: "b1", face: "f2:end" } }];
    expect(chainOf(mixed)).toEqual([line("l1"), edge("e1")]);
    expect(isChainRef(mixed[1]!)).toBe(false);
  });

  it("move and leave in order", () => {
    const chain = [line("l1"), line("l2"), line("l3")];
    expect(chainMove(chain, 0, 2)).toEqual([line("l2"), line("l3"), line("l1")]);
    expect(chainMove(chain, 2, 0)).toEqual([line("l3"), line("l1"), line("l2")]);
    expect(chainMove(chain, 1, 1)).toEqual(chain);
    expect(chainMove(chain, 1, 7)).toEqual(chain);
    expect(chainRemoveAt(chain, 1)).toEqual([line("l1"), line("l3")]);
    expect(chainRemoveAt(chain, 5)).toEqual(chain);
  });

  it("are marked in the view as far as the shown model has them", () => {
    const chain = [line("l2"), edge("f2:start:l1#1"), edge("gone"), line("lx")];
    expect(entityOfChainRef(line("l2"), world().bodies)).toEqual(sketchEntity(2));
    expect(entityOfChainRef(edge("f2:lateral:p1"), world().bodies)).toEqual(edgeEntity(0));
    // A name the body had before the last rebuild still finds the edge (its short name), and a gone edge is not marked.
    expect(entityOfChainRef(edge("f2:start:l1"), world().bodies)).toEqual(edgeEntity(2));
    expect(entitiesOfChain(chain, world().bodies)).toEqual([sketchEntity(2), edgeEntity(2)]);
  });

  it("read as texts with their place in the chain", () => {
    const words = {
      bodyName: (id: string) => `Körper ${id}`,
      stepName: (id: string) => id,
      kindWord: (kind: "vertex" | "edge" | "face") => kind,
      originName: () => "origin",
      sketchName: (sketch: string, element: string) => `${sketch} · ${element}`,
      systemPartName: (step: string, part: string) => `${step}, ${part}`,
    };
    expect(chainTexts([line("l1"), edge("e1")], words)).toEqual(["1 · f1 · l1", "2 · edge · Körper b1"]);
    expect(chainTexts([], words)).toEqual([]);
  });
});

describe("a closed polyline", () => {
  const closed = new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 0]);
  it("ends where it starts", () => {
    expect(polylineIsClosed(closed, 0, 5)).toBe(true);
    expect(polylineIsClosed(closed, 0, 4)).toBe(false);
    expect(polylineIsClosed(new Float32Array([0, 0, 0, 5, 0, 0, 10, 0, 0]), 0, 3)).toBe(false);
    // Fewer than three points are a run, a point repeated is no loop.
    expect(polylineIsClosed(new Float32Array([0, 0, 0, 0, 0, 0]), 0, 2)).toBe(false);
    expect(polylineIsClosed(new Float32Array([2, 2, 2, 2, 2, 2, 2, 2, 2]), 0, 3)).toBe(false);
  });
});
