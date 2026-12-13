// What a selection set stores for the selection of the 3D view, what selecting it brings back, and what it says about things that are gone (E152).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument, SelectionSet, SketchFeature } from "../../../app/src/document/types.ts";
import { countText, memberOfRow, membersOfSelection, resolveSet, sameSelection, setOfSelection, wholeBodiesOf, type ViewNamedBody } from "../../../app/src/screens/main/selection-set-model.ts";
import { selectionSetRows } from "../../../app/src/screens/main/tree-model.ts";
import { modelKey } from "../../../app/src/model/model-sync.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";

const bodies: ViewNamedBody[] = [
  {
    id: "b1",
    faces: [{ name: "f0", refName: "top" }, { name: "f1" }],
    edges: [{ name: "e0", refName: "rim" }],
    vertices: [{ name: "v0" }],
  },
  { id: "b2", faces: [{ name: "f0" }], edges: [], preview: true },
];

const doc = (): HalfCubeDocument => ({
  ...createEmptyDocument({ rootName: "Teil", documentId: "d1" }),
  components: [
    { id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }] },
    { id: "c2", name: "Halter", bodies: [{ id: "b3", name: "C", createdBy: "f2", visible: true }] },
  ],
});

describe("membersOfSelection", () => {
  it("stores bodies, components, and faces, edges and corners by their persistent names", () => {
    const selection: EntityRef[] = [
      { kind: "body", bodyId: "b1" },
      { kind: "component", componentId: "c2" },
      { kind: "face", bodyId: "b1", faceId: 0 },
      { kind: "face", bodyId: "b1", faceId: 1 },
      { kind: "edge", bodyId: "b1", edgeId: 0 },
      { kind: "vertex", bodyId: "b1", vertexId: 0 },
    ];
    expect(membersOfSelection(selection, bodies)).toEqual({
      members: [
        { kind: "body", body: "b1" },
        { kind: "component", component: "c2" },
        { kind: "face", body: "b1", face: "top" },
        { kind: "face", body: "b1", face: "f1" },
        { kind: "edge", body: "b1", edge: "rim" },
        { kind: "vertex", body: "b1", vertex: "v0" },
      ],
      skipped: 0,
    });
  });

  it("stores a sketch once for any of its curves, points or areas", () => {
    const selection: EntityRef[] = [
      { kind: "sketch", sketchId: "s1", entityId: 3 },
      { kind: "sketchPoint", sketchId: "s1", pointId: "p2" },
      { kind: "profile", sketchId: "s1", regionId: "r1" },
    ];
    expect(membersOfSelection(selection, bodies).members).toEqual([{ kind: "sketch", sketch: "s1" }]);
  });

  it("counts what a set cannot hold: planes, construction geometry, a preview body and unknown parts", () => {
    const selection: EntityRef[] = [
      { kind: "plane", plane: "xy" },
      { kind: "construction", stepId: "cp1" },
      { kind: "face", bodyId: "b2", faceId: 0 },
      { kind: "face", bodyId: "b1", faceId: 9 },
      { kind: "body", bodyId: "b1" },
    ];
    expect(membersOfSelection(selection, bodies)).toEqual({ members: [{ kind: "body", body: "b1" }], skipped: 4 });
  });

  it("lets the selected body, component or sketch row stand in for an empty selection, and nothing else", () => {
    expect(membersOfSelection([], bodies, { kind: "body", bodyId: "b1" }).members).toEqual([{ kind: "body", body: "b1" }]);
    expect(membersOfSelection([], bodies, { kind: "component", componentId: "root" }).members).toEqual([{ kind: "component", component: "root" }]);
    expect(membersOfSelection([], bodies, { kind: "sketch", featureId: "s1" }).members).toEqual([{ kind: "sketch", sketch: "s1" }]);
    expect(membersOfSelection([], bodies, { kind: "plane" }).members).toEqual([]);
    expect(memberOfRow(undefined)).toBeNull();
    // A selection that held only things a set cannot keep does not fall back to the row.
    expect(membersOfSelection([{ kind: "plane", plane: "xy" }], bodies, { kind: "body", bodyId: "b1" })).toEqual({ members: [], skipped: 1 });
  });
});

describe("resolveSet and the marked set", () => {
  const set = (members: SelectionSet["members"]): SelectionSet => ({ id: "w1", name: "Satz", members });

  it("turns what exists into the selection of the view and lists what is gone, without changing the set", () => {
    const s = set([
      { kind: "body", body: "b1" },
      { kind: "body", body: "gone" },
      { kind: "component", component: "c2" },
      { kind: "face", body: "b1", face: "top" },
      { kind: "face", body: "b1", face: "vanished" },
      { kind: "edge", body: "b1", edge: "rim" },
      { kind: "vertex", body: "b1", vertex: "v0" },
      { kind: "sketch", sketch: "nowhere" },
    ]);
    const r = resolveSet(s, doc(), bodies);
    expect(r.refs).toEqual([
      { kind: "body", bodyId: "b1" },
      { kind: "component", componentId: "c2" },
      { kind: "face", bodyId: "b1", faceId: 0 },
      { kind: "edge", bodyId: "b1", edgeId: 0 },
      { kind: "vertex", bodyId: "b1", vertexId: 0 },
    ]);
    expect(r.missing).toEqual([{ kind: "body", body: "gone" }, { kind: "face", body: "b1", face: "vanished" }, { kind: "sketch", sketch: "nowhere" }]);
    expect(countText(s, r.missing.length)).toBe("5/8");
    expect(countText(set([{ kind: "body", body: "b1" }]), 0)).toBe("1");
  });

  it("selects every curve of a stored sketch", () => {
    const sketch = { id: "s1", type: "sketch", name: "Skizze", visible: true, sketch: { points: [], lines: [{ id: "l3" }, { id: "l4" }], circles: [{ id: "c7" }], arcs: [], ellipses: [], splines: [], conics: [], texts: [] } } as unknown as SketchFeature;
    const d: HalfCubeDocument = { ...doc(), timeline: [sketch] };
    const r = resolveSet(set([{ kind: "sketch", sketch: "s1" }]), d, bodies);
    expect(r.refs.map((x) => (x.kind === "sketch" ? x.entityId : -1)).sort((a, b) => a - b)).toEqual([3, 4, 7]);
    expect(r.missing).toEqual([]);
  });

  it("does not let a set with something missing be the marked one, and finds the one that equals the selection", () => {
    const d: HalfCubeDocument = { ...doc(), selectionSets: [set([{ kind: "body", body: "b1" }, { kind: "body", body: "gone" }]), { id: "w2", name: "Zwei", members: [{ kind: "component", component: "c2" }] }] };
    expect(setOfSelection(d, bodies, [{ kind: "body", bodyId: "b1" }])).toBeNull();
    expect(setOfSelection(d, bodies, [{ kind: "component", componentId: "c2" }])).toBe("w2");
    expect(setOfSelection(d, bodies, [])).toBeNull();
    expect(sameSelection([{ kind: "body", bodyId: "a" }, { kind: "body", bodyId: "b" }], [{ kind: "body", bodyId: "b" }, { kind: "body", bodyId: "a" }])).toBe(true);
    expect(sameSelection([{ kind: "body", bodyId: "a" }], [{ kind: "body", bodyId: "b" }])).toBe(false);
  });

  it("names the whole bodies and components that Hide may act on", () => {
    const s = set([{ kind: "body", body: "b1" }, { kind: "body", body: "gone" }, { kind: "component", component: "c2" }, { kind: "face", body: "b1", face: "top" }, { kind: "sketch", sketch: "s1" }]);
    expect(wholeBodiesOf(s, doc())).toEqual({ bodies: ["b1"], components: ["c2"] });
    expect(wholeBodiesOf(set([{ kind: "face", body: "b1", face: "top" }]), doc())).toEqual({ bodies: [], components: [] });
  });
});

describe("the sets are display only for the model", () => {
  it("a change of the sets alone does not change the checksum of what the engine reads", () => {
    const before = doc();
    const after: HalfCubeDocument = { ...before, selectionSets: [{ id: "w1", name: "Satz", members: [{ kind: "body", body: "b1" }] }], nextId: before.nextId + 1 };
    expect(modelKey(before)).toBe(modelKey(after));
  });
});

describe("the rows of the folder", () => {
  const text = { sets: "Auswahlsätze", newSet: "Neuer Auswahlsatz" };
  const sets: SelectionSet[] = [{ id: "w1", name: "A", members: [{ kind: "body", body: "b1" }] }, { id: "w2", name: "B", members: [{ kind: "body", body: "b1" }, { kind: "body", body: "b2" }] }];

  it("is one row when closed and the sets in the order they were made when open", () => {
    expect(selectionSetRows(sets, false, text, false).map((r) => r.id)).toEqual(["selectionSets"]);
    const open = selectionSetRows(sets, true, text, false);
    expect(open.map((r) => r.id)).toEqual(["selectionSets", "set:w1", "set:w2"]);
    expect(open.map((r) => r.count)).toEqual([2, 1, 2]);
    expect(open[1]).toMatchObject({ kind: "selectionSet", setId: "w1", label: "A", depth: 1 });
  });

  it("puts the row of a set that is being made at the end and gives it no set", () => {
    const rows = selectionSetRows(sets, true, text, true);
    expect(rows.at(-1)).toMatchObject({ id: "set:new", kind: "selectionSet", label: "Neuer Auswahlsatz" });
    expect(rows.at(-1)!.setId).toBeUndefined();
    expect(selectionSetRows([], true, text, false)).toHaveLength(1);
  });
});
