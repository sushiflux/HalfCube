// The start view of the document (the optional field startView, the direction the Home button returns to): its one canonical form,
// the rules the schema cannot say, setting and clearing as one undo step each, that a file keeps it and that an older file (without
// the field) simply has none.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { cameraLooksAlong, sameStartView, setStartView, startViewOf, startViewOfCamera, startViewProblems } from "../../../app/src/document/start-view.ts";
import type { HalfCubeDocument, StartView } from "../../../app/src/document/types.ts";
import { assertValidDocument, canonicalDocument, documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { setOriginPartHidden } from "../../../app/src/document/origin-hidden.ts";

const empty = (): HalfCubeDocument => createEmptyDocument({ rootName: "Teil", documentId: "doc-start-view" });
const store = () => new DocumentStore(empty());
const view = (over: Partial<StartView> = {}): StartView => ({ direction: { x: 1, y: -1, z: 1 }, up: { x: 0, y: 0, z: 1 }, ...over });

function undoDepth(s: DocumentStore): number {
  let n = 0;
  while (s.undo()) n += 1;
  for (let i = 0; i < n; i++) s.redo();
  return n;
}

describe("a document without the field has the standard isometric start view", () => {
  it("has none and nothing is stored", () => {
    const doc = empty();
    expect(doc.startView).toBeUndefined();
    expect(startViewOf(doc)).toBeNull();
    expect("startView" in doc).toBe(false);
    expect(documentProblems(doc)).toEqual([]);
    expect(serializeDocument(doc)).not.toContain("startView");
  });
});

describe("what the document says about the field", () => {
  it("accepts a direction and an up vector that are not parallel, of any length", () => {
    expect(startViewProblems(undefined)).toEqual([]);
    expect(startViewProblems(view())).toEqual([]);
    expect(startViewProblems(view({ direction: { x: 100, y: 0, z: 0 }, up: { x: 0, y: 0, z: 0.001 } }))).toEqual([]);
    expect(documentProblems({ ...empty(), startView: view() })).toEqual([]);
  });

  it("refuses zero vectors and an up vector along the direction, naming the field", () => {
    expect(startViewProblems(view({ direction: { x: 0, y: 0, z: 0 } })).join(" ")).toMatch(/direction is the zero vector/);
    expect(startViewProblems(view({ up: { x: 0, y: 0, z: 0 } })).join(" ")).toMatch(/up is the zero vector/);
    expect(startViewProblems(view({ direction: { x: 0, y: 0, z: 2 }, up: { x: 0, y: 0, z: -5 } })).join(" ")).toMatch(/along/);
    const problems = documentProblems({ ...empty(), startView: view({ up: { x: 0, y: 0, z: 0 } }) });
    expect(problems.join(" ")).toContain("document.startView.up");
  });

  it("the schema knows the field: a missing member, a stray member and a text instead of a number do not pass", () => {
    const doc = empty();
    expect(documentProblems({ ...doc, startView: { direction: { x: 1, y: 0, z: 0 } } }).join(" ")).toMatch(/startView\.up is missing/);
    expect(documentProblems({ ...doc, startView: { ...view(), sky: true } }).join(" ")).toMatch(/startView/);
    expect(documentProblems({ ...doc, startView: { ...view(), direction: { x: "1", y: 0, z: 0 } } }).join(" ")).toMatch(/startView\.direction\.x/);
    expect(documentProblems({ ...doc, startView: "isometric" }).join(" ")).toMatch(/startView/);
  });
});

describe("the start view of a camera", () => {
  const camera = { target: { x: 10, y: 20, z: 30 }, eye: { x: 10, y: -80, z: 130 }, up: { x: 0, y: 0.5, z: 0.5 } };

  it("is the direction from the target to the eye and the up vector, both unit vectors rounded to nine decimals", () => {
    const v = startViewOfCamera(camera)!;
    expect(Math.hypot(v.direction.x, v.direction.y, v.direction.z)).toBeCloseTo(1, 8);
    expect(Math.hypot(v.up.x, v.up.y, v.up.z)).toBeCloseTo(1, 8);
    expect(v.direction.y).toBeLessThan(0);
    expect(v.direction.z).toBeGreaterThan(0);
    for (const n of [v.direction.x, v.direction.y, v.direction.z, v.up.x, v.up.y, v.up.z]) expect(Math.round(n * 1e9) / 1e9).toBe(n);
    expect(Object.is(v.direction.x, -0)).toBe(false);
  });

  it("is null for a camera without a usable direction", () => {
    expect(startViewOfCamera({ ...camera, eye: camera.target })).toBeNull();
    expect(startViewOfCamera({ ...camera, up: { x: 0, y: 0, z: 0 } })).toBeNull();
    expect(startViewOfCamera({ target: { x: 0, y: 0, z: 0 }, eye: { x: 0, y: 0, z: 9 }, up: { x: 0, y: 0, z: 1 } })).toBeNull();
  });

  it("a camera looks along a start view when direction and up agree up to rounding, wherever it stands", () => {
    const v = startViewOfCamera(camera)!;
    expect(cameraLooksAlong(camera, v)).toBe(true);
    expect(cameraLooksAlong({ target: { x: 0, y: 0, z: 0 }, eye: { x: 0, y: -30, z: 30 }, up: camera.up }, v)).toBe(true);
    expect(cameraLooksAlong({ ...camera, eye: { x: 110, y: 20, z: 30 } }, v)).toBe(false);
    expect(cameraLooksAlong({ ...camera, up: { x: 0, y: 0.6, z: 0.4 } }, v)).toBe(false);
  });
});

describe("setStartView", () => {
  it("sets the start view as one undo step, stores it normalised and marks the document changed; undo takes it away", () => {
    const s = store();
    expect(s.isDirty).toBe(false);
    const result = setStartView(s, view({ direction: { x: 2, y: -2, z: 2 }, up: { x: 0, y: 0, z: 9 } }));
    expect(result).toMatchObject({ ok: true, changed: true });
    const stored = s.getSnapshot().startView!;
    expect(Math.hypot(stored.direction.x, stored.direction.y, stored.direction.z)).toBeCloseTo(1, 8);
    expect(stored.up).toEqual({ x: 0, y: 0, z: 1 });
    expect(s.isDirty).toBe(true);
    expect(undoDepth(s)).toBe(1);
    expect(s.undo()).toBe(true);
    expect(s.getSnapshot().startView).toBeUndefined();
    expect("startView" in s.getSnapshot()).toBe(false);
    // back at the saved state the document is clean again
    expect(s.isDirty).toBe(false);
    expect(s.redo()).toBe(true);
    expect(startViewOf(s.getSnapshot())).toEqual(stored);
  });

  it("the same direction again changes nothing: no undo step, the document stays clean (also in another length)", () => {
    const s = store();
    setStartView(s, view());
    const first = s.getSnapshot();
    expect(setStartView(s, view())).toMatchObject({ ok: true, changed: false });
    expect(setStartView(s, view({ direction: { x: 5, y: -5, z: 5 }, up: { x: 0, y: 0, z: 3 } }))).toMatchObject({ ok: true, changed: false });
    expect(s.getSnapshot()).toBe(first);
    expect(undoDepth(s)).toBe(1);
  });

  it("another direction replaces it as a new undo step; clearing makes the field disappear again as one more", () => {
    const s = store();
    setStartView(s, view());
    setStartView(s, view({ direction: { x: 0, y: -1, z: 0 } }));
    expect(undoDepth(s)).toBe(2);
    expect(setStartView(s, null)).toEqual({ ok: true, changed: true, view: null });
    expect("startView" in s.getSnapshot()).toBe(false);
    expect(undoDepth(s)).toBe(3);
    expect(s.undo()).toBe(true);
    expect(startViewOf(s.getSnapshot())?.direction.y).toBe(-1);
  });

  it("clearing what is not set changes nothing", () => {
    const s = store();
    expect(setStartView(s, null)).toEqual({ ok: true, changed: false, view: null });
    expect(s.isDirty).toBe(false);
    expect(undoDepth(s)).toBe(0);
  });

  it("refuses a view the 3D view cannot turn to and commits nothing", () => {
    const s = store();
    const bad = setStartView(s, view({ direction: { x: 0, y: 0, z: 0 } }));
    expect(bad).toMatchObject({ ok: false, reason: "invalid" });
    expect(bad.ok ? [] : bad.problems.join(" ")).toMatch(/zero vector/);
    expect(setStartView(s, view({ direction: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 0, z: 1 } }))).toMatchObject({ ok: false });
    expect(s.isDirty).toBe(false);
    expect(undoDepth(s)).toBe(0);
  });

  it("is independent of the other optional fields: hiding a part of the origin keeps it, and the other way round", () => {
    const s = store();
    setStartView(s, view());
    setOriginPartHidden(s, { kind: "origin" }, true);
    expect(startViewOf(s.getSnapshot())).not.toBeNull();
    setStartView(s, null);
    expect(s.getSnapshot().originHidden).toEqual({ origin: true });
  });
});

describe("sameStartView", () => {
  it("compares the numbers, and none with none", () => {
    expect(sameStartView(null, undefined)).toBe(true);
    expect(sameStartView(view(), null)).toBe(false);
    expect(sameStartView(view(), view())).toBe(true);
    expect(sameStartView(view(), view({ up: { x: 0, y: 1, z: 0 } }))).toBe(false);
  });
});

describe("the file", () => {
  it("writes the field after the other optional ones with a fixed key order and reads it back the same", () => {
    const s = store();
    setOriginPartHidden(s, { kind: "origin" }, true);
    setStartView(s, view({ direction: { x: 0.5, y: -0.5, z: 0.70710678 }, up: { x: 0, y: 0, z: 1 } }));
    const text = serializeDocument(s.getSnapshot());
    const keys = Object.keys(JSON.parse(text) as object);
    expect(keys.indexOf("startView")).toBeGreaterThan(keys.indexOf("originHidden"));
    const parsed = JSON.parse(text) as { startView?: { direction: { x: number }; up: unknown } };
    expect(Object.keys(parsed.startView!)).toEqual(["direction", "up"]);
    const again = new DocumentStore(JSON.parse(text) as HalfCubeDocument);
    expect(again.getSnapshot().startView).toEqual(s.getSnapshot().startView);
    expect(serializeDocument(again.getSnapshot())).toBe(text);
    expect(() => assertValidDocument(JSON.parse(text))).not.toThrow();
  });

  it("an older file (written before the field) opens with no start view and is written back without one, unchanged", () => {
    const old = JSON.stringify(canonicalDocument(empty()));
    expect(old).not.toContain("startView");
    const opened = new DocumentStore(JSON.parse(old) as HalfCubeDocument);
    expect(startViewOf(opened.getSnapshot())).toBeNull();
    expect(JSON.stringify(canonicalDocument(opened.getSnapshot()))).toBe(old);
  });

  it("a stray field next to it is refused (a program that does not know the field refuses a file that has it, the same way)", () => {
    const doc = { ...empty(), startView: view(), futureField: 1 };
    expect(documentProblems(doc).join(" ")).toMatch(/futureField is not a field/);
  });
});
