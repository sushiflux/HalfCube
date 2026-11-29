// Editing the saved views: adding a view without a key, renaming, updating the camera, giving a view another key and deleting it,
// each as one undo step; recognising that the camera stands on a view; the name rules and the limit of the list.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { NamedView, ViewPose } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import {
  addView,
  assignViewKey,
  deleteView,
  MAX_NAMED_VIEWS,
  MAX_VIEW_NAME_LENGTH,
  nextFreeKey,
  nextViewName,
  poseMatches,
  renameView,
  saveViewOnKey,
  updateViewPose,
  viewNameIssue,
  viewsAtPose,
  viewsOf,
} from "../../../app/src/document/views.ts";

const pose = (over: Partial<ViewPose> = {}): ViewPose => ({
  target: { x: 0, y: 0, z: 0 },
  eye: { x: 100, y: -100, z: 80 },
  up: { x: 0, y: 0, z: 1 },
  projection: "perspective",
  orthoHeight: 120,
  ...over,
});

const store = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-views-edit" }));

/** Undo steps in the store, counted by undoing until nothing is left (and redoing back). */
function undoDepth(s: DocumentStore): number {
  let n = 0;
  while (s.undo()) n += 1;
  for (let i = 0; i < n; i++) s.redo();
  return n;
}

describe("addView", () => {
  it("adds a view without a key as one undo step and marks the document changed", () => {
    const s = store();
    const r = addView(s, pose(), "  Lüftung  ");
    expect(r).toMatchObject({ ok: true, view: { id: "v1", name: "Lüftung", key: null } });
    expect(viewsOf(s.getSnapshot())).toHaveLength(1);
    expect(s.isDirty).toBe(true);
    expect(undoDepth(s)).toBe(1);
    s.undo();
    expect(s.getSnapshot().views).toBeUndefined();
  });

  it("refuses an empty or a too long name and a pose the camera cannot take, and commits nothing", () => {
    const s = store();
    expect(addView(s, pose(), "   ")).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(addView(s, pose(), "x".repeat(MAX_VIEW_NAME_LENGTH + 1))).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(addView(s, pose({ eye: { x: 0, y: 0, z: 0 } }), "A")).toMatchObject({ ok: false, reason: "invalid_pose" });
    expect(s.canUndo).toBe(false);
  });

  it("accepts a name of exactly the longest length", () => {
    const s = store();
    expect(addView(s, pose(), "x".repeat(MAX_VIEW_NAME_LENGTH)).ok).toBe(true);
  });

  it("refuses the view after the last one that fits, for a key as well", () => {
    const s = store();
    for (let i = 0; i < MAX_NAMED_VIEWS; i++) expect(addView(s, pose(), `Ansicht ${i + 1}`).ok).toBe(true);
    expect(addView(s, pose(), "Zu viel")).toEqual({ ok: false, reason: "too_many", limit: MAX_NAMED_VIEWS });
    expect(saveViewOnKey(s, "3", pose())).toEqual({ ok: false, reason: "too_many", limit: MAX_NAMED_VIEWS });
    expect(viewsOf(s.getSnapshot())).toHaveLength(MAX_NAMED_VIEWS);
    // A view that exists on the key can still be updated when the list is full.
    const full = store();
    saveViewOnKey(full, "3", pose());
    for (let i = 1; i < MAX_NAMED_VIEWS; i++) addView(full, pose(), `Ansicht ${i}`);
    expect(saveViewOnKey(full, "3", pose({ orthoHeight: 7 }))).toMatchObject({ ok: true, created: false, changed: true });
  });
});

describe("renameView", () => {
  it("renames one view, trimmed, as one undo step; the other fields stay", () => {
    const s = store();
    saveViewOnKey(s, "2", pose(), { name: "Alt" });
    const r = renameView(s, "v1", "  Neu ");
    expect(r).toMatchObject({ ok: true, changed: true, view: { id: "v1", name: "Neu", key: "2" } });
    expect(viewsOf(s.getSnapshot())).toEqual([{ id: "v1", name: "Neu", key: "2", pose: pose() }]);
    expect(undoDepth(s)).toBe(2);
    s.undo();
    expect(viewsOf(s.getSnapshot())[0]?.name).toBe("Alt");
  });

  it("changes nothing for the same name (no undo step, the document stays clean)", () => {
    const s = store();
    saveViewOnKey(s, "2", pose(), { name: "Alt" });
    s.markSaved();
    expect(renameView(s, "v1", " Alt ")).toMatchObject({ ok: true, changed: false });
    expect(s.isDirty).toBe(false);
    expect(undoDepth(s)).toBe(1);
  });

  it("refuses an empty name, a too long one and an unknown id", () => {
    const s = store();
    addView(s, pose(), "A");
    expect(renameView(s, "v1", "")).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(renameView(s, "v1", "x".repeat(MAX_VIEW_NAME_LENGTH + 1))).toMatchObject({ ok: false, reason: "invalid_name" });
    expect(renameView(s, "v9", "B")).toEqual({ ok: false, reason: "not_found", id: "v9" });
    expect(viewsOf(s.getSnapshot())[0]?.name).toBe("A");
  });

  it("allows two views with the same name (a name is a label, the id is what counts)", () => {
    const s = store();
    addView(s, pose(), "A");
    addView(s, pose(), "B");
    expect(renameView(s, "v2", "A").ok).toBe(true);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });
});

describe("updateViewPose", () => {
  it("moves the view to the new camera and keeps id, name and key", () => {
    const s = store();
    saveViewOnKey(s, "4", pose(), { name: "Vorn" });
    const next = pose({ eye: { x: 5, y: 6, z: 7 } });
    expect(updateViewPose(s, "v1", next)).toMatchObject({ ok: true, changed: true });
    expect(viewsOf(s.getSnapshot())).toEqual([{ id: "v1", name: "Vorn", key: "4", pose: next }]);
    expect(undoDepth(s)).toBe(2);
  });

  it("changes nothing for the pose it has, and refuses an unknown id and a pose that cannot be set", () => {
    const s = store();
    addView(s, pose(), "A");
    s.markSaved();
    expect(updateViewPose(s, "v1", pose())).toMatchObject({ ok: true, changed: false });
    expect(s.isDirty).toBe(false);
    expect(updateViewPose(s, "v7", pose())).toEqual({ ok: false, reason: "not_found", id: "v7" });
    expect(updateViewPose(s, "v1", pose({ orthoHeight: 0 }))).toMatchObject({ ok: false, reason: "invalid_pose" });
  });
});

describe("assignViewKey", () => {
  const withThree = () => {
    const s = store();
    saveViewOnKey(s, "1", pose(), { name: "Eins" });
    saveViewOnKey(s, "2", pose({ orthoHeight: 10 }), { name: "Zwei" });
    addView(s, pose({ orthoHeight: 20 }), "Ohne");
    return s;
  };
  const keys = (s: DocumentStore) => viewsOf(s.getSnapshot()).map((v) => [v.name, v.key]);

  it("gives a view without a key a free key as one undo step", () => {
    const s = withThree();
    const r = assignViewKey(s, "v3", "5");
    expect(r).toMatchObject({ ok: true, changed: true, displaced: null, view: { name: "Ohne", key: "5" } });
    expect(keys(s)).toEqual([["Eins", "1"], ["Zwei", "2"], ["Ohne", "5"]]);
    s.undo();
    expect(keys(s)).toEqual([["Eins", "1"], ["Zwei", "2"], ["Ohne", null]]);
  });

  it("takes the key from the view that was on it, which stays without a key, in the same undo step", () => {
    const s = withThree();
    const before = undoDepth(s);
    const r = assignViewKey(s, "v3", "1");
    expect(r).toMatchObject({ ok: true, changed: true, view: { name: "Ohne", key: "1" }, displaced: { name: "Eins", key: null } });
    expect(keys(s)).toEqual([["Eins", null], ["Zwei", "2"], ["Ohne", "1"]]);
    expect(undoDepth(s)).toBe(before + 1);
    expect(documentProblems(s.getSnapshot())).toEqual([]);
    s.undo();
    expect(keys(s)).toEqual([["Eins", "1"], ["Zwei", "2"], ["Ohne", null]]);
  });

  it("moves a view from one key to another and frees the old one", () => {
    const s = withThree();
    assignViewKey(s, "v1", "9");
    expect(keys(s)).toEqual([["Eins", "9"], ["Zwei", "2"], ["Ohne", null]]);
  });

  it("takes the key away with null, and changes nothing when the view has that key already", () => {
    const s = withThree();
    expect(assignViewKey(s, "v1", null)).toMatchObject({ ok: true, changed: true, view: { key: null } });
    expect(assignViewKey(s, "v3", null)).toMatchObject({ ok: true, changed: false });
    const depth = undoDepth(s);
    expect(assignViewKey(s, "v2", "2")).toMatchObject({ ok: true, changed: false });
    expect(undoDepth(s)).toBe(depth);
  });

  it("answers not_found for an unknown id", () => {
    expect(assignViewKey(withThree(), "v9", "3")).toEqual({ ok: false, reason: "not_found", id: "v9" });
  });
});

describe("deleteView", () => {
  it("removes the view and with it its key, as one undo step; undo brings it back in the same place", () => {
    const s = store();
    saveViewOnKey(s, "1", pose(), { name: "Eins" });
    saveViewOnKey(s, "2", pose(), { name: "Zwei" });
    addView(s, pose(), "Drei");
    expect(deleteView(s, "v2")).toMatchObject({ ok: true, view: { name: "Zwei", key: "2" } });
    expect(viewsOf(s.getSnapshot()).map((v) => v.name)).toEqual(["Eins", "Drei"]);
    s.undo();
    expect(viewsOf(s.getSnapshot()).map((v) => v.name)).toEqual(["Eins", "Zwei", "Drei"]);
    s.redo();
    expect(viewsOf(s.getSnapshot()).map((v) => v.name)).toEqual(["Eins", "Drei"]);
  });

  it("leaves a document without the field after the last view, like one that never had views", () => {
    const s = store();
    addView(s, pose(), "A");
    deleteView(s, "v1");
    expect(s.getSnapshot().views).toBeUndefined();
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });

  it("answers not_found for an unknown id and commits nothing", () => {
    const s = store();
    expect(deleteView(s, "v1")).toEqual({ ok: false, reason: "not_found", id: "v1" });
    expect(s.canUndo).toBe(false);
  });
});

describe("nextViewName", () => {
  const view = (id: string, name: string): NamedView => ({ id, name, key: null, pose: pose() });

  it("counts on from the number of views", () => {
    expect(nextViewName([], "Ansicht")).toBe("Ansicht 1");
    expect(nextViewName([view("v1", "A"), view("v2", "B"), view("v3", "C"), view("v4", "D")], "Ansicht")).toBe("Ansicht 5");
  });

  it("skips a name that a view carries already", () => {
    expect(nextViewName([view("v1", "Ansicht 2"), view("v2", "Ansicht 3")], "Ansicht")).toBe("Ansicht 4");
  });
});

describe("default names stay unique (regression: two views were both called \"Ansicht 1\")", () => {
  it("never repeats a name when a view is added, then one is saved on a key, then the key is taken away and saved again", () => {
    const s = store();
    const name = () => nextViewName(viewsOf(s.getSnapshot()), "Ansicht");
    const a = addView(s, pose(), name());
    expect(a).toMatchObject({ ok: true });
    saveViewOnKey(s, "1", pose({ eye: { x: 5, y: 5, z: 5 } }), { name: name() });
    if (a.ok) assignViewKey(s, a.view.id, "2");
    const k1 = viewsOf(s.getSnapshot()).find((v) => v.key === "1");
    if (k1) assignViewKey(s, k1.id, null);
    saveViewOnKey(s, "1", pose({ eye: { x: 7, y: 7, z: 7 } }), { name: name() });
    saveViewOnKey(s, "3", pose({ eye: { x: 8, y: 8, z: 8 } }));
    const names = viewsOf(s.getSnapshot()).map((v) => v.name);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("nextFreeKey", () => {
  const on = (...keys: (NamedView["key"])[]): NamedView[] => keys.map((key, i) => ({ id: `v${i}`, name: `N${i}`, key, pose: pose() }));

  it("takes 1 to 9 in order, then 0, and none when all ten are taken", () => {
    expect(nextFreeKey([])).toBe("1");
    expect(nextFreeKey(on("1", "2"))).toBe("3");
    expect(nextFreeKey(on("1", "3"))).toBe("2");
    expect(nextFreeKey(on("1", "2", "3", "4", "5", "6", "7", "8", "9"))).toBe("0");
    expect(nextFreeKey(on("1", "2", "3", "4", "5", "6", "7", "8", "9", "0"))).toBeNull();
  });

  it("ignores views without a key", () => {
    expect(nextFreeKey(on(null, null))).toBe("1");
  });
});

describe("viewNameIssue", () => {
  it("tells an empty name, a name of only spaces and a too long one apart from a good one", () => {
    expect(viewNameIssue("")).toBe("empty");
    expect(viewNameIssue("   ")).toBe("empty");
    expect(viewNameIssue("x".repeat(MAX_VIEW_NAME_LENGTH))).toBeNull();
    expect(viewNameIssue("x".repeat(MAX_VIEW_NAME_LENGTH + 1))).toBe("too_long");
    expect(viewNameIssue("Halter von oben")).toBeNull();
  });

  it("is part of the document rules: a file with a too long name is refused", () => {
    const s = store();
    addView(s, pose(), "A");
    const doc = s.getSnapshot();
    const bad = { ...doc, views: [{ ...doc.views![0]!, name: "y".repeat(MAX_VIEW_NAME_LENGTH + 1) }] };
    expect(documentProblems(bad).join(" ")).toContain("a name has at most");
  });
});

describe("poseMatches and viewsAtPose", () => {
  it("matches the same pose and one that differs only by rounding", () => {
    expect(poseMatches(pose(), pose())).toBe(true);
    expect(poseMatches(pose(), pose({ eye: { x: 100 + 1e-9, y: -100, z: 80 } }))).toBe(true);
    expect(poseMatches(pose(), pose({ up: { x: 0, y: 1e-9, z: 1 } }))).toBe(true);
  });

  it("does not match another place, direction, projection or zoom", () => {
    expect(poseMatches(pose(), pose({ eye: { x: 101, y: -100, z: 80 } }))).toBe(false);
    expect(poseMatches(pose(), pose({ target: { x: 0.01, y: 0, z: 0 } }))).toBe(false);
    expect(poseMatches(pose(), pose({ up: { x: 0.1, y: 0, z: 1 } }))).toBe(false);
    expect(poseMatches(pose(), pose({ projection: "orthographic" }))).toBe(false);
    expect(poseMatches(pose({ projection: "orthographic" }), pose({ projection: "orthographic", orthoHeight: 121 }))).toBe(false);
  });

  it("looks only at the direction of the eye in an orthographic view, not at its distance", () => {
    const a = pose({ projection: "orthographic", eye: { x: 100, y: 0, z: 0.5 }, up: { x: 0, y: 0, z: 1 } });
    const farther = { ...a, eye: { x: 400, y: 0, z: 2 } };
    expect(poseMatches(a, farther)).toBe(true);
    expect(poseMatches(a, { ...a, eye: { x: 100, y: 5, z: 0.5 } })).toBe(false);
  });

  it("finds every view the camera stands on", () => {
    const s = store();
    saveViewOnKey(s, "1", pose());
    addView(s, pose(), "Gleiche Stelle");
    addView(s, pose({ eye: { x: 0, y: -300, z: 20 } }), "Woanders");
    expect([...viewsAtPose(viewsOf(s.getSnapshot()), pose())].sort()).toEqual(["v1", "v2"]);
    expect([...viewsAtPose(viewsOf(s.getSnapshot()), pose({ eye: { x: 1, y: 2, z: 3 } }))]).toEqual([]);
  });
});
