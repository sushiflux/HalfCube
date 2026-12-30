// The paths a drawing has stored follow the places of the bodies (document/drawing-places.ts): a part that gets its first occurrence keeps its references on the place
// it was at, a deleted place leaves them lost, and a body left out of every view stays out at places it gets later.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { settleDrawingPlaces } from "../../../app/src/document/drawing-places.ts";
import { emptySheet } from "../../../app/src/document/drawings.ts";
import { addOccurrence, removeOccurrence, takeOwnSpace, type OccurrenceChange } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Drawing, DrawingBodyRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { anchorRequestOf } from "../../../app/src/drawing/requests.ts";
import { leftOutRefs, shownEntries } from "../../../app/src/drawing/shown.ts";
import { makeIndependent } from "../../../app/src/model/occurrence-edit.ts";

const all = { kind: "component", component: "root" } as const;
const ref = (body: string, ...path: string[]): DrawingBodyRef => ({ body, ...(path.length ? { path } : {}) });

/** A part with two bodies, one of them left out of the drawing, which measures the other. */
function doc(): HalfCubeDocument {
  const empty = createEmptyDocument({ rootName: "Teil", documentId: "doc-places" });
  const view = (id: string) => ({ id, kind: "top" as const, shown: [], omitted: [{ kind: "body" as const, at: ref("b4") }], sight: [] });
  const drawing: Drawing = {
    id: "z1",
    name: "Blatt",
    target: all,
    way: "base",
    sheets: [{
      ...emptySheet("z2"),
      views: [view("z3"), view("z4")],
      dimensions: [{ id: "z5", view: "z3", kind: "distance", a: { kind: "edge", at: ref("b3"), edge: "e" }, b: { kind: "extent", bodies: [ref("b3")], axis: "x", end: "high" }, place: { kind: "row", side: "below", row: 0 }, was: 1 }],
    }],
  };
  return {
    ...empty,
    format: 11,
    nextId: 10,
    components: [
      { id: "root", name: "Teil", bodies: [{ id: "b1", name: "A", createdBy: "f1", visible: true }] },
      { id: "c2", name: "Halter", bodies: [{ id: "b3", name: "B", createdBy: "f1", visible: true }, { id: "b4", name: "Deckel", createdBy: "f1", visible: false }] },
    ],
    drawings: [drawing],
  };
}

let n = 0;
const newId = () => `i${100 + ++n}`;
const changed = (result: OccurrenceChange, before: HalfCubeDocument): HalfCubeDocument => {
  if (!result.ok) throw new Error(JSON.stringify(result.refusal));
  return settleDrawingPlaces(result.doc, before);
};
const sheetOf = (d: HalfCubeDocument) => d.drawings![0]!.sheets[0]!;
const measured = (d: HalfCubeDocument) => [sheetOf(d).dimensions[0]!.a, sheetOf(d).dimensions[0]!.b!];
const leftOut = (d: HalfCubeDocument) => sheetOf(d).views.map((v) => v.omitted.map((l) => l.at));
const asked = (d: HalfCubeDocument) => measured(d).map((a) => anchorRequestOf(a, shownEntries(d, all, { endedBodies: [], steps: [] })));

function placedTwice() {
  n = 0;
  const before = doc();
  const after = changed(addOccurrence(before, { component: "c2", in: "root", placement: { move: [0, 200, 0], turn: [0, 0, 0, 1] } }, newId), before);
  return { before, after, first: after.occurrences![0]!.id, second: after.occurrences![1]!.id };
}

describe("references of a drawing when places change", () => {
  it("stay on the place they named when the part gets its first occurrence; the left-out body is left out at every place", () => {
    const { after, first, second } = placedTwice();
    expect(measured(after)).toEqual([
      { kind: "edge", at: ref("b3", first), edge: "e" },
      { kind: "extent", bodies: [ref("b3", first)], axis: "x", end: "high" },
    ]);
    for (const view of leftOut(after)) expect(view).toEqual([ref("b4", first), ref("b4", second)]);
  });

  it("are lost when their place is deleted, and never taken over by the other one", () => {
    const { after, first } = placedTwice();
    const without = changed(removeOccurrence(after, first), after);
    expect(measured(without)).toEqual(measured(after));
    expect(asked(without)).toEqual([null, null]);
    // Without a path a reference means the place without occurrences, not the first one there is.
    expect(anchorRequestOf({ kind: "edge", at: ref("b3"), edge: "e" }, shownEntries(without, all, { endedBodies: [], steps: [] }))).toBeNull();
  });

  it("lose the path again when the part goes back into the space around it", () => {
    n = 0;
    const before = doc();
    const twice = placedTwice().after;
    const once = changed(removeOccurrence(twice, twice.occurrences![1]!.id), twice);
    const back = changed(takeOwnSpace(once, "c2"), once);
    expect(measured(back)).toEqual(measured(before));
    expect(asked(back).every((r) => r !== null)).toBe(true);
  });

  it("follow in the commit of the change, undo with it, and a left-out body stays out of an independent copy", () => {
    const store = new DocumentStore(doc(), { validate: false });
    n = 0;
    const result = addOccurrence(store.getSnapshot(), { component: "c2", in: "root" }, () => store.newId("i"));
    if (!result.ok) throw new Error("refused");
    const before = store.getSnapshot();
    store.commit(result.doc);
    const [first, second] = store.getSnapshot().occurrences!.map((o) => o.id);
    expect(measured(store.getSnapshot())[0]).toMatchObject({ at: ref("b3", first!) });
    store.undo();
    expect(store.getSnapshot().drawings).toBe(before.drawings);
    store.redo();

    const made = makeIndependent(store, second!, (name) => `${name} Kopie`);
    expect(made.ok).toBe(true);
    const copy = store.getSnapshot().components.at(-1)!;
    const covered = copy.bodies.find((b) => b.name === "Deckel")!;
    expect(leftOut(store.getSnapshot())[0]).toContainEqual(ref(covered.id, second!));
    expect(shownEntries(store.getSnapshot(), all, { endedBodies: [], steps: [] }, leftOutRefs(sheetOf(store.getSnapshot()))).map((e) => e.body)).not.toContain(covered.id);
  });

  it("go over to an independent copy with the very bodies they named, also between two of the same name", () => {
    n = 0;
    const base = doc();
    // Two bodies called alike: the first is measured, the second is left out.
    const named = { ...base, components: base.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (c.id === "c2" ? { ...b, name: "Seite" } : b)) })) };
    const twice = changed(addOccurrence(named, { component: "c2", in: "root" }, newId), named);
    const [first, second] = twice.occurrences!.map((o) => o.id) as [string, string];
    const at2 = ref("b3", second), covered = ref("b4", second), sheet = sheetOf(twice);
    const edge = { kind: "edge" as const, at: at2, edge: "f1:end:l1" };
    const store = new DocumentStore(
      {
        ...twice,
        nextId: 200,
        drawings: [{
          ...twice.drawings![0]!,
          whole: [covered, ref("b3", first)],
          leftOut: [covered],
          parts: [{ id: "z6", number: 1, bodies: ["b3"], count: 2 }],
          sheets: [{
            ...sheet,
            views: [...sheet.views, { id: "z7", kind: "section", from: "z3", letter: "A", cut: { along: { u: 1, v: 0 }, legs: [{ at: 1, hold: { anchor: edge, u: 0, v: 0 } }] }, shown: [], omitted: [], sight: [] }],
            dimensions: [{ ...sheet.dimensions[0]!, a: edge, b: { kind: "extent", bodies: [at2, ref("b3", first)], axis: "x", end: "high" } }],
            balloons: [{ id: "z8", view: "z3", part: "z6", at: at2, place: { side: "above", offset: 5, shift: 0 } }],
            callouts: [{ id: "z9", view: "z3", spot: edge, share: 0.5, text: "Kante", to: { x: 5, y: 5 } }],
          }],
        }],
      },
      { validate: false },
    );
    expect(makeIndependent(store, second, (name) => `${name} Kopie`).ok).toBe(true);
    const after = store.getSnapshot(), drawing = after.drawings![0]!, now = drawing.sheets[0]!;
    const [measuredOne, coveredOne] = after.components.at(-1)!.bodies.map((b) => b.id) as [string, string];
    expect(new Set([measuredOne, coveredOne, "b3", "b4"]).size).toBe(4);
    const step = after.components.at(-1)!.bodies[0]!.createdBy, followed = { kind: "edge", at: ref(measuredOne, second), edge: now.dimensions[0]!.a.kind === "edge" ? now.dimensions[0]!.a.edge : "" };
    // The copy calls its edges by its own steps.
    expect(followed.edge).not.toBe(edge.edge);
    expect(followed.edge.startsWith(step.split(":")[0]!)).toBe(true);
    expect(leftOut(after)[0]).toEqual([ref("b4", first), ref(coveredOne, second)]);
    expect([drawing.whole, drawing.leftOut]).toEqual([[ref(coveredOne, second), ref("b3", first)], [ref(coveredOne, second)]]);
    expect(now.dimensions[0]).toMatchObject({ a: followed, b: { bodies: [ref(measuredOne, second), ref("b3", first)] } });
    expect(now.views[2]!.cut!.legs[0]).toMatchObject({ at: 1, hold: { anchor: followed } });
    expect([now.balloons![0]!.at, now.callouts![0]!.spot]).toEqual([ref(measuredOne, second), followed]);
    // The rows of the parts list and the sheets keep their ids.
    expect([drawing.id, drawing.parts![0]!.bodies, now.id]).toEqual(["z1", ["b3"], "z2"]);
  });
});
