// Parts that are put in several times, edited through the functions the commands and menus call: each is one undo step, refuses with a reason and leaves a document
// the store accepts.
import { beforeEach, describe, expect, it } from "vitest";
import { componentOf, parentOf } from "../../../app/src/document/components.ts";
import { closednessOf, occurrencesOf, occurrencesOfComponent, placementOf, placesByComponent } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { isWhole } from "../../../app/src/document/text.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { componentFromGroup, moveBodies, setComponentParent, createComponent } from "../../../app/src/model/component-edit.ts";
import { canPutBack, copyIndependent, holdPlace, makeIndependent, movePlace, moveNeeds, placeAgain, placeNames, placeTogether, putBack, removePlace, renamePlace, showPlaces } from "../../../app/src/model/occurrence-edit.ts";
import { MAX_NAME_LENGTH } from "../../../app/src/model/timeline-edit.ts";
import { contentOf } from "../../../app/src/model/part-copy.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const box = (id: string, component: string, body: string, more: object = {}) => ({
  id, type: "box", name: id, component, plane: { kind: "originPlane", plane: "xy" }, center: { x: 0, y: 0 }, width: { value: 10, unit: "mm" }, depth: { value: 20, unit: "mm" }, height: { value: 5, unit: "mm" }, operation: "newBody", body, ...more,
});
/** h4 "Deckel" and h5 "Stift" are tied by f9, which adds to the body of h4; root has its own body. */
function tied(): HalfCubeDocument {
  const doc = occurrenceBase();
  return {
    ...doc,
    components: [...doc.components, { id: "h5", name: "Stift", bodies: [] }],
    timeline: [...doc.timeline, { id: "f9", type: "extrude", name: "Extrusion9", component: "h5", face: { body: "b4", face: "f4:end" }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation: "join", body: "b4" }],
  } as unknown as HalfCubeDocument;
}

let store: DocumentStore;
let before: HalfCubeDocument;
const open = (doc: HalfCubeDocument): void => {
  store = new DocumentStore(doc);
  before = store.getSnapshot();
};
const now = (): HalfCubeDocument => store.getSnapshot();
/** One undo takes back all of it. */
const oneStep = (): void => {
  expect(store.canUndo).toBe(true);
  store.undo();
  expect(store.canUndo).toBe(false);
  expect(now()).toEqual(before);
};
beforeEach(() => open(occurrenceBase()));

describe("the same part once more", () => {
  it("is one undo step, and the steps and bodies stay the ones there were", () => {
    const result = placeAgain(store, { component: "h1", in: "root", placement: { move: [50, 0, 0], turn: [0, 0, 0, 1] } });
    expect(result).toMatchObject({ ok: true, component: "h1", count: 3 });
    expect(now().timeline).toEqual(before.timeline);
    expect(now().components).toEqual(before.components);
    expect(placementOf(occurrencesOf(now()).at(-1)!)).toMatchObject({ move: [50, 0, 0] });
    oneStep();
  });

  it("gives a part without a place of its own one where it is, so there are two", () => {
    expect(placeAgain(store, { component: "h4", in: "root", placement: { move: [5, 0, 0], turn: [0, 0, 0, 1] } })).toMatchObject({ ok: true, count: 2 });
    expect(occurrencesOfComponent(now(), "h4").map((o) => placementOf(o).move)).toEqual([[0, 0, 0], [5, 0, 0]]);
    oneStep();
  });

  it("refuses one that is built together with another, and one in itself, without a trace", () => {
    open(tied());
    expect(placeAgain(store, { component: "h5", in: "root" })).toMatchObject({ ok: false, refusal: { reason: "not_closed" } });
    expect(placeAgain(store, { component: "h3", in: "h1" })).toMatchObject({ ok: false, refusal: { reason: "circle" } });
    expect(store.canUndo).toBe(false);
  });
});

describe("the names", () => {
  it("are cut by whole characters when a copy gets one that is too long", () => {
    // The last place a name has is the first half of the emoji.
    const long = `${"a".repeat(MAX_NAME_LENGTH - 1)}\u{1f600}`;
    open({ ...occurrenceBase(), components: occurrenceBase().components.map((c) => (c.id === "h1" ? { ...c, name: "a".repeat(MAX_NAME_LENGTH - 2) + "\u{1f600}" } : c)) });
    const made = [copyIndependent(store, { component: "h1", in: "root", name: long }), makeIndependent(store, "i2", () => long)];
    for (const r of made) expect(r).toMatchObject({ ok: true });
    for (const c of now().components) {
      expect(c.name.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
      expect(isWhole(c.name)).toBe(true);
      expect(c.name).not.toContain("\ufffd");
    }
  });

  it("have a number only from two places on, and a name of their own wins", () => {
    expect(Object.fromEntries(placeNames(now()))).toEqual({ i1: "Halter:1", i2: "Links", i3: "Baugruppe:1", i4: "Baugruppe:2" });
    expect(removePlace(store, "i4")).toMatchObject({ ok: true });
    expect(placeNames(now()).get("i3")).toBe("Baugruppe");
  });

  it("can be given and taken back; one that is taken beside it, too long or with a line break is refused", () => {
    expect(renamePlace(store, "i3", "  Vorne ")).toMatchObject({ ok: true, changed: true, name: "Vorne" });
    expect(renamePlace(store, "i4", "vorne")).toMatchObject({ ok: false, refusal: { reason: "name", error: "duplicate" } });
    expect(renamePlace(store, "i4", "x".repeat(65))).toMatchObject({ ok: false, refusal: { error: "tooLong" } });
    expect(renamePlace(store, "i4", "a\nb")).toMatchObject({ ok: false, refusal: { error: "control" } });
    expect(renamePlace(store, "i3", "")).toMatchObject({ ok: true, name: "Baugruppe:1" });
    expect(occurrencesOf(now()).find((o) => o.id === "i3")).not.toHaveProperty("name");
    // Typing the number it has anyway stores nothing.
    expect(renamePlace(store, "i3", "Baugruppe:1")).toMatchObject({ ok: true, changed: false });
  });
});

describe("an independent copy", () => {
  it("has its own steps and bodies, everything in it included, and the original stays", () => {
    const result = copyIndependent(store, { component: "h3", in: "root", name: "Baugruppe Kopie", placement: { move: [0, 70, 0], turn: [0, 0, 0, 1] } });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const copied = contentOf(now(), result.component);
    expect(copied.size).toBe(3);
    for (const id of copied) expect(componentOf(before, id)).toBeUndefined();
    const steps = now().timeline.filter((f) => copied.has(f.component));
    expect(steps).toHaveLength(2);
    expect(now().timeline.slice(0, 4)).toEqual(before.timeline);
    expect(new Set(now().timeline.map((f) => f.name)).size).toBe(6);
    expect(placesByComponent(now()).get(result.component)).toHaveLength(1);
    // The place in it came along with its name and its hold.
    expect(occurrencesOf(now()).find((o) => o.in === result.component)).toMatchObject({ name: "Links", fixed: true });
    expect(result.name).toBe("Baugruppe Kopie");
    oneStep();
  });

  it("works for a part that has no place of its own, which stays without one", () => {
    const result = copyIndependent(store, { component: "h4", in: "root", name: "Deckel Kopie" });
    expect(result).toMatchObject({ ok: true });
    expect(occurrencesOfComponent(now(), "h4")).toEqual([]);
    const again = copyIndependent(store, { component: "h4", in: "root", name: "Deckel Kopie" });
    expect(again).toMatchObject({ ok: true, name: "Deckel Kopie 2" });
  });

  it("gives the dimensions of the copy new numbers and leaves formulas with a value from outside on that one", () => {
    const sketch = (id: string, component: string, n: number, expression?: string) => ({
      id, type: "sketch", name: id, component, visible: true, plane: { kind: "originPlane", plane: "xy" },
      sketch: { points: [{ id: `p${n}1`, x: 0, y: 0 }, { id: `p${n}2`, x: 10, y: 0 }], lines: [{ id: `l${n}3`, p1: `p${n}1`, p2: `p${n}2`, construction: false }], circles: [], constraints: [{ id: `d${n}4`, kind: "distance", refs: [`l${n}3`], driving: true, label: { x: 0, y: 5 }, value: { value: 10, unit: "mm", ...(expression ? { expression } : {}) }, number: n }] },
    });
    const doc = { ...occurrenceBase(), nextParameter: 9, parameters: [{ id: "q700", name: "Breite", value: { value: 10, unit: "mm" } }] } as unknown as HalfCubeDocument;
    open({ ...doc, timeline: [...doc.timeline, sketch("f71", "root", 3), sketch("f72", "h4", 4, "d3 + Breite - 10"), sketch("f73", "h4", 5, "d4")] } as unknown as HalfCubeDocument);
    const result = copyIndependent(store, { component: "h4", in: "root", name: "Deckel Kopie" });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const numbers = now().timeline.filter((f) => f.component === result.component).flatMap((f) => (f.type === "sketch" ? f.sketch.constraints : []) as { number?: number; value?: { expression?: string } }[]);
    expect(numbers.map((c) => [c.number, c.value?.expression])).toEqual([[9, "d3 + Breite - 10"], [10, "d9"]]);
    expect(now().nextParameter).toBe(11);
    expect(now().parameters).toEqual(before.parameters);
  });

  it("brings the steps behind the rollback marker in switched off", () => {
    open({ ...occurrenceBase(), rollbackBefore: "f2" });
    const result = copyIndependent(store, { component: "h1", in: "root", name: "Halter Kopie" });
    if (!result.ok) throw new Error(JSON.stringify(result));
    const inside = contentOf(now(), result.component);
    expect(now().timeline.filter((f) => inside.has(f.component)).map((f) => f.suppressed ?? false)).toEqual([false, true]);
    expect(now().timeline.findIndex((f) => f.id === "f2")).toBe(3);
  });

  it("makes one place independent where it is, and the others stay together; one that is alone is independent already", () => {
    expect(makeIndependent(store, "i2", (n) => `${n} Kopie`)).toMatchObject({ ok: true, occurrence: "i2", name: "Halter Kopie" });
    expect(occurrencesOfComponent(now(), "h1").map((o) => o.id)).toEqual(["i1"]);
    const { component, ...rest } = occurrencesOf(now()).find((o) => o.id === "i2")!;
    const { component: _old, ...old } = occurrencesOf(before).find((o) => o.id === "i2")!;
    expect(rest).toEqual(old);
    expect(component).not.toBe("h1");
    expect(makeIndependent(store, "i1", (n) => n)).toEqual({ ok: false, refusal: { reason: "only_place", component: "h1" } });
    oneStep();
  });
});

describe("one place", () => {
  it("is held and let go; a held one does not move", () => {
    expect(movePlace(store, "i2", { move: [1, 2, 3], turn: [0, 0, 0, 1] })).toEqual({ ok: true, changed: false });
    expect(holdPlace(store, "i2", false)).toEqual({ ok: true, changed: true });
    expect(holdPlace(store, "i2", false)).toEqual({ ok: true, changed: false });
    expect(movePlace(store, "i2", { move: [1, 2, 3], turn: [0, 0, 0, 1] })).toEqual({ ok: true, changed: true });
  });

  it("is hidden and shown alone; showing one of a part that is hidden itself shows just that one", () => {
    expect(showPlaces(store, ["i3"], false)).toEqual({ ok: true, changed: true });
    expect(occurrencesOf(now()).filter((o) => o.hidden).map((o) => o.id)).toEqual(["i3", "i4"]);
    open({ ...occurrenceBase(), components: occurrenceBase().components.map((c) => (c.id === "h1" ? { ...c, hidden: true } : c)) });
    expect(showPlaces(store, ["i2"], true)).toEqual({ ok: true, changed: true });
    expect(componentOf(now(), "h1")).not.toHaveProperty("hidden");
    expect(occurrencesOfComponent(now(), "h1").map((o) => o.hidden ?? false)).toEqual([true, false]);
    oneStep();
  });

  it("is deleted alone; the last one is refused", () => {
    expect(removePlace(store, "i1")).toEqual({ ok: true, changed: true });
    expect(removePlace(store, "i2")).toEqual({ ok: false, refusal: { reason: "last", component: "h1" } });
    oneStep();
  });

  it("goes back into what is around it only when it is alone and was not moved", () => {
    expect(canPutBack(now(), "h1")).toBe(false);
    expect(putBack(store, "h1")).toMatchObject({ ok: false, refusal: { reason: "not_back", occurrences: 2 } });
    removePlace(store, "i2");
    expect(canPutBack(now(), "h1")).toBe(true);
    expect(putBack(store, "h1")).toEqual({ ok: true, changed: true });
    expect(occurrencesOfComponent(now(), "h1")).toEqual([]);
  });
});

describe("parts that are built together", () => {
  it("are named with the steps that hold them, and one that is free needs nothing", () => {
    open(tied());
    expect(moveNeeds(now(), "h5")).toMatchObject({ kind: "together", parts: ["h4", "h5"], closedness: { holding: [{ step: "f9", components: ["h4"] }] } });
    expect(moveNeeds(now(), "h1", "i2")).toEqual({ kind: "ready", occurrence: "i2" });
    open(occurrenceBase());
    expect(moveNeeds(now(), "h4")).toEqual({ kind: "own", component: "h4" });
    expect(moveNeeds(now(), "root")).toMatchObject({ kind: "refused", refusal: { reason: "root" } });
  });

  it("go into one new component with a place of its own, in one undo step, and nothing moves", () => {
    open(tied());
    const result = placeTogether(store, "h5", (parts) => parts.join(" und "));
    if (!result.ok) throw new Error(JSON.stringify(result));
    expect(result).toMatchObject({ created: true, name: "Deckel und Stift" });
    for (const id of ["h4", "h5"]) expect(parentOf(now(), componentOf(now(), id)!)).toBe(result.component);
    expect(closednessOf(now(), result.component)).toMatchObject({ closed: true });
    expect(occurrencesOfComponent(now(), result.component)).toEqual([{ id: result.occurrence, component: result.component, in: "root" }]);
    expect(now().timeline).toEqual(before.timeline);
    oneStep();
  });

  it("need no new component when one of them holds all the others", () => {
    const doc = tied();
    open({ ...doc, components: doc.components.map((c) => (c.id === "h5" ? { ...c, parent: "h4" } : c)) });
    expect(placeTogether(store, "h5", () => "x")).toMatchObject({ ok: true, component: "h4", created: false });
    oneStep();
  });

  it("cannot be moved when the top component is one of them", () => {
    const doc = occurrenceBase();
    open({ ...doc, timeline: [...doc.timeline, { id: "f9", type: "extrude", name: "E", component: "h4", face: { body: "b5", face: "f5:end" }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation: "join", body: "b5" }] } as unknown as HalfCubeDocument);
    expect(placeTogether(store, "h4", () => "x")).toMatchObject({ ok: false, refusal: { reason: "not_closed" } });
    expect(store.canUndo).toBe(false);
  });
});

describe("what would work across the border of a part is refused before the store would throw", () => {
  const twoBodies = (): HalfCubeDocument => {
    const doc = tied();
    return { ...doc, timeline: [...doc.timeline, box("f10", "h5", "b10", {})], components: doc.components.map((c) => (c.id === "h5" ? { ...c, bodies: [{ id: "b10", name: "b10", createdBy: "f10", visible: true }] } : c)) } as unknown as HalfCubeDocument;
  };

  it("for a component that is put into another one", () => {
    open(twoBodies());
    expect(setComponentParent(store, "h5", "h1")).toEqual({ ok: false, refusal: { reason: "other_space", steps: ["f9"] } });
    expect(store.canUndo).toBe(false);
    open(occurrenceBase());
    expect(setComponentParent(store, "h4", "h1")).toMatchObject({ ok: true });
  });

  it("for bodies that are moved, also into a new component there", () => {
    open(tied());
    expect(moveBodies(store, ["b4"], "h1")).toMatchObject({ ok: false, refusal: { reason: "other_space" } });
    expect(createComponent(store, { parent: "h1", bodies: ["b4"], base: "K" })).toMatchObject({ ok: false, refusal: { reason: "other_space" } });
    expect(store.canUndo).toBe(false);
    expect(moveBodies(store, ["b5"], "h1")).toMatchObject({ ok: true });
  });

  it("for a group of steps that becomes a component there", () => {
    open({ ...tied(), stepGroups: [{ id: "g50", name: "Gruppe", steps: ["f9"] }] });
    expect(componentFromGroup(store, "g50", "h1")).toEqual({ ok: false, refusal: { reason: "other_space", steps: ["f9"] } });
    expect(store.canUndo).toBe(false);
  });
});

describe("the place the active component is worked on at", () => {
  it("follows what is activated, is the nearest one otherwise, and is never in the document", () => {
    let told = 0;
    store.subscribeActive(() => told++);
    expect(store.activePlace).toBe("");
    store.activateComponent("h1", "i4/i2");
    expect([store.activeComponent, store.activePlace]).toEqual(["h1", "i4/i2"]);
    store.activateComponent("h3");
    expect(store.activePlace).toBe("i4");
    store.activateComponent("h2");
    expect(store.activePlace).toBe("i4/i2");
    expect(told).toBe(3);
    store.activateComponent("h1", "i1");
    expect(told).toBe(4);
    removePlace(store, "i1");
    expect(store.activePlace).toBe("i3/i2");
    store.undo();
    expect(store.activePlace).toBe("i1");
    expect(now()).toEqual(before);
    store.activateComponent("root");
    expect(store.activePlace).toBe("");
  });
});
