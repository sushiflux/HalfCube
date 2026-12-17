// How see-through bodies are: the optional field `transparency` of a body (whole percent, 5 to 90 in steps of 5, 0 never stored), the edit as
// one undo step for any number of bodies and components, the rules the schema cannot say, and that old documents and files stay as they are.
import { describe, expect, it } from "vitest";
import {
  TRANSPARENCY_MAX,
  TRANSPARENCY_QUICK,
  allBodies,
  bodyIdsOfComponent,
  bodyTransparencyProblems,
  isTransparencyValue,
  opacityOfTransparency,
  resolveTransparencyTargets,
  sameModelComponents,
  setBodyTransparency,
  snapTransparency,
  summarizeTransparency,
  transparencyMap,
  transparencyOf,
  withBodyTransparency,
} from "../../../app/src/document/body-transparency.ts";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";

const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: id === "b3" || id === "b4" ? "f2" : "f1", visible: true, ...extra });

function documentWith(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-transparency" });
  return {
    ...base,
    components: [
      { id: "root", name: "Teil", bodies: [body("b1"), body("b2", { transparency: 50 })] },
      { id: "c2", name: "Halter", bodies: [body("b3"), body("b4")] },
    ],
  };
}

const store = () => new DocumentStore(documentWith());

function undoDepth(s: DocumentStore): number {
  let n = 0;
  while (s.undo()) n += 1;
  for (let i = 0; i < n; i++) s.redo();
  return n;
}

describe("the values", () => {
  it("allows whole multiples of 5 from 0 to 90 and nothing else", () => {
    for (let v = 0; v <= 90; v += 5) expect(isTransparencyValue(v), `${v}`).toBe(true);
    for (const v of [-5, 3, 7.5, 91, 95, 100, Number.NaN, Infinity, "50", null, undefined]) expect(isTransparencyValue(v), `${String(v)}`).toBe(false);
  });

  it("snaps to the nearest step inside the range", () => {
    expect(snapTransparency(0)).toBe(0);
    expect(snapTransparency(2.4)).toBe(0);
    expect(snapTransparency(2.5)).toBe(5);
    expect(snapTransparency(47)).toBe(45);
    expect(snapTransparency(48)).toBe(50);
    expect(snapTransparency(-20)).toBe(0);
    expect(snapTransparency(120)).toBe(TRANSPARENCY_MAX);
    expect(snapTransparency(Number.NaN)).toBe(0);
  });

  it("has the quick steps 0, 25, 50 and 75, all valid", () => {
    expect(TRANSPARENCY_QUICK).toEqual([0, 25, 50, 75]);
    for (const q of TRANSPARENCY_QUICK) expect(isTransparencyValue(q)).toBe(true);
  });

  it("turns a value into the view's opacity: 1 - value / 100", () => {
    expect(opacityOfTransparency(0)).toBe(1);
    expect(opacityOfTransparency(50)).toBe(0.5);
    expect(opacityOfTransparency(75)).toBe(0.25);
    expect(opacityOfTransparency(90)).toBeCloseTo(0.1, 12);
  });

  it("reads a body without the field as 0", () => {
    expect(transparencyOf(body("x"))).toBe(0);
    expect(transparencyOf(body("x", { transparency: 35 }))).toBe(35);
  });
});

describe("one value or mixed", () => {
  it("says none, single, or the distinct values low to high", () => {
    expect(summarizeTransparency([])).toEqual({ kind: "none" });
    expect(summarizeTransparency([25, 25, 25])).toEqual({ kind: "single", value: 25 });
    expect(summarizeTransparency([50, 0, 25, 0])).toEqual({ kind: "mixed", values: [0, 25, 50] });
  });
});

describe("what a value goes to", () => {
  it("lists the bodies of a component and every body once, in document order", () => {
    const doc = documentWith();
    expect(bodyIdsOfComponent(doc, "c2")).toEqual(["b3", "b4"]);
    expect(bodyIdsOfComponent(doc, "nope")).toEqual([]);
    expect(resolveTransparencyTargets(doc, { bodies: ["b3", "b1"], components: ["c2"] })).toEqual({ ok: true, bodyIds: ["b1", "b3", "b4"] });
  });

  it("reports an id the document does not know", () => {
    const doc = documentWith();
    expect(resolveTransparencyTargets(doc, { bodies: ["zz"] })).toEqual({ ok: false, unknown: "zz", kind: "body" });
    expect(resolveTransparencyTargets(doc, { components: ["zz"] })).toEqual({ ok: false, unknown: "zz", kind: "component" });
  });

  it("maps the bodies that have a value above 0", () => {
    expect([...transparencyMap(documentWith())]).toEqual([["b2", 50]]);
  });
});

describe("setting a value", () => {
  it("writes it into the bodies named and leaves the others and the components untouched", () => {
    const s = store();
    const before = s.getSnapshot();
    const answer = setBodyTransparency(s, { bodies: ["b1"] }, 25);
    expect(answer).toEqual({ ok: true, changed: true, bodies: ["b1"], value: 25 });
    const doc = s.getSnapshot();
    expect(transparencyOf(allBodies(doc).find((b) => b.id === "b1")!)).toBe(25);
    expect(doc.components[1]).toBe(before.components[1]);
    expect(allBodies(doc).find((b) => b.id === "b2")).toBe(before.components[0]!.bodies[1]);
  });

  it("a component writes its value into all its bodies and a body added later starts at 0", () => {
    const s = store();
    setBodyTransparency(s, { components: ["c2"] }, 40 + 5);
    expect(bodyIdsOfComponent(s.getSnapshot(), "c2").map((id) => transparencyOf(allBodies(s.getSnapshot()).find((b) => b.id === id)!))).toEqual([45, 45]);
    // The component has no value of its own: a body added to it afterwards is opaque.
    s.commit((d) => ({ ...d, components: d.components.map((c) => (c.id === "c2" ? { ...c, bodies: [...c.bodies, body("b5")] } : c)) }));
    expect(transparencyOf(allBodies(s.getSnapshot()).find((b) => b.id === "b5")!)).toBe(0);
    expect(Object.keys(s.getSnapshot().components[1]!).sort()).toEqual(["bodies", "id", "name"]);
  });

  it("stores 0 as no field at all (one canonical form)", () => {
    const s = store();
    setBodyTransparency(s, { bodies: ["b2"] }, 0);
    const b2 = allBodies(s.getSnapshot()).find((b) => b.id === "b2")!;
    expect("transparency" in b2).toBe(false);
    expect(JSON.stringify(b2)).toBe(JSON.stringify(body("b2")));
    expect(documentProblems(s.getSnapshot())).toEqual([]);
  });

  it("is one undo step for any number of bodies and components, and undo and redo restore every value", () => {
    const s = store();
    setBodyTransparency(s, { bodies: ["b1", "b2"], components: ["c2"] }, 75);
    expect(undoDepth(s)).toBe(1);
    expect(allBodies(s.getSnapshot()).map(transparencyOf)).toEqual([75, 75, 75, 75]);
    s.undo();
    expect(allBodies(s.getSnapshot()).map(transparencyOf)).toEqual([0, 50, 0, 0]);
    s.redo();
    expect(allBodies(s.getSnapshot()).map(transparencyOf)).toEqual([75, 75, 75, 75]);
  });

  it("makes no undo step and leaves the document clean when nothing changes", () => {
    const s = store();
    const before = s.getSnapshot();
    expect(setBodyTransparency(s, { bodies: ["b2"] }, 50)).toMatchObject({ ok: true, changed: false });
    expect(setBodyTransparency(s, { bodies: ["b1", "b3"] }, 0)).toMatchObject({ ok: true, changed: false });
    expect(s.getSnapshot()).toBe(before);
    expect(s.canUndo).toBe(false);
    expect(s.isDirty).toBe(false);
  });

  it("marks the document as changed, and undoing back to the saved state makes it clean again", () => {
    const s = store();
    setBodyTransparency(s, { bodies: ["b1"] }, 10);
    expect(s.isDirty).toBe(true);
    s.undo();
    expect(s.isDirty).toBe(false);
  });

  it("refuses a value that is not allowed and an unknown id, and changes nothing", () => {
    const s = store();
    const before = s.getSnapshot();
    for (const v of [95, 100, -5, 7, 22.5]) expect(setBodyTransparency(s, { bodies: ["b1"] }, v)).toMatchObject({ ok: false, reason: "invalid_value" });
    expect(setBodyTransparency(s, { bodies: ["zz"] }, 20)).toEqual({ ok: false, reason: "unknown_target", kind: "body", id: "zz" });
    expect(setBodyTransparency(s, { components: ["zz"] }, 20)).toEqual({ ok: false, reason: "unknown_target", kind: "component", id: "zz" });
    expect(s.getSnapshot()).toBe(before);
  });

  it("withBodyTransparency returns the same document when nothing changes", () => {
    const doc = documentWith();
    expect(withBodyTransparency(doc, ["b2"], 50)).toBe(doc);
    expect(withBodyTransparency(doc, [], 20)).toBe(doc);
    expect(withBodyTransparency(doc, ["b1"], 20)).not.toBe(doc);
  });
});

describe("the document format", () => {
  it("a document from before the field is valid as it is and needs no new format version", () => {
    const doc = createEmptyDocument({ rootName: "Teil", documentId: "doc-old" });
    const old: HalfCubeDocument = { ...doc, components: [{ id: "root", name: "Teil", bodies: [body("b1")] }] };
    expect(documentProblems(old)).toEqual([]);
    expect(old.format).toBe(doc.format);
    expect(JSON.stringify(old)).not.toContain("transparency");
  });

  it("accepts every stored value 5 to 90 and refuses everything else, with the path", () => {
    for (let v = 5; v <= 90; v += 5) {
      const doc = withBodyTransparency(documentWith(), ["b1"], v);
      expect(documentProblems(doc), `${v}`).toEqual([]);
    }
    const bad = (value: number) => ({ ...documentWith(), components: [{ id: "root", name: "Teil", bodies: [body("b1", { transparency: value })] }] });
    for (const v of [0, 3, 7.5, 91, 100, -5]) expect(documentProblems(bad(v)).join(" "), `${v}`).toMatch(/components\[0\]\.bodies\[0\]\.transparency/);
    expect(bodyTransparencyProblems(body("x", { transparency: 0 }), "p")).toEqual([expect.stringContaining("leave the field out")]);
    expect(bodyTransparencyProblems(body("x", { transparency: 35 }), "p")).toEqual([]);
  });

  it("the store refuses a document with a wrong value", () => {
    const s = store();
    expect(() => s.commit((d) => ({ ...d, components: [{ ...d.components[0]!, bodies: [body("b1", { transparency: 33 })] }] }))).toThrow(/transparency/);
  });

  it("the file text keeps the value and drops 0", () => {
    const text = serializeDocument(withBodyTransparency(documentWith(), ["b3"], 90));
    const back = JSON.parse(text) as HalfCubeDocument;
    expect(allBodies(back).map(transparencyOf)).toEqual([0, 50, 90, 0]);
    expect(allBodies(back).filter((b) => "transparency" in b).map((b) => b.id)).toEqual(["b2", "b3"]);
  });
});

describe("what the engine reads", () => {
  it("ignores the value: components that differ only in it are the same input", () => {
    const a = documentWith().components;
    const b = withBodyTransparency(documentWith(), ["b1", "b2", "b3"], 80).components;
    expect(sameModelComponents(a, b)).toBe(true);
    expect(sameModelComponents(a, a)).toBe(true);
  });

  it("notices a change of anything else", () => {
    const a = documentWith().components;
    const renamed = a.map((c, i) => (i === 0 ? { ...c, bodies: [{ ...c.bodies[0]!, name: "anders" }, c.bodies[1]!] } : c));
    expect(sameModelComponents(a, renamed)).toBe(false);
    expect(sameModelComponents(a, a.slice(0, 1))).toBe(false);
    expect(sameModelComponents(a, a.map((c, i) => (i === 1 ? { ...c, bodies: c.bodies.slice(1) } : c)))).toBe(false);
  });
});
