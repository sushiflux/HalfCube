// Renumbering a document (document/renumber.ts): every id, every name that holds ids and every formula follows, the order of ids stays, and no text field of the
// schema is without a role. The geometry of renumbered documents is compared by the real engine in tests/unit/engine/insert-project-engine.test.ts.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import { DOCUMENT_SCHEMA } from "../../../app/src/document/generated/document-schema.ts";
import { idNumber, idsInText, markedId, markOf } from "../../../app/src/document/id-number.ts";
import { fieldRole, renumberDocument, textFieldsOfSchema } from "../../../app/src/document/renumber.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

describe("ids with a mark", () => {
  it("gives every number a mark of its own that is never the start of another", () => {
    expect([0, 24, 25, 625].map(markOf)).toEqual(["az", "yz", "baz", "baaz"]);
    const marks = Array.from({ length: 2000 }, (_, n) => markOf(n));
    expect(new Set(marks).size).toBe(2000);
    expect(marks.every((m) => /^[a-y]+z$/.test(m))).toBe(true);
  });

  it("keeps the number, also after several marks, and finds no number in anything else", () => {
    expect(markedId("l17", "bz")).toBe("lbz17");
    expect(["l17", "lbz17", "laczbz17"].map(idNumber)).toEqual([17, 17, 17]);
    expect(["root", "@origin", "@edge:b2/f4:start:t2", "", "t1.0", "l", "mid2"].map(idNumber)).toEqual([null, null, null, null, null, null, null]);
  });

  it("keeps the order of the ids as texts and by number, which the engine names things by", () => {
    const ids = ["f1", "f10", "f9", "f2", "c3", "l20", "l3", "p7"];
    const marked = ids.map((id) => markedId(id, "cdz"));
    expect([...marked].sort()).toEqual([...ids].sort().map((id) => markedId(id, "cdz")));
  });

  it("is found in a sentence of the engine, where words that end in a digit are not", () => {
    expect("constraint k3 and lbz17 at side2, point pacz4".match(idsInText("plckdfs"))).toEqual(["k3", "lbz17", "pacz4"]);
  });

  it("is read in one place: nothing in the app cuts the first letter off an id to get its number", () => {
    const found: string[] = [];
    const visit = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) visit(path);
        else if (/\.tsx?$/.test(name) && /Number\([\w.!]*\.slice\(1\)\)/.test(readFileSync(path, "utf8"))) found.push(path);
      }
    };
    visit(join(repoRoot, "app", "src"));
    expect(found).toEqual([]);
  });
});

describe("the roles of the text fields", () => {
  it("knows every text field the schema has", () => {
    const unknown = textFieldsOfSchema().filter(({ def, field }) => fieldRole(def, field) === undefined);
    expect(unknown.map(({ def, field }) => `${def}.${field}`), "give the field a role in document/renumber.ts").toEqual([]);
  });

  it("finds a new field: a step with one more id, and a name that is no name of a thing", () => {
    const defs = (DOCUMENT_SCHEMA as unknown as { $defs: Record<string, { properties: Record<string, unknown> }> }).$defs;
    const box = defs["BoxFeature"]!.properties;
    const text = (field: string) => ({ def: "BoxFeature", field });
    try {
      box["leans"] = { type: "string" };
      expect(textFieldsOfSchema()).toContainEqual(text("leans"));
      expect(fieldRole("BoxFeature", "leans")).toBeUndefined();
      const doc = withCurrentFormat(KIND_SAMPLES.box());
      const odd = { ...doc, timeline: doc.timeline.map((f) => (f.type === "box" ? ({ ...f, leans: "f1" } as unknown as Feature) : f)) };
      expect(() => renumberDocument(odd, { mark: "az", top: "h1" })).toThrow('does not know the field "leans" of BoxFeature');
    } finally {
      delete box["leans"];
    }
    expect(fieldRole("BodyFaceRef", "name")).toBeUndefined();
  });
});

/** Every text in the document that is an id or holds one, outside names the user gave. */
const idTexts = (doc: HalfCubeDocument): string[] => {
  const out: string[] = [];
  const visit = (node: unknown, key: string): void => {
    if (typeof node === "string") {
      if (!["name", "type", "kind", "expression", "unit", "documentId"].includes(key)) out.push(node);
    } else if (Array.isArray(node)) for (const child of node) visit(child, key);
    else if (node !== null && typeof node === "object") for (const [k, child] of Object.entries(node)) visit(child, k);
  };
  visit(doc, "");
  return out;
};

describe("renumbering a document", () => {
  it.each(Object.entries(KIND_SAMPLES))("leaves no id of the old document in a step of the kind %s, and gives it back without the mark", (_kind, sample) => {
    const doc = withCurrentFormat(sample());
    const out = renumberDocument(doc, { mark: "qz", top: "h7" });
    const plain = /(?<![a-z0-9@])[bcdeflmnoprtu]\d+(?![a-z])/;
    expect(idTexts(out).filter((s) => plain.test(s) && !/^[0-9a-f]{64}$/.test(s))).toEqual([]);
    expect(idTexts(out).filter((s) => s === "root")).toEqual([]);
    const back = JSON.parse(JSON.stringify(out).replace(/(?<![a-z])([a-z])qz(?=\d)/g, "$1").replaceAll('"h7"', '"root"')) as HalfCubeDocument;
    expect(back).toEqual(doc);
  });

  const one = (step: object, sketch?: object): Feature => {
    const doc = withCurrentFormat(KIND_SAMPLES.extrude());
    const steps = doc.timeline.map((f) => (f.type === "sketch" && sketch ? ({ ...f, sketch: { ...f.sketch, ...sketch } }) : f));
    return renumberDocument({ ...doc, timeline: [...steps, { id: "f10", name: "x", component: "root", ...step } as Feature] }, { mark: "az", top: "h1" }).timeline.at(-1)!;
  };

  it("follows ids inside names: edges between faces, pieces, copies, pieces of regions, names within names", () => {
    const names = [
      ["f7:edge:f2:end|f7:side:l4#1", "faz7:edge:faz2:end|faz7:side:laz4#1"],
      ["f2:side:l1#2@f7.4", "faz2:side:laz1#2@faz7.4"],
      ["f2:mid2", "faz2:mid2"],
      ["f2:end:l1@m", "faz2:end:laz1@m"],
      // A reference to something that is gone must not meet a step of the other document.
      ["f99:start", "faz99:start"],
    ];
    const step = one({ type: "offsetFace", faces: names.map(([face]) => ({ body: "b1", face })), distance: { value: 1, unit: "mm" }, tool: "offsetFace" });
    expect(step.type === "offsetFace" && step.faces.map((f) => f.face)).toEqual(names.map(([, to]) => to));
    const cut = one({ type: "extrude", profile: { sketch: "f1", region: "l1[p2~q4],l3[*2~p1],@edge:b1/f2:end:l1[@vertex:f2:end:p1~n2]|t3.0|c4" }, distance: { value: 1, unit: "mm" }, operation: "newBody", body: "b2" });
    expect(cut.type === "extrude" && cut.profile?.region).toBe("laz1[paz2~q4],laz3[*2~paz1],@edge:baz1/faz2:end:laz1[@vertex:faz2:end:paz1~naz2]|taz3.0|caz4");
  });

  it("leaves the parts of a pipe's section alone that look like points and curves of the sketch", () => {
    const doc = withCurrentFormat(KIND_SAMPLES.pipe());
    const fillet = { id: "f20", name: "x", component: "root", type: "fillet", sets: [{ edges: ["f10:lateral:p1:l1", "f10:start:o1", "f10:edge:f10:side:i1:l1|f2:side:l1"].map((edge) => ({ body: "b2", edge })), radius: { value: 1, unit: "mm" } }] } as Feature;
    const out = renumberDocument({ ...doc, timeline: [...doc.timeline, fillet] }, { mark: "az", top: "h1" }).timeline.at(-1)!;
    expect(out.type === "fillet" && out.sets[0]!.edges.map((e) => e.edge)).toEqual(["faz10:lateral:p1:laz1", "faz10:start:o1", "faz10:edge:faz10:side:i1:laz1|faz2:side:laz1"]);
  });

  it("keeps the fixed references of a sketch and changes no word the user wrote", () => {
    const doc = withCurrentFormat(KIND_SAMPLES.extrude());
    const named = { ...doc, parameters: [{ id: "x3", name: "f1", value: { value: 1, unit: "mm" as const }, comment: "wie f2" }], timeline: doc.timeline.map((f) => ({ ...f, name: "f2" })) };
    const out = renumberDocument(named, { mark: "az", top: "h1" });
    expect(out.timeline.map((f) => f.name)).toEqual(["f2", "f2"]);
    expect(out.parameters).toEqual([{ id: "xaz3", name: "f1", value: { value: 1, unit: "mm" }, comment: "wie f2" }]);
    const sketch = named.timeline[0]!.type === "sketch" ? named.timeline[0].sketch : null;
    const fixed = (sketch?.constraints ?? []).flatMap((c) => c.refs).filter((r) => r.startsWith("@"));
    expect(idTexts(out).filter((s) => s.startsWith("@"))).toEqual(fixed);
  });

  it("renames parameters and dimensions in formulas at once, also when two names change places", () => {
    const doc = withCurrentFormat(KIND_SAMPLES.box());
    const expression = "if(Breite >= 2 * Höhe; d1; BREITE + d10 + d1)";
    const out = renumberDocument(
      {
        ...doc,
        parameters: [
          { id: "x1", name: "Breite", value: { value: 1, unit: "mm" }, expression: "Höhe" },
          { id: "x2", name: "Höhe", value: { value: 1, unit: "mm" }, expression: "1 mm" },
        ],
        timeline: doc.timeline.map((f) => (f.type === "box" ? { ...f, width: { value: 1, unit: "mm", expression } } : f)),
      },
      { mark: "az", top: "h1", dimension: (n) => n + 9, parameters: new Map([["Breite", "Höhe"], ["Höhe", "Breite"]]) },
    );
    expect(out.parameters.map((p) => [p.name, p.expression])).toEqual([["Höhe", "Breite"], ["Breite", "1 mm"]]);
    const box = out.timeline.find((f) => f.type === "box");
    expect(box?.type === "box" && box.width.expression).toBe("if(Höhe >= 2 * Breite; d10; Höhe + d19 + d10)");
  });

  it("does not change its input", () => {
    const doc = withCurrentFormat(KIND_SAMPLES.fillet());
    const before = JSON.stringify(doc);
    renumberDocument(doc, { mark: "az", top: "h1" });
    expect(JSON.stringify(doc)).toBe(before);
  });
});
