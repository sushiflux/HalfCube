// Editing the timeline (model/timeline-edit.ts): what depends on a step, deleting with bodies, analyses and formulas, suppressing, the
// rollback marker and the new step that goes to it, names, and that every action is exactly one undo step.
import { describe, expect, it } from "vitest";
import { createAnalysis } from "../../../app/src/document/analyses.ts";
import { bodiesBefore, extrusionProblems } from "../../../app/src/document/extrude-input.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { appendFeature, insertionIndex, nextBodyNumber, nextNumber, trailingNumber } from "../../../app/src/model/doc-edit.ts";
import {
  bodyNameError,
  dependentsOf,
  deleteSteps,
  markerOf,
  MAX_NAME_LENGTH,
  planDelete,
  renameBody,
  renameStep,
  rollTo,
  setSuppressed,
  stepNameError,
  suppressedWith,
  withSuppressed,
} from "../../../app/src/model/timeline-edit.ts";
import { body, extrude, fixture, sketch } from "./timeline-fixture.ts";

const ids = (doc: HalfCubeDocument): string[] => doc.timeline.map((f) => f.id);

describe("what depends on a step", () => {
  it("follows profile, face, join and sketch-on-face through the whole chain, in timeline order", () => {
    const doc = fixture();
    expect(dependentsOf(doc, "f1")).toEqual(["f2", "f3", "f4"]);
    expect(dependentsOf(doc, "f2")).toEqual(["f3", "f4"]);
    expect(dependentsOf(doc, "f3")).toEqual(["f4"]);
    expect(dependentsOf(doc, "f4")).toEqual([]);
    expect(dependentsOf(doc, "f5")).toEqual(["f6", "f7"]);
    expect(dependentsOf(doc, "f6")).toEqual(["f7"]);
    expect(dependentsOf(doc, "f7")).toEqual([]);
  });

  it("is the engine's own rule: a step that only changed a body before does not count", () => {
    // f4 joins into b1; a later join into b1 by another sketch does not need f4 (it needs the step that made b1).
    const doc = fixture();
    const later: HalfCubeDocument = {
      ...doc,
      timeline: [...doc.timeline, sketch("f8", "Skizze4"), extrude("f9", "Extrusion5", "b1", { profile: { sketch: "f8", region: "r" }, operation: "join" })],
    };
    expect(dependentsOf(later, "f4")).toEqual([]);
    expect(dependentsOf(later, "f2")).toEqual(["f3", "f4", "f9"]);
  });

  it("names nothing for an unknown id", () => {
    expect(dependentsOf(fixture(), "f99")).toEqual([]);
  });

  it("counts a step whose formula uses a dimension of the step, also through a parameter, and not an earlier one", () => {
    const doc = fixture();
    const timeline = [...doc.timeline];
    timeline[0] = sketch("f1", "Skizze1", {}, { number: 0 });
    timeline[4] = sketch("f5", "Skizze3", {}, { number: 1, value: { value: 5, unit: "mm", expression: "d0 / 2" } });
    const withFormula: HalfCubeDocument = { ...doc, nextParameter: 2, timeline };
    expect(documentProblems(withFormula)).toEqual([]);
    expect(dependentsOf(withFormula, "f1")).toEqual(["f2", "f3", "f4", "f5", "f6", "f7"]);
    // The sketch whose dimension is used does not depend on the one that uses it.
    expect(dependentsOf(withFormula, "f5")).toEqual(["f6", "f7"]);
    // Suppressing is the engine's rule: a formula does not suppress.
    expect(suppressedWith(withFormula, "f1")).toEqual(["f2", "f3", "f4"]);
  });
});

describe("deleting steps", () => {
  it("takes the step, its dependents and the bodies they made, and leaves a valid document", () => {
    const store = new DocumentStore(fixture());
    const result = deleteSteps(store, ["f2"]);
    expect(result).toEqual({
      ok: true,
      impact: { requested: ["f2"], dependents: ["f3", "f4"], removedBodies: ["b1"], changedBodies: [], removedAnalyses: [], trimmedAnalyses: [] },
    });
    const doc = store.getSnapshot();
    expect(ids(doc)).toEqual(["f1", "f5", "f6", "f7"]);
    expect(doc.components[0]?.bodies.map((b) => b.id)).toEqual(["b2"]);
    expect(documentProblems(doc)).toEqual([]);
    expect(extrusionProblems(doc)).toEqual([]);
  });

  it("a sketch takes its extrusions and the body with it; the next sketch stays", () => {
    const store = new DocumentStore(fixture());
    expect(deleteSteps(store, ["f1"])).toMatchObject({ ok: true, impact: { requested: ["f1"], dependents: ["f2", "f3", "f4"], removedBodies: ["b1"] } });
    expect(ids(store.getSnapshot())).toEqual(["f5", "f6", "f7"]);
  });

  it("a join takes nothing but itself; the body stays and is named as changed", () => {
    const store = new DocumentStore(fixture());
    expect(deleteSteps(store, ["f4"])).toMatchObject({ ok: true, impact: { dependents: [], removedBodies: [], changedBodies: ["b1"] } });
    expect(ids(store.getSnapshot())).toEqual(["f1", "f2", "f3", "f5", "f6", "f7"]);
    expect(store.getSnapshot().components[0]?.bodies.map((b) => b.id)).toEqual(["b1", "b2"]);
  });

  it("deleting several steps at once counts every dependent once and keeps the order", () => {
    const plan = planDelete(fixture(), ["f5", "f3"]);
    expect(plan).toMatchObject({ ok: true, impact: { requested: ["f3", "f5"], dependents: ["f4", "f6", "f7"], removedBodies: ["b2"], changedBodies: ["b1"] } });
  });

  it("deleting a step that a deleted step joined into does not name that body as changed twice", () => {
    const plan = planDelete(fixture(), ["f3", "f4"]);
    expect(plan).toMatchObject({ ok: true, impact: { requested: ["f3", "f4"], dependents: [], changedBodies: ["b1"] } });
  });

  it("refuses an unknown id and changes nothing", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    expect(deleteSteps(store, ["f2", "f99"])).toEqual({ ok: false, refusal: { reason: "not_found", id: "f99" } });
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("is one undo step that brings everything back, bodies and all", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    deleteSteps(store, ["f1"]);
    expect(store.getSnapshot()).not.toBe(before);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
    expect(store.redo()).toBe(true);
    expect(ids(store.getSnapshot())).toEqual(["f5", "f6", "f7"]);
  });

  it("cleans up the analysis entries that pointed at what went, and keeps the rest", () => {
    const store = new DocumentStore({ ...fixture(), nextId: 30 });
    const onB1 = createAnalysis(store, { kind: "zebra", name: "Zebra 1", target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } });
    const both = createAnalysis(store, { kind: "curvatureMap", name: "Map 1", target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }, { body: "b2", face: "f6:end" }] } });
    const comb = createAnalysis(store, { kind: "curvatureComb", name: "Comb 1", target: { kind: "sketch", sketch: "f1" } });
    const other = createAnalysis(store, { kind: "curvatureComb", name: "Comb 2", target: { kind: "sketch", sketch: "f5" } });
    if (!onB1.ok || !both.ok || !comb.ok || !other.ok) throw new Error("the entries were not made");
    const result = deleteSteps(store, ["f1"]);
    expect(result).toMatchObject({ ok: true, impact: { removedAnalyses: [onB1.analysis.id, comb.analysis.id], trimmedAnalyses: [both.analysis.id] } });
    const left = store.getSnapshot().analyses ?? [];
    expect(left.map((a) => a.id)).toEqual([both.analysis.id, other.analysis.id]);
    expect(left[0]).toMatchObject({ target: { kind: "faces", faces: [{ body: "b2", face: "f6:end" }] } });
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });

  it("moves the rollback marker to the next step that is left, or to the end", () => {
    const at = (marker: string, ask: string[]) => {
      const plan = planDelete({ ...fixture(), rollbackBefore: marker }, ask);
      if (!plan.ok) throw new Error("refused");
      return plan.doc.rollbackBefore;
    };
    // The step before the marker goes with its dependents: the marker moves on to the first step that is left.
    expect(at("f3", ["f3"])).toBe("f5");
    expect(at("f4", ["f4"])).toBe("f5");
    expect(at("f6", ["f6"])).toBeUndefined();
    expect(at("f3", ["f2"])).toBe("f5");
    expect(at("f7", ["f7"])).toBeUndefined();
    expect(at("f5", ["f1"])).toBe("f5");
    expect(at("f2", ["f1"])).toBe("f5");
  });

  describe("formulas", () => {
    function withParameter(expression: string): DocumentStore {
      const doc = fixture();
      const timeline = [...doc.timeline];
      timeline[0] = sketch("f1", "Skizze1", {}, { number: 0 });
      return new DocumentStore({
        ...doc,
        nextParameter: 1,
        timeline,
        parameters: [{ id: "q1", name: "Breite", value: { value: 12, unit: "mm", expression }, expression }],
      });
    }

    it("refuses while a parameter that stays uses a dimension of a deleted sketch, naming both", () => {
      const store = withParameter("d0 + 2 mm");
      const before = store.getSnapshot();
      const result = deleteSteps(store, ["f1"]);
      expect(result).toMatchObject({ ok: false, refusal: { reason: "formula_in_use", refusal: { kind: "inUse", what: { kind: "dimension", name: "d0" }, users: [{ kind: "parameter", name: "Breite" }] } } });
      expect(store.getSnapshot()).toBe(before);
      // Deleting something that does not hold the dimension is fine.
      expect(deleteSteps(store, ["f5"]).ok).toBe(true);
    });

    it("deletes when the formula is not used by anything that stays", () => {
      const store = withParameter("5 mm");
      expect(deleteSteps(store, ["f1"]).ok).toBe(true);
    });

    it("refuses when a formula of a step that stays (an earlier one) uses it, but takes along a later one", () => {
      const doc = fixture();
      const timeline = [...doc.timeline];
      timeline[0] = sketch("f1", "Skizze1", {}, { number: 0 });
      // A later sketch uses d0: it is a dependent and goes. A parameter stays and uses nothing of it.
      timeline[4] = sketch("f5", "Skizze3", {}, { number: 1, value: { value: 5, unit: "mm", expression: "d0 / 2" } });
      const store = new DocumentStore({ ...doc, nextParameter: 2, timeline });
      expect(deleteSteps(store, ["f1"])).toMatchObject({ ok: true, impact: { dependents: ["f2", "f3", "f4", "f5", "f6", "f7"] } });
      expect(store.getSnapshot().timeline).toEqual([]);
    });
  });
});

describe("suppressing steps", () => {
  it("stores the flag only while it is on, as one undo step", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    const result = setSuppressed(store, ["f1"], true);
    expect(result).toEqual({ ok: true, changed: true, steps: ["f1"], alsoSuppressed: ["f2", "f3", "f4"] });
    expect(store.getSnapshot().timeline[0]).toMatchObject({ id: "f1", suppressed: true });
    expect(store.getSnapshot().timeline[1]).not.toHaveProperty("suppressed");
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("switching on removes the field again, so a switched-on document is the document it was", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    setSuppressed(store, ["f2", "f6"], true);
    expect(setSuppressed(store, ["f2", "f6"], false)).toMatchObject({ ok: true, changed: true, alsoSuppressed: [] });
    expect(JSON.stringify(store.getSnapshot())).toBe(JSON.stringify(before));
    expect(store.getSnapshot().timeline.every((f) => !("suppressed" in f))).toBe(true);
  });

  it("does nothing, and makes no undo step, when the steps are as asked already", () => {
    const store = new DocumentStore(fixture());
    expect(setSuppressed(store, ["f1"], false)).toMatchObject({ ok: true, changed: false });
    setSuppressed(store, ["f1"], true);
    const after = store.getSnapshot();
    expect(setSuppressed(store, ["f1"], true)).toMatchObject({ ok: true, changed: false });
    expect(store.getSnapshot()).toBe(after);
    expect(store.undo()).toBe(true);
    expect(store.canUndo).toBe(false);
  });

  it("several steps are still one undo step; an unknown id changes nothing", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    expect(setSuppressed(store, ["f1", "f99"], true)).toEqual({ ok: false, reason: "not_found", id: "f99" });
    expect(store.getSnapshot()).toBe(before);
    setSuppressed(store, ["f1", "f5"], true);
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
  });

  it("keeps the identity of every step it does not touch", () => {
    const doc = fixture();
    const next = withSuppressed(doc, ["f2"], true);
    expect(next.timeline[0]).toBe(doc.timeline[0]);
    expect(next.timeline[2]).toBe(doc.timeline[2]);
    expect(withSuppressed(doc, ["f2"], false)).toBe(doc);
  });
});

describe("the rollback marker", () => {
  it("is set before a step and cleared at the end, one undo step each, and says so when nothing changes", () => {
    const store = new DocumentStore(fixture());
    expect(markerOf(store.getSnapshot())).toBeNull();
    expect(rollTo(store, "f4")).toEqual({ ok: true, changed: true, before: "f4" });
    expect(markerOf(store.getSnapshot())).toBe("f4");
    expect(rollTo(store, "f4")).toEqual({ ok: true, changed: false, before: "f4" });
    expect(rollTo(store, "f2")).toMatchObject({ changed: true });
    expect(rollTo(store, null)).toEqual({ ok: true, changed: true, before: null });
    expect(store.getSnapshot()).not.toHaveProperty("rollbackBefore");
    expect(rollTo(store, null)).toMatchObject({ changed: false });
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().rollbackBefore).toBe("f2");
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().rollbackBefore).toBe("f4");
    expect(store.undo()).toBe(true);
    expect(store.canUndo).toBe(false);
  });

  it("refuses a step the timeline does not have; the store would refuse such a document anyway", () => {
    const store = new DocumentStore(fixture());
    expect(rollTo(store, "f99")).toEqual({ ok: false, reason: "not_found", id: "f99" });
    expect(() => store.commit({ ...store.getSnapshot(), rollbackBefore: "f99" })).toThrow(/rollbackBefore/);
  });

  it("puts a new step before the marker, so it is built and the steps from the marker on stay rolled back", () => {
    const doc = { ...fixture(), rollbackBefore: "f5" };
    expect(insertionIndex(doc)).toBe(4);
    const added = appendFeature(doc, sketch("f8", "Skizze4"));
    expect(ids(added)).toEqual(["f1", "f2", "f3", "f4", "f8", "f5", "f6", "f7"]);
    expect(added.rollbackBefore).toBe("f5");
    expect(documentProblems(added)).toEqual([]);
    expect(ids(appendFeature(fixture(), sketch("f8", "Skizze4"))).at(-1)).toBe("f8");
    expect(insertionIndex({ timeline: doc.timeline, rollbackBefore: "f99" })).toBe(doc.timeline.length);
  });

  it("offers a new step only the bodies made before the marker", () => {
    const doc = fixture();
    expect(bodiesBefore(doc, null, null)).toEqual(["b1", "b2"]);
    expect(bodiesBefore({ ...doc, rollbackBefore: "f5" }, null, null)).toEqual(["b1"]);
    expect(bodiesBefore({ ...doc, rollbackBefore: "f5" }, "f99", null)).toEqual(["b1"]);
    expect(bodiesBefore({ ...doc, rollbackBefore: "f5" }, "f7", null)).toEqual(["b1", "b2"]);
    expect(bodiesBefore({ ...doc, rollbackBefore: "f2" }, null, null)).toEqual([]);
  });
});

describe("names", () => {
  it("renames a step as one undo step, trimming the spaces at the ends", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    expect(renameStep(store, "f1", "  Grundriss  ")).toEqual({ ok: true, changed: true, name: "Grundriss" });
    expect(store.getSnapshot().timeline[0]?.name).toBe("Grundriss");
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("the same name again changes nothing", () => {
    const store = new DocumentStore(fixture());
    expect(renameStep(store, "f1", "Skizze1")).toEqual({ ok: true, changed: false, name: "Skizze1" });
    expect(renameStep(store, "f1", " Skizze1 ")).toMatchObject({ changed: false });
    expect(store.canUndo).toBe(false);
  });

  it("refuses an empty name, a long one, a line break and a name another step has (ignoring case and the ends)", () => {
    const doc = fixture();
    expect(stepNameError(doc, "", "f1")).toBe("empty");
    expect(stepNameError(doc, "   ", "f1")).toBe("empty");
    expect(stepNameError(doc, "x".repeat(MAX_NAME_LENGTH + 1), "f1")).toBe("tooLong");
    expect(stepNameError(doc, "x".repeat(MAX_NAME_LENGTH), "f1")).toBeNull();
    expect(stepNameError(doc, "a\nb", "f1")).toBe("control");
    expect(stepNameError(doc, "skizze2", "f1")).toBe("duplicate");
    expect(stepNameError(doc, " Extrusion1 ", "f1")).toBe("duplicate");
    expect(stepNameError(doc, "Skizze1", "f1")).toBeNull();
    expect(stepNameError(doc, "Skizze1")).toBe("duplicate");
    const store = new DocumentStore(doc);
    expect(renameStep(store, "f1", "Skizze2")).toEqual({ ok: false, reason: "name", error: "duplicate", name: "Skizze2" });
    expect(renameStep(store, "f99", "x")).toEqual({ ok: false, reason: "not_found", id: "f99" });
    expect(store.getSnapshot()).toBe(doc);
  });

  it("renames a body on its own: the names of bodies and of steps do not collide with each other", () => {
    const store = new DocumentStore(fixture());
    expect(renameBody(store, "b1", "Grundplatte")).toEqual({ ok: true, changed: true, name: "Grundplatte" });
    expect(store.getSnapshot().components[0]?.bodies[0]?.name).toBe("Grundplatte");
    expect(bodyNameError(store.getSnapshot(), "grundplatte", "b2")).toBe("duplicate");
    expect(bodyNameError(store.getSnapshot(), "Extrusion1", "b2")).toBeNull();
    expect(renameBody(store, "b2", "Grundplatte")).toMatchObject({ ok: false, error: "duplicate" });
    expect(renameBody(store, "b9", "x")).toEqual({ ok: false, reason: "not_found", id: "b9" });
    expect(store.undo()).toBe(true);
    expect(store.getSnapshot().components[0]?.bodies[0]?.name).toBe("Körper1");
  });

  it("a deleted step's name is not given out again by the default names", () => {
    const doc = fixture();
    expect(nextNumber(doc, "sketch")).toBe(4);
    const plan = planDelete(doc, ["f5"]);
    if (!plan.ok) throw new Error("refused");
    // Skizze1 and Skizze2 are left: the count would say 3, which is a free name here; with Skizze2 only it must still not say 2.
    expect(nextNumber(plan.doc, "sketch")).toBe(3);
    const gap = { ...doc, timeline: doc.timeline.filter((f) => f.id !== "f1" && f.id !== "f2" && f.id !== "f3" && f.id !== "f4") };
    expect(nextNumber(gap, "sketch")).toBe(4);
    expect(nextNumber(gap, "extrude")).toBe(5);
    const bodiesGone = { ...doc, components: [{ ...doc.components[0]!, bodies: [body("b2", "Körper2", "f6")] }] };
    expect(nextBodyNumber(bodiesGone)).toBe(3);
    expect(nextBodyNumber(doc)).toBe(3);
    expect(trailingNumber("Skizze12")).toBe(12);
    expect(trailingNumber("Grundriss")).toBe(0);
    expect(trailingNumber("Kreis 7 ")).toBe(7);
  });
});

describe("the file text", () => {
  it("keeps the switch and the marker, and refuses a marker that names no step", () => {
    const doc = { ...withSuppressed(fixture(), ["f2"], true), rollbackBefore: "f5" };
    const back = JSON.parse(serializeDocument(doc)) as HalfCubeDocument;
    expect(back.rollbackBefore).toBe("f5");
    expect(back.timeline.find((f) => f.id === "f2")).toMatchObject({ suppressed: true });
    expect(back.timeline.find((f) => f.id === "f1")).not.toHaveProperty("suppressed");
    expect(documentProblems(back)).toEqual([]);
    expect(documentProblems({ ...doc, rollbackBefore: "f99" })).toEqual(['document.rollbackBefore names "f99", which is no step of the timeline.']);
  });
});
