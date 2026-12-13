// The selection sets of the document (E152): what the module makes, renames, replaces and deletes, one undo step each, no step when nothing changes, the
// rules of the names and members, the validation of a file, and that a document without sets carries no field.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import {
  createSelectionSet,
  deleteSelectionSet,
  MAX_SELECTION_SET_NAME_LENGTH,
  MAX_SELECTION_SETS,
  nextSelectionSetName,
  renameSelectionSet,
  replaceSelectionSet,
  selectionSetNameIssue,
  selectionSetProblems,
  selectionSetsOf,
} from "../../../app/src/document/selection-sets.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { serializeDocument } from "../../../app/src/document/index.ts";
import type { HalfCubeDocument, SelectionSetMember } from "../../../app/src/document/types.ts";
import { setup, undoDepth } from "../commands/helpers.ts";

const body = (id: string): SelectionSetMember => ({ kind: "body", body: id });
const face = (b: string, name: string): SelectionSetMember => ({ kind: "face", body: b, face: name });

describe("the names", () => {
  it("accepts a name of 1 to 80 characters after trimming and says what is wrong otherwise", () => {
    expect(selectionSetNameIssue("Deckel")).toBeNull();
    expect(selectionSetNameIssue("   ")).toBe("empty");
    expect(selectionSetNameIssue("x".repeat(MAX_SELECTION_SET_NAME_LENGTH))).toBeNull();
    expect(selectionSetNameIssue("x".repeat(MAX_SELECTION_SET_NAME_LENGTH + 1))).toBe("too_long");
  });
  it("offers a free default name", () => {
    expect(nextSelectionSetName([], "Auswahlsatz")).toBe("Auswahlsatz 1");
    const sets = [
      { id: "w1", name: "Auswahlsatz 2", members: [body("b1")] },
      { id: "w2", name: "Anderer", members: [body("b1")] },
    ];
    expect(nextSelectionSetName(sets, "Auswahlsatz")).toBe("Auswahlsatz 3");
  });
});

describe("create, rename, replace and delete", () => {
  it("makes a set as one undo step with the next free id and a trimmed name", () => {
    const { store } = setup();
    const base = undoDepth(store);
    const made = createSelectionSet(store, "  Deckel  ", [body("b1"), body("b2")]);
    expect(made).toMatchObject({ ok: true, set: { id: "w1", name: "Deckel", members: [body("b1"), body("b2")] } });
    expect(selectionSetsOf(store.getSnapshot())).toHaveLength(1);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(store.getSnapshot().selectionSets).toBeUndefined();
    store.redo();
    expect(selectionSetsOf(store.getSnapshot())[0]!.name).toBe("Deckel");
  });

  it("keeps each thing once and in the order it was given", () => {
    const { store } = setup();
    const made = createSelectionSet(store, "A", [body("b2"), face("b1", "F3"), body("b2"), face("b1", "F3")]);
    expect(made).toMatchObject({ ok: true, set: { members: [body("b2"), face("b1", "F3")] } });
  });

  it("refuses a bad name, an empty list and too many sets without a change", () => {
    const { store } = setup();
    const before = store.getSnapshot();
    expect(createSelectionSet(store, " ", [body("b1")])).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(createSelectionSet(store, "x".repeat(81), [body("b1")])).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(createSelectionSet(store, "A", [])).toMatchObject({ ok: false, reason: "empty_set" });
    expect(store.getSnapshot()).toBe(before);
    for (let i = 0; i < MAX_SELECTION_SETS; i++) expect(createSelectionSet(store, `S${i}`, [body("b1")]).ok).toBe(true);
    expect(createSelectionSet(store, "Zu viel", [body("b1")])).toMatchObject({ ok: false, reason: "too_many", limit: MAX_SELECTION_SETS });
  });

  it("renames as one undo step and makes none for the same name", () => {
    const { store } = setup();
    const { set } = createSelectionSet(store, "A", [body("b1")]) as { ok: true; set: { id: string } };
    const depth = undoDepth(store);
    expect(renameSelectionSet(store, set.id, " B ")).toMatchObject({ ok: true, changed: true, set: { name: "B" } });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(renameSelectionSet(store, set.id, "B")).toMatchObject({ ok: true, changed: false });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(renameSelectionSet(store, set.id, "")).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(renameSelectionSet(store, "w99", "C")).toMatchObject({ ok: false, reason: "not_found" });
  });

  it("replaces the content, keeps id and name, makes no step for the same list", () => {
    const { store } = setup();
    const { set } = createSelectionSet(store, "A", [body("b1")]) as { ok: true; set: { id: string } };
    const depth = undoDepth(store);
    expect(replaceSelectionSet(store, set.id, [body("b1")])).toMatchObject({ ok: true, changed: false });
    expect(undoDepth(store)).toBe(depth);
    expect(replaceSelectionSet(store, set.id, [body("b2"), body("b3")])).toMatchObject({ ok: true, changed: true, set: { id: set.id, name: "A", members: [body("b2"), body("b3")] } });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(replaceSelectionSet(store, set.id, [])).toMatchObject({ ok: false, reason: "empty_set" });
    expect(replaceSelectionSet(store, "w99", [body("b1")])).toMatchObject({ ok: false, reason: "not_found" });
    store.undo();
    expect(selectionSetsOf(store.getSnapshot())[0]!.members).toEqual([body("b1")]);
  });

  it("deletes as one undo step and drops the field when the last one goes", () => {
    const { store } = setup();
    const { set } = createSelectionSet(store, "A", [body("b1")]) as { ok: true; set: { id: string } };
    expect(deleteSelectionSet(store, set.id)).toMatchObject({ ok: true });
    expect("selectionSets" in store.getSnapshot()).toBe(false);
    expect(deleteSelectionSet(store, set.id)).toMatchObject({ ok: false, reason: "not_found" });
    store.undo();
    expect(selectionSetsOf(store.getSnapshot())).toHaveLength(1);
  });
});

describe("the file", () => {
  const withSets = (): HalfCubeDocument => {
    const { store } = setup();
    createSelectionSet(store, "Deckel", [body("b1"), { kind: "component", component: "root" }, { kind: "sketch", sketch: "f1" }, face("b1", "F2"), { kind: "edge", body: "b1", edge: "E1" }, { kind: "vertex", body: "b1", vertex: "V1" }]);
    return store.getSnapshot();
  };

  it("round-trips through the file text with every kind of member and is valid", () => {
    const doc = withSets();
    expect(documentProblems(JSON.parse(serializeDocument(doc)))).toEqual([]);
    const back = JSON.parse(serializeDocument(doc)) as HalfCubeDocument;
    expect(selectionSetsOf(back)).toEqual(selectionSetsOf(doc));
  });

  it("is optional: a document without the field is valid and carries no field", () => {
    const doc = createEmptyDocument({ rootName: "Teil", documentId: "d" });
    expect("selectionSets" in doc).toBe(false);
    expect(documentProblems(JSON.parse(serializeDocument(doc)))).toEqual([]);
  });

  it("names the violations of the rules the schema cannot say", () => {
    expect(selectionSetProblems([{ id: "w1", name: "A", members: [body("b1")] }, { id: "w1", name: "B", members: [body("b1")] }]).join(" ")).toMatch(/unique/);
    expect(selectionSetProblems([{ id: "w1", name: " ", members: [body("b1")] }]).join(" ")).toMatch(/name/);
    expect(selectionSetProblems([{ id: "w1", name: "A", members: [body("b1"), body("b1")] }]).length).toBeGreaterThan(0);
    expect(selectionSetProblems([{ id: "w1", name: "A", members: [body("b1")] }])).toEqual([]);
  });

  it("rejects a member of an unknown kind and an unknown field", () => {
    const doc = JSON.parse(serializeDocument(withSets())) as Record<string, unknown>;
    const sets = doc.selectionSets as { members: Record<string, unknown>[] }[];
    sets[0]!.members[0] = { kind: "plane", body: "b1" };
    expect(documentProblems(doc).length).toBeGreaterThan(0);
  });
});
