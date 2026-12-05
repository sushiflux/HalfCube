// The note and the favourite mark of a parameter: kept as typed, an empty note leaves no trace, 500 characters are the limit (counted in
// Unicode code points, so an emoji is one), the same text is no undo step, one change is one undo step, and the document stays valid.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter, commentLength, setParameterComment, setParameterFavorite } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";

const fresh = () => {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
  addParameter(store, "Breite", "40");
  addParameter(store, "Höhe", "2 * Breite");
  return store;
};
const param = (store: DocumentStore, name: string) => store.getSnapshot().parameters.find((p) => p.name === name)!;

describe("setParameterComment", () => {
  it("keeps the text as typed, in one undo step", () => {
    const store = fresh();
    const id = param(store, "Breite").id;
    expect(setParameterComment(store, id, "  Außenmaß, mit Rand  ")).toMatchObject({ ok: true, parameter: { comment: "  Außenmaß, mit Rand  " } });
    expect(param(store, "Breite").comment).toBe("  Außenmaß, mit Rand  ");
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    expect(store.undo()).toBe(true);
    expect(param(store, "Breite").comment).toBeUndefined();
    // The change before it (the second parameter) is still there: exactly one step was taken back.
    expect(store.getSnapshot().parameters).toHaveLength(2);
  });

  it("removes the note when it is empty or only white space, and writes no empty string", () => {
    const store = fresh();
    const id = param(store, "Breite").id;
    setParameterComment(store, id, "x");
    setParameterComment(store, id, " \t ");
    expect("comment" in param(store, "Breite")).toBe(false);
    expect(serializeDocument(store.getSnapshot())).not.toContain('"comment"');
  });

  it("is no change and no undo step for the same text", () => {
    const store = fresh();
    const id = param(store, "Breite").id;
    setParameterComment(store, id, "x");
    const before = store.getSnapshot();
    setParameterComment(store, id, "x");
    setParameterComment(store, param(store, "Höhe").id, "");
    expect(store.getSnapshot()).toBe(before);
  });

  it("accepts exactly 500 characters and refuses 501, counting code points (an emoji is one, an umlaut is one)", () => {
    const store = fresh();
    const id = param(store, "Breite").id;
    const ok = "ä😀".repeat(250);
    expect(commentLength(ok)).toBe(500);
    expect(ok.length).toBe(750); // UTF-16 units: the engine counts code points, so this must still pass
    expect(setParameterComment(store, id, ok)).toMatchObject({ ok: true });
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    const before = store.getSnapshot();
    expect(setParameterComment(store, id, `${ok}x`)).toEqual({ ok: false, field: "comment", error: "tooLong", chars: 501, max: 500 });
    expect(store.getSnapshot()).toBe(before);
  });

  it("names an unknown parameter", () => {
    expect(setParameterComment(fresh(), "q99", "x")).toEqual({ ok: false, field: "id", error: "notFound", id: "q99" });
  });
});

describe("setParameterFavorite", () => {
  it("stores favorite: true or nothing, one undo step each", () => {
    const store = fresh();
    const id = param(store, "Höhe").id;
    expect(setParameterFavorite(store, id, true)).toMatchObject({ ok: true, parameter: { favorite: true } });
    expect(param(store, "Höhe").favorite).toBe(true);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    setParameterFavorite(store, id, false);
    expect("favorite" in param(store, "Höhe")).toBe(false);
    expect(store.undo()).toBe(true);
    expect(param(store, "Höhe").favorite).toBe(true);
  });

  it("is no change when the mark is already as asked, and names an unknown parameter", () => {
    const store = fresh();
    const before = store.getSnapshot();
    expect(setParameterFavorite(store, param(store, "Breite").id, false)).toMatchObject({ ok: true });
    expect(store.getSnapshot()).toBe(before);
    expect(setParameterFavorite(store, "q99", true)).toEqual({ ok: false, field: "id", error: "notFound", id: "q99" });
  });

  it("keeps the note and the formula when the mark changes", () => {
    const store = fresh();
    const id = param(store, "Höhe").id;
    setParameterComment(store, id, "doppelt");
    setParameterFavorite(store, id, true);
    expect(param(store, "Höhe")).toMatchObject({ comment: "doppelt", favorite: true, expression: "2 * Breite", value: { value: 80 } });
  });
});
