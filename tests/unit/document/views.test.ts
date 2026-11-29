// Saved camera views in the document: the schema and the rules around it, saving on a digit key as one undo step, and the round trip
// through the file text (serialize, parse, validate).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, NamedView, ViewPose } from "../../../app/src/document/types.ts";
import { assertValidDocument, canonicalDocument, documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { loadSessionDocument, saveSessionDocument, sessionDocumentKey } from "../../../app/src/screens/main/autosave.ts";
import { MAX_NAMED_VIEWS, poseProblems, saveViewOnKey, viewOnKey, viewProblems, viewsOf } from "../../../app/src/document/views.ts";

const pose = (over: Partial<ViewPose> = {}): ViewPose => ({
  target: { x: 0, y: 0, z: 0 },
  eye: { x: 100, y: -100, z: 80 },
  up: { x: 0, y: 0, z: 1 },
  projection: "perspective",
  orthoHeight: 120,
  ...over,
});

const view = (id: string, key: NamedView["key"], over: Partial<NamedView> = {}): NamedView => ({ id, name: `View ${id}`, key, pose: pose(), ...over });

const empty = () => createEmptyDocument({ rootName: "Teil", documentId: "doc-views" });
const withViews = (views: NamedView[]): HalfCubeDocument => ({ ...empty(), views });

describe("the views field of the document", () => {
  it("is optional: a document without it is valid and has no views", () => {
    const doc = empty();
    expect(documentProblems(doc)).toEqual([]);
    expect(viewsOf(doc)).toEqual([]);
  });

  it("accepts views on different keys, a view without a key and an orthographic pose", () => {
    const doc = withViews([view("v1", "0"), view("v2", "9", { pose: pose({ projection: "orthographic" }) }), view("v3", null), view("v4", "3")]);
    expect(documentProblems(doc)).toEqual([]);
  });

  it("refuses a key that is not a digit key", () => {
    const problems = documentProblems(withViews([view("v1", "10" as NamedView["key"])]));
    expect(problems.join(" ")).toContain("document.views[0].key");
  });

  it("refuses two views on one key and names both places", () => {
    const problems = documentProblems(withViews([view("v1", "3"), view("v2", "4"), view("v3", "3")]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("views[2].key");
    expect(problems[0]).toContain("views[0]");
  });

  it("allows many views without a key but not more than the limit", () => {
    const some = Array.from({ length: 20 }, (_, i) => view(`v${i + 1}`, null));
    expect(documentProblems(withViews(some))).toEqual([]);
    const tooMany = Array.from({ length: MAX_NAMED_VIEWS + 1 }, (_, i) => view(`v${i + 1}`, null));
    expect(viewProblems(tooMany).join(" ")).toContain(`at most ${MAX_NAMED_VIEWS}`);
    expect(documentProblems(withViews(tooMany)).join(" ")).toContain(`at most ${MAX_NAMED_VIEWS}`);
  });

  it("refuses a duplicate id and an empty name", () => {
    const problems = documentProblems(withViews([view("v1", "1"), view("v1", "2", { name: "  " })]));
    expect(problems.some((p) => p.includes("is also the id"))).toBe(true);
    expect(problems.some((p) => p.includes("name must not be empty"))).toBe(true);
  });

  it("refuses a pose the camera cannot be set to", () => {
    expect(poseProblems(pose({ eye: { x: 0, y: 0, z: 0 } }), "pose").join(" ")).toContain("same point");
    expect(poseProblems(pose({ up: { x: 0, y: 0, z: 0 } }), "pose").join(" ")).toContain("zero vector");
    // Looking straight down with Z up: up is parallel to the line of sight.
    expect(poseProblems(pose({ eye: { x: 0, y: 0, z: 50 } }), "pose").join(" ")).toContain("line of sight");
    expect(poseProblems(pose({ orthoHeight: 0 }), "pose").join(" ")).toContain("orthoHeight");
    expect(poseProblems(pose(), "pose")).toEqual([]);
    // A tilted up vector (a rolled view) is fine.
    expect(poseProblems(pose({ eye: { x: 0, y: 0, z: 50 }, up: { x: 0, y: 1, z: 0 } }), "pose")).toEqual([]);
  });

  it("refuses a pose that does not match the schema (a missing field, a wrong projection, an unknown field)", () => {
    const base = view("v1", "1");
    const missing = { ...base, pose: { ...base.pose, eye: undefined } };
    expect(documentProblems({ ...empty(), views: [missing] }).join(" ")).toContain("views[0].pose.eye is missing");
    const wrong = { ...base, pose: { ...base.pose, projection: "fisheye" } };
    expect(documentProblems({ ...empty(), views: [wrong] }).join(" ")).toContain("views[0].pose.projection must be one of");
    const extra = { ...base, colour: "red" };
    expect(documentProblems({ ...empty(), views: [extra] }).join(" ")).toContain("views[0].colour is not a field");
    expect(documentProblems({ ...empty(), views: [{ ...base, pose: { ...base.pose, target: [0, 0, 0] } }] }).join(" ")).toContain("views[0].pose.target must be of type object");
  });

  it("is checked by the store: it refuses an invalid view on commit", () => {
    const store = new DocumentStore(empty());
    expect(() => store.commit(withViews([view("v1", "3"), view("v2", "3")]))).toThrow(/a key holds at most one view/);
  });

  it("round-trips through the file text with the keys in the order of the type description", () => {
    const doc = withViews([view("v1", "3", { name: "Vorn" }), view("v2", null)]);
    // Keys deliberately in another order than the type description: the file text puts them right.
    const shuffled = { ...doc, views: doc.views!.map((v) => ({ pose: v.pose, key: v.key, name: v.name, id: v.id })) };
    const parsed: unknown = JSON.parse(serializeDocument(shuffled));
    assertValidDocument(parsed);
    expect(parsed).toEqual(canonicalDocument(doc));
    expect(Object.keys(parsed.views![0]!)).toEqual(["id", "name", "key", "pose"]);
    expect(Object.keys(parsed.views![0]!.pose)).toEqual(["target", "eye", "up", "projection", "orthoHeight"]);
    expect(Object.keys(parsed).at(-1)).toBe("views");
  });
});

describe("saveViewOnKey", () => {
  it("creates a view with the default name and a new id, as one undo step that marks the document changed", () => {
    const store = new DocumentStore(empty());
    expect(store.isDirty).toBe(false);
    const r = saveViewOnKey(store, "3", pose());
    expect(r).toMatchObject({ ok: true, created: true, changed: true });
    const doc = store.getSnapshot();
    expect(doc.views).toEqual([{ id: "v1", name: "View 3", key: "3", pose: pose() }]);
    expect(doc.nextId).toBe(2);
    expect(store.isDirty).toBe(true);
    expect(store.canUndo).toBe(true);
  });

  it("uses the name it is given for a new view and the digit 0 for key 0", () => {
    const store = new DocumentStore(empty());
    saveViewOnKey(store, "0", pose(), { name: "Ansicht 0" });
    expect(viewOnKey(store.getSnapshot(), "0")?.name).toBe("Ansicht 0");
    expect(saveViewOnKey(new DocumentStore(empty()), "0", pose())).toMatchObject({ ok: true, view: { name: "View 0" } });
  });

  it("overwrites the view on the key and keeps its id and name", () => {
    const store = new DocumentStore(empty());
    saveViewOnKey(store, "3", pose(), { name: "Vorne" });
    const second = pose({ eye: { x: 0, y: -200, z: 10 } });
    const r = saveViewOnKey(store, "3", second, { name: "Egal" });
    expect(r).toMatchObject({ ok: true, created: false, changed: true });
    expect(store.getSnapshot().views).toEqual([{ id: "v1", name: "Vorne", key: "3", pose: second }]);
  });

  it("keeps the other keys as they are", () => {
    const store = new DocumentStore(empty());
    saveViewOnKey(store, "1", pose());
    saveViewOnKey(store, "2", pose({ projection: "orthographic" }));
    saveViewOnKey(store, "1", pose({ orthoHeight: 5 }));
    expect(viewsOf(store.getSnapshot()).map((v) => [v.key, v.pose.orthoHeight, v.pose.projection])).toEqual([
      ["1", 5, "perspective"],
      ["2", 120, "orthographic"],
    ]);
  });

  it("saving the pose that is stored already changes nothing: no undo step, the document stays clean", () => {
    const store = new DocumentStore(empty());
    saveViewOnKey(store, "3", pose());
    store.markSaved();
    const before = store.getSnapshot();
    const r = saveViewOnKey(store, "3", pose());
    expect(r).toMatchObject({ ok: true, created: false, changed: false });
    expect(store.getSnapshot()).toBe(before);
    expect(store.isDirty).toBe(false);
  });

  it("undo removes a created view, undo of an overwrite brings the old pose back, redo repeats it", () => {
    const store = new DocumentStore(empty());
    saveViewOnKey(store, "3", pose());
    const second = pose({ eye: { x: 5, y: 5, z: 5 } });
    saveViewOnKey(store, "3", second);
    expect(viewOnKey(store.getSnapshot(), "3")?.pose).toEqual(second);
    store.undo();
    expect(viewOnKey(store.getSnapshot(), "3")?.pose).toEqual(pose());
    store.undo();
    expect(viewsOf(store.getSnapshot())).toEqual([]);
    store.redo();
    store.redo();
    expect(viewOnKey(store.getSnapshot(), "3")?.pose).toEqual(second);
  });

  it("never reuses a view id, also after an undo", () => {
    const store = new DocumentStore(empty());
    saveViewOnKey(store, "1", pose());
    store.undo();
    saveViewOnKey(store, "2", pose());
    expect(store.getSnapshot().views?.[0]?.id).toBe("v2");
  });

  it("refuses a pose the camera cannot be set to and commits nothing", () => {
    const store = new DocumentStore(empty());
    const r = saveViewOnKey(store, "3", pose({ eye: { x: 0, y: 0, z: 0 } }));
    expect(r).toMatchObject({ ok: false, reason: "invalid_pose" });
    expect(store.canUndo).toBe(false);
    expect(viewsOf(store.getSnapshot())).toEqual([]);
  });
});

describe("views and the working copy of the document", () => {
  it("survive a reload of the page (the tab's session storage) and a document without views stays one", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const doc = withViews([view("v1", "3", { name: "Vorn" }), view("v2", null)]);
    saveSessionDocument(doc, storage);
    expect(loadSessionDocument(storage)).toEqual(canonicalDocument(doc));
    saveSessionDocument(empty(), storage);
    expect(loadSessionDocument(storage)?.views).toBeUndefined();
  });

  it("a stored document with two views on one key is dropped like any other invalid document", () => {
    const data = new Map<string, string>([[sessionDocumentKey, JSON.stringify(withViews([view("v1", "3"), view("v2", "3")]))]]);
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    expect(loadSessionDocument(storage)).toBeUndefined();
    expect(data.has(sessionDocumentKey)).toBe(false);
  });
});
