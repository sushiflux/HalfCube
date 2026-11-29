// The eyes of the node "Ursprung": what the document stores about hidden origin parts (the optional field originHidden), its one canonical
// form, the edit as one undo step, the rules the schema cannot say, and that a file keeps it.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import {
  isOriginPartShown,
  ORIGIN_PART_IDS,
  originHiddenProblems,
  originPartId,
  originPartOf,
  originVisibilityOf,
  setOriginPartHidden,
  withOriginPart,
  type OriginPart,
} from "../../../app/src/document/origin-hidden.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";

const store = () => new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc-origin-hidden" }));
const origin: OriginPart = { kind: "origin" };
const plane = (p: "xy" | "xz" | "yz"): OriginPart => ({ kind: "plane", plane: p });
const axis = (a: "x" | "y" | "z"): OriginPart => ({ kind: "axis", axis: a });

function undoDepth(s: DocumentStore): number {
  let n = 0;
  while (s.undo()) n += 1;
  for (let i = 0; i < n; i++) s.redo();
  return n;
}

describe("a document without the field shows the whole origin", () => {
  it("every part is shown and nothing is stored", () => {
    const doc = createEmptyDocument({ rootName: "Teil" });
    expect(doc.originHidden).toBeUndefined();
    const v = originVisibilityOf(doc);
    expect(v.origin).toBe(true);
    expect(Object.values(v.planes)).toEqual([true, true, true]);
    expect(Object.values(v.axes)).toEqual([true, true, true]);
    for (const id of ORIGIN_PART_IDS) expect(isOriginPartShown(v, originPartOf(id)!), `${id}`).toBe(true);
  });

  it("the part ids of the commands and the tree rows read back to the same part", () => {
    expect(ORIGIN_PART_IDS).toEqual(["origin", "plane:xy", "plane:xz", "plane:yz", "axis:x", "axis:y", "axis:z"]);
    for (const id of ORIGIN_PART_IDS) expect(originPartId(originPartOf(id)!)).toBe(id);
    expect(originPartOf("plane:ab")).toBeNull();
    expect(originPartOf("axis")).toBeNull();
    expect(originPartOf("sketch:f1")).toBeNull();
  });
});

describe("withOriginPart keeps one canonical form", () => {
  it("hiding adds the part in the fixed order; showing the last hidden part removes the field", () => {
    let h = withOriginPart(undefined, plane("yz"), true);
    h = withOriginPart(h, plane("xy"), true);
    h = withOriginPart(h, axis("z"), true);
    h = withOriginPart(h, axis("x"), true);
    expect(h).toEqual({ planes: ["xy", "yz"], axes: ["x", "z"] });
    h = withOriginPart(h, origin, true);
    expect(h).toEqual({ origin: true, planes: ["xy", "yz"], axes: ["x", "z"] });
    h = withOriginPart(h, origin, false);
    h = withOriginPart(h, plane("xy"), false);
    h = withOriginPart(h, plane("yz"), false);
    h = withOriginPart(h, axis("x"), false);
    expect(h).toEqual({ axes: ["z"] });
    expect(withOriginPart(h, axis("z"), false)).toBeUndefined();
  });

  it("hiding what is hidden and showing what is shown change nothing", () => {
    const h = withOriginPart(undefined, axis("y"), true);
    expect(withOriginPart(h, axis("y"), true)).toEqual(h);
    expect(withOriginPart(undefined, axis("y"), false)).toBeUndefined();
  });
});

describe("setOriginPartHidden", () => {
  it("hides and shows a part as one undo step each and marks the document changed; undo brings the eye back", () => {
    const s = store();
    expect(s.isDirty).toBe(false);
    expect(setOriginPartHidden(s, plane("xz"), true)).toEqual({ ok: true, changed: true, hidden: true });
    expect(s.getSnapshot().originHidden).toEqual({ planes: ["xz"] });
    expect(s.isDirty).toBe(true);
    expect(undoDepth(s)).toBe(1);
    expect(setOriginPartHidden(s, plane("xz"), false)).toEqual({ ok: true, changed: true, hidden: false });
    expect(s.getSnapshot().originHidden).toBeUndefined();
    expect("originHidden" in s.getSnapshot()).toBe(false);
    expect(undoDepth(s)).toBe(2);
    expect(s.undo()).toBe(true);
    expect(originVisibilityOf(s.getSnapshot()).planes.xz).toBe(false);
    expect(s.undo()).toBe(true);
    expect(originVisibilityOf(s.getSnapshot()).planes.xz).toBe(true);
    // back at the saved state the document is clean again
    expect(s.isDirty).toBe(false);
  });

  it("setting what is set changes nothing: no undo step, the document stays clean", () => {
    const s = store();
    expect(setOriginPartHidden(s, axis("x"), false)).toEqual({ ok: true, changed: false, hidden: false });
    expect(s.isDirty).toBe(false);
    expect(undoDepth(s)).toBe(0);
    setOriginPartHidden(s, origin, true);
    expect(setOriginPartHidden(s, origin, true)).toMatchObject({ ok: true, changed: false });
    expect(undoDepth(s)).toBe(1);
  });

  it("a plane or an axis cannot be switched while the node is hidden; the node itself always can", () => {
    const s = store();
    setOriginPartHidden(s, origin, true);
    expect(setOriginPartHidden(s, plane("xy"), true)).toMatchObject({ ok: false, reason: "node_hidden" });
    expect(setOriginPartHidden(s, axis("z"), false)).toMatchObject({ ok: false, reason: "node_hidden" });
    expect(undoDepth(s)).toBe(1);
    expect(setOriginPartHidden(s, origin, false)).toMatchObject({ ok: true, changed: true });
    expect(s.getSnapshot().originHidden).toBeUndefined();
  });

  it("the eyes of the planes and axes are kept while the node is hidden, and come back with it", () => {
    const s = store();
    setOriginPartHidden(s, axis("y"), true);
    setOriginPartHidden(s, origin, true);
    const hiddenAll = originVisibilityOf(s.getSnapshot());
    expect(hiddenAll.origin).toBe(false);
    expect(isOriginPartShown(hiddenAll, plane("xy"))).toBe(false);
    setOriginPartHidden(s, origin, false);
    const back = originVisibilityOf(s.getSnapshot());
    expect(isOriginPartShown(back, axis("y"))).toBe(false);
    expect(isOriginPartShown(back, axis("x"))).toBe(true);
  });
});

describe("what the document says about the field", () => {
  it("accepts the canonical forms and refuses duplicates, wrong order, empty lists and an empty field", () => {
    expect(originHiddenProblems(undefined)).toEqual([]);
    expect(originHiddenProblems({ origin: true, planes: ["xy", "yz"], axes: ["z"] })).toEqual([]);
    expect(originHiddenProblems({ planes: ["xz", "xz"] }).join(" ")).toMatch(/twice/);
    expect(originHiddenProblems({ planes: ["yz", "xy"] }).join(" ")).toMatch(/out of order/);
    expect(originHiddenProblems({ axes: [] }).join(" ")).toMatch(/empty/);
    expect(originHiddenProblems({ origin: false, planes: ["xy"] }).join(" ")).toMatch(/false/);
    expect(originHiddenProblems({}).join(" ")).toMatch(/empty/);
  });

  it("the schema knows the field: a valid one passes the document check, an unknown plane or a stray member does not", () => {
    const doc = createEmptyDocument({ rootName: "Teil" });
    expect(documentProblems({ ...doc, originHidden: { planes: ["xy"] } })).toEqual([]);
    expect(documentProblems({ ...doc, originHidden: { planes: ["ab"] } }).join(" ")).toMatch(/originHidden/);
    expect(documentProblems({ ...doc, originHidden: { sky: true } }).join(" ")).toMatch(/originHidden/);
    expect(documentProblems({ ...doc, originHidden: { planes: ["yz", "xy"] } }).join(" ")).toMatch(/out of order/);
  });

  it("is written into the file with a fixed key order and read back the same; a document without it writes no field", () => {
    const s = store();
    setOriginPartHidden(s, axis("z"), true);
    setOriginPartHidden(s, plane("xy"), true);
    const text = serializeDocument(s.getSnapshot());
    const parsed = JSON.parse(text) as { originHidden?: unknown };
    expect(parsed.originHidden).toEqual({ planes: ["xy"], axes: ["z"] });
    expect(serializeDocument(createEmptyDocument({ rootName: "Teil", documentId: "doc-origin-hidden" }))).not.toContain("originHidden");
    const again = new DocumentStore(JSON.parse(text));
    expect(again.getSnapshot().originHidden).toEqual({ planes: ["xy"], axes: ["z"] });
  });
});
