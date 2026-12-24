// The exploded view of a document: which parts and bodies are taken apart and what lies in what, a document without components, what a drag stores for turned
// places and for components without a place of their own, and the choice of one level.
import { describe, expect, it } from "vitest";
import { draggedOffsets, explodedPlacements, explodeSceneOf, handOffsetOf, sceneDisplacements, type ExplodeDepth } from "../../../app/src/assembly/explode-scene.ts";
import { withExplodeChange } from "../../../app/src/document/explode-offsets.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { length, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { nightstand } from "../../e2e/support/manual-device.ts";

// h1 "Halter" (h2 lies in its space) at i1 and, inside h3 "Baugruppe", at i2 (turned a quarter about Z, held); h3 at i3 and i4; h4 "Deckel" without a place of its own; b5 at the top.
const base = occurrenceBase();
const top = { component: "root", path: "" };
const cube = (at: number, size = 10) => ({ min: { x: at, y: 0, z: 0 }, max: { x: at + size, y: size, z: size } });
const BOXES: Record<string, ReturnType<typeof cube>> = { b1: cube(0), b2: cube(20), b4: cube(-40), b5: cube(60) };
const sceneOf = (doc: HalfCubeDocument, over: { active?: typeof top; depth?: ExplodeDepth; boxOf?: (id: string) => ReturnType<typeof cube> | undefined } = {}) =>
  explodeSceneOf({ doc, places: scenePlaces(doc), active: over.active ?? top, boxOf: over.boxOf ?? ((id) => BOXES[id]), frames: new Map(), depth: over.depth ?? "all" });
const expectNear = (a: Vec3, b: Vec3): void => expect(length(sub(a, b))).toBeLessThan(1e-9);
const parents = (scene: ReturnType<typeof sceneOf>) => Object.fromEntries(scene.plan.entries.map((e) => [e.id, e.parent]));

describe("what is taken apart", () => {
  it("is every part and every body at every place, each inside the part it lies in", () => {
    const scene = sceneOf(base);
    expect(scene.bodies.map((b) => b.id as unknown as string).sort()).toEqual(["b1@i1", "b1@i3/i2", "b1@i4/i2", "b2@i1", "b2@i3/i2", "b2@i4/i2", "b4", "b5"]);
    expect(parents(scene)).toMatchObject({ i1: null, i3: null, i4: null, h4: null, b5: null, "i3/i2": "i3", "b1@i3/i2": "i3/i2", "h2@i1": "i1", "b2@i1": "h2@i1", b4: "h4" });
    expect(scene.nodes.get("i3/i2")).toMatchObject({ kind: "part", component: "h1", fixed: true });
    expect(scene.levels).toBe(true);
  });

  it("starts at the active component and leaves out bodies that are not built", () => {
    const scene = sceneOf(base, { active: { component: "h1", path: "i1" }, boxOf: (id) => (id === "b2" ? undefined : BOXES[id]) });
    expect([...scene.nodes.keys()]).toEqual(["b1@i1"]);
    expect(scene.levels).toBe(false);
  });

  it("is each body of a document without components", () => {
    const doc = { ...base, components: [{ ...base.components[0]!, bodies: ["b1", "b2", "b5"].map((id) => ({ ...base.components[0]!.bodies[0]!, id })) }], occurrences: undefined } as unknown as HalfCubeDocument;
    const scene = sceneOf(doc);
    expect(scene.levels).toBe(false);
    const by = sceneDisplacements(scene, 1);
    expect(by.size).toBe(3);
    expect(by.get("b1")![0]).toBeLessThan(0);
    expect(by.get("b5")![0]).toBeGreaterThan(0);
    // Nothing moves at 0, so nothing is told to be somewhere else.
    expect(explodedPlacements(scene, sceneDisplacements(scene, 0)).size).toBe(0);
    const placed = explodedPlacements(scene, by);
    expect(placed.get("b1" as never)!.move[0]).toBe(by.get("b1")![0]);
  });

  it("moves whole parts with one level: every body goes with the topmost part it lies in", () => {
    const scene = sceneOf(base, { depth: "one" });
    expect([...scene.nodes.keys()].sort()).toEqual(["b5", "h4", "i1", "i3", "i4"]);
    expect(scene.levels).toBe(true);
    expect(scene.bodies.find((b) => (b.id as unknown as string) === "b2@i3/i2")!.node).toBe("i3");
  });

  it("takes apart all 15 bodies of the bedside cabinet, 7 of them in the held carcass", () => {
    const doc = nightstand("en");
    const scene = sceneOf(doc, { boxOf: () => cube(0) });
    expect(scene.bodies).toHaveLength(15);
    const entries = parents(scene);
    expect(Object.values(entries).filter((p) => p === "k1")).toHaveLength(7);
    expect(Object.values(entries).filter((p) => p === "s1")).toHaveLength(6);
  });
});

describe("what a drag stores", () => {
  const places = scenePlaces(base);
  const node = (id: string) => sceneOf(base).nodes.get(id)!;
  const by: Vec3 = [10, 0, 0];

  it("is an offset of the place, in the coordinates of what it lies in, and reads back as the same way in the view", () => {
    const change = draggedOffsets(base, places, node("i1"), by)!;
    expect([...change.occurrences!]).toEqual([["i1", { x: 10, y: 0, z: 0 }]]);
    const doc = withExplodeChange(base, change);
    expectNear(handOffsetOf(doc, scenePlaces(doc), node("i1")), by);
    // Dragged on, it adds up.
    expect(draggedOffsets(doc, places, node("i1"), by)!.occurrences!.get("i1")).toEqual({ x: 20, y: 0, z: 0 });
  });

  it("is turned back for a body in a turned part, without rounding noise, and moves the body the way it was dragged", () => {
    const change = draggedOffsets(base, places, node("b1@i3/i2"), by)!;
    const doc = withExplodeChange(base, change);
    expect(doc.components.find((c) => c.id === "h1")!.bodies[0]!.explode).toEqual({ x: 0, y: -10, z: 0 });
    expectNear(handOffsetOf(doc, scenePlaces(doc), node("b1@i3/i2")), by);
    const before = sceneDisplacements(sceneOf(base), 1).get("b1@i3/i2")!;
    expectNear(sub(sceneDisplacements(sceneOf(doc), 1).get("b1@i3/i2")!, before), by);
    expectNear(sub(sceneDisplacements(sceneOf(doc), 0.5).get("b1@i3/i2")!, sceneDisplacements(sceneOf(base), 0.5).get("b1@i3/i2")!), [5, 0, 0]);
  });

  it("goes to each thing in a component without a place of its own; a held part takes none", () => {
    const change = draggedOffsets(base, places, node("h4"), by)!;
    expect([...change.bodies!.keys()]).toEqual(["b4"]);
    expectNear(handOffsetOf(base, places, node("h4")), [0, 0, 0]);
    expect(draggedOffsets(base, places, node("i3/i2"), by)).toBeNull();
  });

  it("changes neither the places nor the model of the document it is given", () => {
    const copy = structuredClone(base);
    const doc = withExplodeChange(base, draggedOffsets(base, places, node("i1"), by)!);
    expect(base).toEqual(copy);
    expect(doc.occurrences!.map((o) => ({ ...o, explode: undefined }))).toEqual(base.occurrences!.map((o) => ({ ...o, explode: undefined })));
    expect(doc.timeline).toBe(base.timeline);
  });
});
