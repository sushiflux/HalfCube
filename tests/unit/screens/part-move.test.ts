// Choosing and moving parts in the 3D view: which part a click is about, what is selected for it, the handles of the chosen parts, where each part goes for a motion,
// the rows of a lone body and of one isolated place, and that the command moves several places as one undo step.
import { describe, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { isolationOf, isolationTargetOfRow, rowPale } from "../../../app/src/screens/main/isolation-model.ts";
import { gripsOf, handlesOf, liveParts, movedParts } from "../../../app/src/screens/main/part-move-model.ts";
import { partOfRef, partsOfRefs, refsOfPart } from "../../../app/src/screens/main/part-pick.ts";
import { scenePlaces } from "../../../app/src/screens/main/scene-places.ts";
import { buildTree, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { documentRefOf, pathOfRef, sceneRefOf } from "../../../app/src/viewport/scene-id.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

// h1 "Halter" (h2 lies in its space) at i1 and, inside h3 "Baugruppe", at i2 (held); h3 at i3 and i4; h4 "Deckel" without a place of its own.
const base = occurrenceBase();
const body = (id: string, path: string) => sceneRefOf({ kind: "face", bodyId: id, faceId: 0 }, path);
const top = { component: "root", path: "" };
const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } };
const boxOf = () => box;

describe("which part a click is about", () => {
  it("is the part directly in the active component, at the place that was hit", () => {
    expect(partOfRef(base, body("b2", "i3/i2"), top)).toEqual({ kind: "part", part: { component: "h3", path: "i3" } });
    expect(partOfRef(base, body("b2", "i3/i2"), { component: "h3", path: "i3" })).toEqual({ kind: "part", part: { component: "h1", path: "i3/i2" } });
    expect(partOfRef(base, body("b4", ""), top)).toEqual({ kind: "part", part: { component: "h4", path: "" } });
  });

  it("is none for what lies in the active component itself, and pale for what lies outside it", () => {
    expect(partOfRef(base, body("b5", ""), top)).toBeNull();
    expect(partOfRef(base, body("b2", "i4/i2"), { component: "h3", path: "i3" })?.kind).toBe("pale");
    expect(partOfRef(base, sceneRefOf({ kind: "sketch", featureId: "f1" } as never, ""), top)).toBeNull();
  });

  it("selects every component with bodies in the part, at its place; a selection with anything else is no part", () => {
    const refs = refsOfPart(base, { component: "h3", path: "i3" });
    expect(refs.map((r) => [documentRefOf(r), pathOfRef(r)])).toEqual([
      [{ kind: "component", componentId: "h1" }, "i3/i2"],
      [{ kind: "component", componentId: "h2" }, "i3/i2"],
    ]);
    expect(partsOfRefs(base, [...refs, body("b4", "")], top)).toEqual([{ component: "h3", path: "i3" }, { component: "h4", path: "" }]);
    expect(partsOfRefs(base, [...refs, body("b5", "")], top)).toEqual([]);
  });
});

describe("the handles of the chosen parts", () => {
  const places = scenePlaces(base);

  it("sit in the middle of their box; a held part has none, and one place is moved once", () => {
    const grips = gripsOf(base, [{ component: "h1", path: "i1" }, { component: "h1", path: "i1" }], places, boxOf)!;
    expect(grips.parts).toHaveLength(1);
    expect(grips.pivot).toEqual([5, 5, 5]);
    expect(handlesOf(grips, null)).toMatchObject({ start: [5, 5, 5], offset: [0, 0, 0], dimension: null, calm: true });
    expect(gripsOf(base, [{ component: "h1", path: "i3/i2" }], scenePlaces(base), boxOf)).toBeNull();
  });

  it("move a part along an axis or turn it about the pivot, in the space it lies in", () => {
    const grips = gripsOf(base, [{ component: "h1", path: "i1" }], places, boxOf)!;
    const [moved] = movedParts(grips, { kind: "move", axis: 0, offset: [3, 0, 0] });
    expect(moved).toMatchObject({ occurrence: "i1", component: "h1" });
    expect(moved!.placement.move.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([3, 0, 0]);
    const [turned] = movedParts(grips, { kind: "turn", axis: 2, degrees: 90 });
    expect(turned!.placement.move.map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([10, 0, 0]);
    expect(turned!.placement.turn[2]).toBeCloseTo(Math.SQRT1_2, 9);
    // While it moves, the view draws it at its new place and nothing else.
    expect([...liveParts(base, grips, { kind: "move", axis: 0, offset: [3, 0, 0] }, places).places.keys()]).toEqual(["i1"]);
  });

  it("give a part without a place of its own its motion, drawn by its bodies", () => {
    const grips = gripsOf(base, [{ component: "h4", path: "" }], places, boxOf)!;
    expect(grips.parts[0]).toMatchObject({ occurrence: null, component: "h4" });
    const live = liveParts(base, grips, { kind: "move", axis: 1, offset: [0, 4, 0] }, places);
    expect([...live.bodies.keys()]).toEqual(["b4"]);
    expect(live.bodies.get("b4" as never)!.move).toEqual([0, 4, 0]);
  });
});

describe("the command that places parts", () => {
  it("moves several places in one undo step, gives a part without a place one, and leaves a held one where it is", async () => {
    const s = setup();
    s.store.load(base);
    const depth = undoDepth(s.store);
    const turn = { x: 0, y: 0, z: 0, w: 1 };
    const result = okResult<{ changed: boolean; occurrences: string[] }>(
      await s.commands.run("occurrence.place", { parts: [{ occurrence: "i1", move: { x: 5, y: 0, z: 0 }, turn }, { component: "h4", move: { x: 0, y: 7, z: 0 } }, { occurrence: "i2", move: { x: 1, y: 1, z: 1 } }] }),
    );
    expect(undoDepth(s.store)).toBe(depth + 1);
    const doc = s.store.getSnapshot();
    const at = (id: string) => doc.occurrences!.find((o) => o.id === id)!;
    expect(at("i1").place?.move).toEqual({ x: 5, y: 0, z: 0 });
    expect(at(result.occurrences[1]!)).toMatchObject({ component: "h4", place: { move: { x: 0, y: 7, z: 0 } } });
    expect(at("i2").place).toEqual(base.occurrences!.find((o) => o.id === "i2")!.place);
    s.store.undo();
    expect(s.store.getSnapshot().occurrences).toEqual(base.occurrences);
  });
});

describe("the rows", () => {
  const text: TreeText = { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper", construction: "Konstruktion" };
  const doc: HalfCubeDocument = { ...base, occurrences: base.occurrences!.map(({ hidden: _h, ...o }) => o) };
  const rows = (...open: string[]) => buildTree({ doc, steps: [], expanded: new Set(["component:root", ...open]), text });

  it("of the only body of a part keep no room for a dot beside the folders", () => {
    const lone = rows("component:h4").find((r) => r.bodyId === "b4")!;
    expect(lone.alone).toBe(true);
    const two: HalfCubeDocument = { ...doc, components: doc.components.map((c) => (c.id === "h4" ? { ...c, bodies: [...c.bodies, { ...c.bodies[0]!, id: "b9", name: "Zweiter" }] } : c)) };
    const among = buildTree({ doc: two, steps: [], expanded: new Set(["component:root", "component:h4", "folder:bodies:h4"]), text }).filter((r) => r.kind === "body" && r.bodyId !== "b5");
    expect(among.length).toBeGreaterThan(0);
    expect(among.every((r) => r.alone === undefined)).toBe(true);
  });

  it("of one of equal parts isolate that place, and the rows of the others are pale then", () => {
    const open = rows("places:h3", "component:h3@i3", "component:h3@i4");
    const third = open.find((r) => r.id === "component:h3@i3")!;
    const target = isolationTargetOfRow(third);
    expect(target).toEqual({ kind: "component", id: "h3", at: "i3" });
    const isolation = isolationOf(doc, target!)!;
    expect(isolation.label).toBe("Baugruppe:1");
    expect(rowPale(isolation, open.find((r) => r.id === "component:h3@i4")!, doc)).toBe(true);
    expect(rowPale(isolation, third, doc)).toBe(false);
  });
});
