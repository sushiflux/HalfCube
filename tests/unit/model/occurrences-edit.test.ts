// What the changes of the component tree, an inserted project file and an export do with occurrences (one component at several places): none is left
// hanging, and nothing moves without being asked.
import { describe, expect, it } from "vitest";
import { componentOf, goneWith, subtreeIds } from "../../../app/src/document/components.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { markOf } from "../../../app/src/document/id-number.ts";
import { expandPlaces, removeOccurrence } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { onlyBodies } from "../../../app/src/export/export-file.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { deleteComponent, dissolveComponent, parentRefusal, planDeleteComponent, planDissolve } from "../../../app/src/model/component-edit.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import { modelKey } from "../../../app/src/model/model-sync.ts";
import { OCCURRENCE_CASES, occurrenceBase, occurrenceDocument } from "../../fixtures/engine/occurrence-cases.ts";

const ofStore = (doc: HalfCubeDocument) => new DocumentStore(doc);
function valid(doc: HalfCubeDocument): HalfCubeDocument {
  expect(documentProblems(doc)).toEqual([]);
  return doc;
}
const without = (doc: HalfCubeDocument, id: string): HalfCubeDocument => {
  const change = removeOccurrence(doc, id);
  if (!change.ok) throw new Error(JSON.stringify(change.refusal));
  return change.doc;
};
const pathsOf = (doc: HalfCubeDocument) => expandPlaces(doc).map((p) => p.path);

describe("deleting a component", () => {
  it("takes its occurrences and those in it; what also lies elsewhere stays there", () => {
    const store = ofStore(occurrenceBase());
    expect(deleteComponent(store, "h3")).toMatchObject({ ok: true, impact: { components: ["h3"] } });
    const doc = valid(store.getSnapshot());
    expect(doc.occurrences?.map((o) => o.id)).toEqual(["i1"]);
    expect(doc.timeline).toHaveLength(4);
    store.undo();
    expect(store.getSnapshot()).toEqual(occurrenceBase());
  });

  it("takes along what lies only in it, with steps and bodies", () => {
    const doc = without(occurrenceBase(), "i1");
    const plan = planDeleteComponent(doc, "h3");
    if (!plan.ok) throw new Error();
    expect(plan.impact.components.sort()).toEqual(["h1", "h2", "h3"]);
    expect(valid(plan.doc)).not.toHaveProperty("occurrences");
    expect(plan.doc.format).toBe(4);
    expect(plan.doc.timeline.map((f) => f.id)).toEqual(["f4", "f5"]);
  });

  it("takes every occurrence of a component that is at many places", () => {
    const plan = planDeleteComponent(occurrenceBase(), "h1");
    if (!plan.ok) throw new Error();
    expect(plan.impact.components.sort()).toEqual(["h1", "h2"]);
    expect(valid(plan.doc).occurrences!.map((o) => o.id)).toEqual(["i3", "i4"]);
  });

  it("leaves no reference to a component that is gone, whichever goes, in every valid document of the list", () => {
    for (const c of OCCURRENCE_CASES.filter((x) => x.expected === null && !x.name.startsWith("ten thousand"))) {
      const doc = occurrenceDocument(c);
      for (const { id } of doc.components) {
        if (id === "root") continue;
        const plan = planDeleteComponent(doc, id);
        const dissolved = planDissolve(doc, id);
        expect(plan).toMatchObject({ ok: true, impact: { components: goneWith(doc, id) } });
        expect(dissolved.ok ? "ok" : dissolved.refusal.reason).toMatch(/^(ok|placed)$/);
        for (const p of [plan, dissolved]) if (p.ok) valid(p.doc);
      }
    }
  });
});

describe("taking a component apart", () => {
  it("is refused while it is at several places or moved, because its content would lie elsewhere", () => {
    expect(planDissolve(occurrenceBase(), "h3")).toEqual({ ok: false, refusal: { reason: "placed", id: "h3", occurrences: 2 } });
    expect(planDissolve(without(occurrenceBase(), "i1"), "h1")).toEqual({ ok: false, refusal: { reason: "placed", id: "h1", occurrences: 1 } });
  });

  it("one that is there once and not moved gives its content to the space around it, the occurrences in it too", () => {
    const store = ofStore(without(occurrenceBase(), "i4"));
    expect(dissolveComponent(store, "h3")).toMatchObject({ ok: true, impact: { parent: "root" } });
    const doc = valid(store.getSnapshot());
    expect(doc.occurrences).toEqual([occurrenceBase().occurrences![0], { ...occurrenceBase().occurrences![1], in: "root" }]);
    expect(pathsOf(doc)).toEqual(["", "i1", "i2"]);
  });

  it("a component in one with its own space goes up in that space", () => {
    const store = ofStore(occurrenceBase());
    dissolveComponent(store, "h2");
    const doc = valid(store.getSnapshot());
    expect(componentOf(doc, "h1")!.bodies.map((b) => b.id)).toEqual(["b1", "b2"]);
    expect(doc.occurrences).toEqual(occurrenceBase().occurrences);
  });
});

it("a component with occurrences is not put into another one as a whole; one without goes into an assembly", () => {
  const doc = occurrenceBase();
  expect(parentRefusal(doc, "h1", "h4")).toEqual({ reason: "placed", id: "h1", occurrences: 2 });
  expect(parentRefusal(doc, "h4", "h3")).toBeNull();
});

describe("a project file with occurrences, inserted into another document", () => {
  const empty = createEmptyDocument({ rootName: "Haus", documentId: "doc" });

  it("brings them along: new ids, the same places below the new component, which itself has none", () => {
    const file = projectToInsert(occurrenceBase());
    const plan = planInsertProject(empty, file, { name: "Teil", parent: "root" });
    if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
    const doc = valid(plan.doc);
    expect(doc.format).toBe(5);
    const mark = markOf(Number(plan.component.slice(1)));
    expect(doc.occurrences!.map(({ id, component, in: where }) => [id, component, where])).toEqual([
      [`i${mark}1`, `h${mark}1`, plan.component],
      [`i${mark}2`, `h${mark}1`, `h${mark}3`],
      [`i${mark}3`, `h${mark}3`, plan.component],
      [`i${mark}4`, `h${mark}3`, plan.component],
    ]);
    expect(doc.occurrences![1]).toMatchObject({ place: occurrenceBase().occurrences![1]!.place, name: "Links", fixed: true });
    expect(pathsOf(doc).map((p) => p.replaceAll(mark, ""))).toEqual(pathsOf(occurrenceBase()));
    expect(componentOf(doc, `h${mark}1`)).not.toHaveProperty("parent");
    expect(componentOf(doc, `h${mark}4`)).toMatchObject({ parent: plan.component });
    expect(subtreeIds(doc, plan.component)).toHaveLength(5);
  });

  it("twice, and next to the document's own", () => {
    const first = planInsertProject(occurrenceBase(), projectToInsert(occurrenceBase()), { name: "Eins", parent: "h1" });
    if (!first.ok) throw new Error(JSON.stringify(first.refusal));
    const second = planInsertProject(valid(first.doc), projectToInsert(occurrenceBase()), { name: "Zwei", parent: "root" });
    if (!second.ok) throw new Error(JSON.stringify(second.refusal));
    expect(valid(second.doc).occurrences).toHaveLength(12);
    expect(second.doc.occurrences!.slice(0, 4)).toEqual(occurrenceBase().occurrences);
  });

  it("a file without any leaves the format of the document as it is", () => {
    const file = projectToInsert(withCurrentFormat({ ...occurrenceBase(), occurrences: [] }));
    const into = (doc: HalfCubeDocument) => {
      const plan = planInsertProject(doc, file, { name: "Teil", parent: "root" });
      return plan.ok ? [plan.doc.format, "occurrences" in plan.doc] : plan.refusal;
    };
    expect([into(empty), into(occurrenceBase())]).toEqual([[4, false], [5, true]]);
  });
});

it("some of the bodies of a document, for an export, name no component that is left out", () => {
  const all = occurrenceBase();
  for (const bodies of [["b1"], ["b4", "b5"], ["b2", "b4"], ["b1", "b2", "b4", "b5"]]) {
    const part = onlyBodies(all, new Set(bodies));
    const known = new Set(part.components.map((c) => c.id));
    expect((part.occurrences ?? []).filter((o) => !known.has(o.component) || !known.has(o.in))).toEqual([]);
    expect(part.occurrences).not.toEqual([]);
  }
  expect(onlyBodies(all, new Set(["b1", "b5"])).occurrences!.map((o) => o.id)).toEqual(["i1"]);
});

it("a change of an occurrence is no new input of the engine: the same key and the same document sent", () => {
  const base = occurrenceBase();
  const none = withCurrentFormat({ ...base, occurrences: [] });
  const moved: HalfCubeDocument = { ...base, occurrences: base.occurrences!.map((o) => ({ ...o, place: { move: { x: 7, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } }, name: "X" })) };
  const sent = (document: HalfCubeDocument) => JSON.stringify(forEngine({ type: "model.sync", revision: 1, document, purpose: "commit" }));
  expect(new Set([sent(base), sent(none), sent(moved)]).size).toBe(1);
  expect(sent(base)).not.toContain("occurrences");
  expect(new Set([modelKey(base), modelKey(none), modelKey(moved)]).size).toBe(1);
});
