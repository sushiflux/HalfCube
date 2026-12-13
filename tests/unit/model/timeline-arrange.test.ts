// Moving steps and grouping them (model/timeline-edit.ts planMove and moveSteps, model/timeline-groups.ts, document/step-groups.ts): which moves the rules
// allow and refuse and with which sentence parts, what a group keeps through edits, that each action is exactly one undo step, and that the document with
// groups is valid, round-trips through serialize, and is the same document as one without them for everything but the groups.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { groupOfStep, groupSpan, MAX_GROUP_NAME_CHARS, settleStepGroups, stepGroupProblems } from "../../../app/src/document/step-groups.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { deleteSteps, MAX_NAME_LENGTH, moveSteps, planMove, rollTo, stepNameError } from "../../../app/src/model/timeline-edit.ts";
import { canGroup, freeGroupName, groupNameError, makeGroup, renameGroup, ungroup } from "../../../app/src/model/timeline-groups.ts";
import { fixture, sketch } from "./timeline-fixture.ts";

const ids = (doc: HalfCubeDocument): string[] => doc.timeline.map((f) => f.id);
describe("moving steps", () => {
  it("puts an independent chain in front of another: the order changes, nothing else", () => {
    const doc = fixture();
    const plan = planMove(doc, ["f5", "f6", "f7"], "f1");
    expect(plan).toMatchObject({ ok: true, changed: true, firstChanged: "f5" });
    if (!plan.ok) return;
    expect(ids(plan.doc)).toEqual(["f5", "f6", "f7", "f1", "f2", "f3", "f4"]);
    expect(plan.doc.timeline[0]).toBe(doc.timeline[4]);
    expect(documentProblems(plan.doc)).toEqual([]);
  });

  it("moves a single step to the end with before = null, and refuses it for a step others build on", () => {
    const plan = planMove(fixture(), ["f4"], null);
    expect(plan.ok && ids(plan.doc)).toEqual(["f1", "f2", "f3", "f5", "f6", "f7", "f4"]);
    expect(planMove(fixture(), ["f5"], null)).toMatchObject({ ok: false, refusal: { reason: "needed_by", id: "f5", blocker: "f6" } });
  });

  it("answers 'the same place' for a move that changes nothing", () => {
    const doc = fixture();
    expect(planMove(doc, ["f3"], "f4")).toMatchObject({ ok: true, changed: false, firstChanged: null });
    expect(planMove(doc, ["f3"], "f3")).toMatchObject({ ok: true, changed: false });
    expect(planMove(doc, ["f7"], null)).toMatchObject({ ok: true, changed: false });
  });

  it("refuses a step in front of something it builds on, naming both", () => {
    const doc = fixture();
    // The extrusion f2 builds on the sketch f1.
    expect(planMove(doc, ["f2"], "f1")).toEqual({ ok: false, refusal: { reason: "needs_step", id: "f2", blocker: "f1" } });
    // Sketch f3 sits on the end face of f2's body.
    expect(planMove(doc, ["f3"], "f2")).toMatchObject({ ok: false, refusal: { reason: "needs_step", id: "f3", blocker: "f2" } });
  });

  it("refuses a step behind something that builds on it, naming both", () => {
    const doc = fixture();
    expect(planMove(doc, ["f1"], "f4")).toMatchObject({ ok: false, refusal: { reason: "needed_by", blocker: "f2" } });
    expect(planMove(doc, ["f1"], null)).toMatchObject({ ok: false, refusal: { reason: "needed_by" } });
  });

  it("refuses to move steps that do not stand together, and ids that do not exist", () => {
    const doc = fixture();
    expect(planMove(doc, ["f1", "f3"], null)).toMatchObject({ ok: false, refusal: { reason: "not_adjacent" } });
    expect(planMove(doc, ["zz"], null)).toEqual({ ok: false, refusal: { reason: "not_found", id: "zz" } });
    expect(planMove(doc, ["f1"], "zz")).toEqual({ ok: false, refusal: { reason: "not_found", id: "zz" } });
  });

  it("moves only with the marker at the end", () => {
    const store = new DocumentStore(fixture());
    rollTo(store, "f4");
    expect(planMove(store.getSnapshot(), ["f5"], "f1")).toEqual({ ok: false, refusal: { reason: "marker_not_at_end" } });
    rollTo(store, null);
    expect(planMove(store.getSnapshot(), ["f5"], "f1").ok).toBe(true);
  });

  it("counts a formula that uses a dimension of another step as a dependency", () => {
    const base = fixture();
    const timeline = [...base.timeline];
    timeline[0] = sketch("f1", "Skizze1", {}, { number: 0 });
    timeline[4] = sketch("f5", "Skizze3", {}, { number: 1, value: { value: 5, unit: "mm", expression: "d0 / 2" } });
    const doc: HalfCubeDocument = { ...base, nextParameter: 2, timeline };
    expect(documentProblems(doc)).toEqual([]);
    // Without the formula the second chain may stand first; with it Skizze3 reads a dimension of Skizze1 and must stay behind it.
    expect(planMove(base, ["f5", "f6", "f7"], "f1").ok).toBe(true);
    expect(planMove(doc, ["f5", "f6", "f7"], "f1")).toMatchObject({ ok: false, refusal: { reason: "needs_step", id: "f5", blocker: "f1" } });
  });

  it("is one undo step, and a refused move leaves no step", () => {
    const store = new DocumentStore(fixture());
    const before = store.getSnapshot();
    expect(moveSteps(store, ["f2"], "f1").ok).toBe(false);
    expect(store.canUndo).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    expect(moveSteps(store, ["f5", "f6", "f7"], "f1")).toMatchObject({ ok: true, changed: true });
    expect(ids(store.getSnapshot())).toEqual(["f5", "f6", "f7", "f1", "f2", "f3", "f4"]);
    store.undo();
    expect(ids(store.getSnapshot())).toEqual(["f1", "f2", "f3", "f4", "f5", "f6", "f7"]);
    expect(store.canUndo).toBe(false);
    store.redo();
    expect(ids(store.getSnapshot())).toEqual(["f5", "f6", "f7", "f1", "f2", "f3", "f4"]);
  });
});

describe("groups", () => {
  const grouped = (): DocumentStore => {
    const store = new DocumentStore(fixture());
    expect(makeGroup(store, ["f1", "f2"], { name: "Basis" }).ok).toBe(true);
    return store;
  };

  it("makes a group of neighbours as one undo step, with an id from the counter", () => {
    const store = new DocumentStore(fixture());
    const result = makeGroup(store, ["f2", "f1"], { name: "  Basis " });
    expect(result).toMatchObject({ ok: true, group: { name: "Basis", steps: ["f1", "f2"] } });
    const doc = store.getSnapshot();
    expect(doc.stepGroups).toHaveLength(1);
    expect(doc.stepGroups?.[0]?.id).toMatch(/^g\d+$/);
    expect(doc.nextId).toBeGreaterThan(fixture().nextId);
    expect(documentProblems(doc)).toEqual([]);
    expect(groupOfStep(doc, "f2")?.name).toBe("Basis");
    expect(groupSpan(doc, doc.stepGroups![0]!)).toEqual({ first: 0, last: 1 });
    store.undo();
    expect(store.getSnapshot().stepGroups).toBeUndefined();
    expect(store.canUndo).toBe(false);
  });

  it("refuses steps that are not neighbours, naming the step in between, and too few steps", () => {
    const doc = fixture();
    expect(canGroup(doc, ["f1", "f3"])).toEqual({ ok: false, refusal: { reason: "not_adjacent", left: "f1", right: "f3", between: "f2" } });
    expect(canGroup(doc, ["f1"])).toEqual({ ok: false, refusal: { reason: "too_few" } });
    expect(canGroup(doc, ["f1", "zz"])).toMatchObject({ ok: false, refusal: { reason: "not_found" } });
  });

  it("refuses a step that is in a group already", () => {
    const store = grouped();
    expect(canGroup(store.getSnapshot(), ["f2", "f3"])).toMatchObject({ ok: false, refusal: { reason: "in_group", id: "f2" } });
  });

  it("gives the first free default name among steps and groups", () => {
    const store = new DocumentStore(fixture());
    expect(freeGroupName(store.getSnapshot(), "Gruppe")).toBe("Gruppe1");
    makeGroup(store, ["f1", "f2"], { base: "Gruppe" });
    expect(store.getSnapshot().stepGroups?.[0]?.name).toBe("Gruppe1");
    expect(freeGroupName(store.getSnapshot(), "Gruppe")).toBe("Gruppe2");
    expect(freeGroupName(store.getSnapshot(), "Skizze")).toBe("Skizze4");
  });

  it("refuses a name that another group or a step has, is empty, too long or has a line break", () => {
    const store = grouped();
    const doc = store.getSnapshot();
    expect(groupNameError(doc, "basis")).toBe("duplicate");
    expect(groupNameError(doc, "Skizze1")).toBe("duplicate");
    expect(groupNameError(doc, " ")).toBe("empty");
    expect(groupNameError(doc, "x".repeat(MAX_NAME_LENGTH + 1))).toBe("tooLong");
    expect(groupNameError(doc, "a\nb")).toBe("control");
    // A step cannot take a group's name either.
    expect(stepNameError(doc, "Basis", "f3")).toBe("duplicate");
    // The group itself may keep its own name.
    expect(groupNameError(doc, "Basis", doc.stepGroups![0]!.id)).toBeNull();
    expect(MAX_GROUP_NAME_CHARS).toBe(MAX_NAME_LENGTH);
  });

  it("renames as one undo step; the same name again is no change", () => {
    const store = grouped();
    const id = store.getSnapshot().stepGroups![0]!.id;
    expect(renameGroup(store, id, "Grundkörper")).toEqual({ ok: true, changed: true, name: "Grundkörper" });
    expect(renameGroup(store, id, "Grundkörper")).toEqual({ ok: true, changed: false, name: "Grundkörper" });
    expect(renameGroup(store, id, "Skizze3")).toMatchObject({ ok: false, reason: "name", error: "duplicate" });
    expect(renameGroup(store, "zz", "A")).toEqual({ ok: false, reason: "not_found", id: "zz" });
    store.undo();
    expect(store.getSnapshot().stepGroups?.[0]?.name).toBe("Basis");
    store.undo();
    expect(store.getSnapshot().stepGroups).toBeUndefined();
  });

  it("takes a group apart as one undo step; the steps stay as they are", () => {
    const store = grouped();
    const withGroup = store.getSnapshot();
    expect(ungroup(store, withGroup.stepGroups![0]!.id)).toEqual({ ok: true, name: "Basis", steps: ["f1", "f2"] });
    expect(store.getSnapshot().stepGroups).toBeUndefined();
    expect(store.getSnapshot().timeline).toBe(withGroup.timeline);
    store.undo();
    expect(store.getSnapshot().stepGroups).toHaveLength(1);
  });

  it("keeps the group through a delete of a member and drops it when it has no step left", () => {
    const store = grouped();
    deleteSteps(store, ["f2", "f3", "f4"]);
    expect(store.getSnapshot().stepGroups?.[0]?.steps).toEqual(["f1"]);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    deleteSteps(store, ["f1"]);
    expect(store.getSnapshot().stepGroups).toBeUndefined();
  });

  it("a step added inside a group at the marker joins it", () => {
    const base = fixture();
    const doc: HalfCubeDocument = { ...base, stepGroups: [{ id: "g1", name: "Basis", steps: ["f1", "f3"] }] };
    // The members are not neighbours: the document as it is claims a group that is not one run ...
    expect(stepGroupProblems(doc).join("\n")).toMatch(/directly after/);
    // ... which the store's settling repairs when something is committed: the step in between joins.
    const store = new DocumentStore({ ...base, stepGroups: [{ id: "g1", name: "Basis", steps: ["f1", "f2"] }] });
    store.commit((d) => ({ ...d, stepGroups: [{ id: "g1", name: "Basis", steps: ["f1", "f2", "f3"] }] }));
    expect(store.getSnapshot().stepGroups?.[0]?.steps).toEqual(["f1", "f2", "f3"]);
    const settled = settleStepGroups({ ...base, stepGroups: [{ id: "g1", name: "Basis", steps: ["f1", "f3"] }] });
    expect(settled.stepGroups?.[0]?.steps).toEqual(["f1", "f2", "f3"]);
  });

  it("refuses to leave a group or to enter another, and moves the whole group as one block", () => {
    const store = new DocumentStore(fixture());
    makeGroup(store, ["f3", "f4"], { name: "Zweite" });
    const doc = store.getSnapshot();
    const group = doc.stepGroups![0]!.id;
    // A foreign step may not stand between the members, nor may a member leave.
    expect(planMove(doc, ["f5"], "f4")).toMatchObject({ ok: false, refusal: { reason: "enters_group", id: "f5", group } });
    expect(planMove(doc, ["f4"], null)).toMatchObject({ ok: false, refusal: { reason: "leaves_group", id: "f4", group } });
    // The whole group may move as one block, and stays together.
    const plan = planMove(doc, ["f3", "f4"], null);
    expect(plan).toMatchObject({ ok: true, changed: true });
    expect(plan.ok && ids(plan.doc)).toEqual(["f1", "f2", "f5", "f6", "f7", "f3", "f4"]);
    expect(plan.ok && stepGroupProblems(plan.doc)).toEqual([]);
  });
});

describe("the document with groups", () => {
  it("round-trips through serialize and parse, and without groups there is no stepGroups member", () => {
    const store = new DocumentStore(fixture());
    expect(serializeDocument(store.getSnapshot())).not.toContain("stepGroups");
    makeGroup(store, ["f1", "f2"], { name: "Basis" });
    const text = serializeDocument(store.getSnapshot());
    expect(text).toContain("stepGroups");
    expect(JSON.parse(text)).toEqual(JSON.parse(serializeDocument(store.getSnapshot())));
    expect(JSON.parse(text).stepGroups).toEqual([{ id: store.getSnapshot().stepGroups![0]!.id, name: "Basis", steps: ["f1", "f2"] }]);
    const probe = new DocumentStore(JSON.parse(text) as HalfCubeDocument);
    expect(documentProblems(probe.getSnapshot())).toEqual([]);
    expect(serializeDocument(probe.getSnapshot())).toBe(text);
  });

  it("finds a group that names a step that is not there, two groups with one step, and a double name", () => {
    const base = fixture();
    const bad = (groups: HalfCubeDocument["stepGroups"]) => stepGroupProblems({ ...base, stepGroups: groups });
    expect(bad([{ id: "g1", name: "A", steps: ["f1", "zz"] }]).join()).toMatch(/no step/);
    expect(bad([{ id: "g1", name: "A", steps: ["f1", "f2"] }, { id: "g2", name: "B", steps: ["f2", "f3"] }]).join()).toMatch(/at most one group/);
    expect(bad([{ id: "g1", name: "A", steps: ["f1", "f2"] }, { id: "g2", name: "a", steps: ["f3", "f4"] }]).join()).toMatch(/unique/);
    expect(bad([{ id: "g1", name: "A", steps: [] }]).join()).toMatch(/no steps/);
    expect(bad([{ id: "g1", name: "A", steps: ["f2", "f1"] }]).join()).toMatch(/directly after/);
    expect(bad([{ id: "g1", name: "A", steps: ["f1", "f2"] }])).toEqual([]);
  });

  it("is checked by the document rules too: a step id may not be a group id", () => {
    const base = fixture();
    expect(documentProblems({ ...base, stepGroups: [{ id: "g1", name: "A", steps: ["f1", "f2"] }, { id: "g1", name: "B", steps: ["f3", "f4"] }] }).join()).toMatch(/g1/);
  });
});

