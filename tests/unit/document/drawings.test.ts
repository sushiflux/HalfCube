// Drawings in the document (document/drawings.ts): the rules of the document check on the list the engine's test reads too, the format number, a round trip through the
// stored text, that they are no input of the rebuild, that renumbering follows every reference, what stays behind when a file is inserted or linked, and the logos.
import { describe, expect, it } from "vitest";
import { withoutComponents } from "../../../app/src/document/components.ts";
import { createEmptyDocument, withCurrentFormat } from "../../../app/src/document/create.ts";
import { MAX_DRAWINGS, anchorsOfDrawing, bodyRefsOfDrawing, drawingById, drawingPicturesOf, drawingsOf, emptySheet, projectionOf, withDrawingList } from "../../../app/src/document/drawings.ts";
import { renumberDocument, replaceIds } from "../../../app/src/document/renumber.ts";
import { changeDocumentSettings } from "../../../app/src/document/settings.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT_OCCURRENCES, DOCUMENT_FORMAT_SURFACES } from "../../../app/src/engine/generated/protocol.ts";
import { planInsertProject, projectToInsert } from "../../../app/src/files/insert-project.ts";
import { withoutPlaceholders, withPlaceholders } from "../../../app/src/files/mesh-placeholder.ts";
import { meshesNamedBy, namersOf } from "../../../app/src/model/meshes.ts";
import { modelKey } from "../../../app/src/model/model-sync.ts";
import { copyIndependent } from "../../../app/src/model/occurrence-edit.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";
import { linkedDocument } from "../../fixtures/links/linked-document.ts";

const without = (): HalfCubeDocument => {
  const { drawings: _drawings, ...rest } = drawingBase();
  const { projection: _projection, ...settings } = rest.settings;
  return withCurrentFormat({ ...rest, settings });
};
const drawing = (doc: HalfCubeDocument) => drawingById(doc, "z30")!;

describe("the rules of the document check", () => {
  const named = DRAWING_CASES.map((c) => [c.name, c] as const);
  it.each(named.filter(([, c]) => c.expected === null))("%s is valid", (_name, c) => {
    expect(documentProblems(drawingDocument(c))).toEqual([]);
  });
  it.each(named.filter(([, c]) => c.expected !== null))("%s is refused", (_name, c) => {
    expect(documentProblems(drawingDocument(c)).join("\n")).toContain(c.expected);
  });

  it("refuse numbers that are none and fields nobody knows", () => {
    const changes: ((doc: HalfCubeDocument) => object)[] = [(d) => drawing(d), (d) => drawing(d).sheets[0]!, (d) => drawing(d).sheets[0]!.views[0]!, (d) => drawing(d).sheets[0]!.dimensions[0]!, (d) => drawing(d).sheets[0]!.title];
    for (const at of changes) {
      const doc = drawingBase();
      Object.assign(at(doc), { extra: 1 });
      expect(documentProblems(doc).join()).toContain("extra");
    }
    for (const n of [Number.NaN, Number.POSITIVE_INFINITY, null]) {
      const doc = drawingBase();
      Object.assign(drawing(doc).sheets[0]!.dimensions[0]!, { was: n });
      expect(documentProblems(doc)).not.toEqual([]);
    }
  });

  it("the shared list has one of everything", () => {
    const { views, dimensions } = drawing(drawingBase()).sheets[0]!;
    expect(views.map((v) => v.kind)).toEqual(["top", "front", "left", "pictorial"]);
    expect(new Set(dimensions.map((d) => d.kind))).toEqual(new Set(["distance", "diameter", "radius", "thickness"]));
    expect(new Set(anchorsOfDrawing(drawing(drawingBase())).map((a) => a.kind))).toEqual(new Set(["edge", "vertex", "face", "extent"]));
    expect(new Set(dimensions.map((d) => d.place.kind))).toEqual(new Set(["row", "line", "leader"]));
  });
});

describe("the format version", () => {
  it("is 11 with a drawing or a projection method, and without them the document is the one it was, byte for byte", () => {
    const plain = without();
    expect(plain.format).toBe(DOCUMENT_FORMAT_OCCURRENCES);
    expect(withCurrentFormat({ ...plain, drawings: drawingBase().drawings! }).format).toBe(DOCUMENT_FORMAT_SURFACES);
    expect(withCurrentFormat({ ...plain, settings: { ...plain.settings, projection: "third" } }).format).toBe(DOCUMENT_FORMAT_SURFACES);
    const emptied = withCurrentFormat({ ...plain, drawings: [] });
    expect(emptied).not.toHaveProperty("drawings");
    expect(serializeDocument(emptied)).toBe(serializeDocument(plain));
    expect(serializeDocument(withCurrentFormat(withDrawingList(drawingBase(), [])))).not.toContain("drawings");
  });

  it("goes through the stored text unchanged", () => {
    const text = serializeDocument(drawingBase());
    const back = JSON.parse(text) as HalfCubeDocument;
    expect(back).toEqual(drawingBase());
    expect(serializeDocument(back)).toBe(text);
  });
});

describe("the rebuild", () => {
  it("does not see them: the same key, the same document for the engine", () => {
    expect(modelKey(drawingBase())).toBe(modelKey(without()));
    expect(withoutComponents(drawingBase())).toEqual(withoutComponents(without()));
    expect(JSON.stringify(withoutComponents(drawingBase()))).not.toMatch(/drawings|projection/);
  });
});

describe("the projection method", () => {
  it("is the first when the document says nothing, and is stored only when it is the other, as one undo step", () => {
    const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "d" }));
    const plain = store.getSnapshot();
    expect(projectionOf(plain.settings)).toBe("first");
    expect(changeDocumentSettings(store, { projection: "first" })).toEqual({ ok: true, settings: plain.settings });
    expect(store.getSnapshot()).toBe(plain);
    changeDocumentSettings(store, { projection: "third" });
    expect(projectionOf(store.getSnapshot().settings)).toBe("third");
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    changeDocumentSettings(store, { projection: "first" });
    expect(store.getSnapshot()).toEqual(plain);
    store.undo();
    store.undo();
    expect(store.getSnapshot()).toEqual(plain);
    expect(changeDocumentSettings(store, { projection: "second" as never })).toEqual({ ok: false, field: "projection", error: "invalid" });
  });
});

describe("renumbering", () => {
  it("follows every reference, also in the names of edges, and leaves the texts alone", () => {
    const before = drawing(drawingBase());
    const after = drawingsOf(renumberDocument(drawingBase(), { mark: "bz", top: "h7" }))[0]!;
    const [sheet, was] = [after.sheets[0]!, before.sheets[0]!];
    expect([after.id, sheet.id, sheet.views[0]!.id, sheet.dimensions[0]!.id]).toEqual(["zbz30", "zbz31", "zbz32", "zbz36"]);
    expect(after.target).toEqual({ kind: "component", component: "h7" });
    expect(sheet.views[1]!.from).toBe("zbz32");
    expect(sheet.dimensions.map((d) => d.view)).toEqual(was.dimensions.map((d) => `zbz${d.view.slice(1)}`));
    expect(sheet.views[0]!.omitted).toEqual([
      { kind: "edge", at: { body: "bbz5" }, edge: "fbz5:end:lbz1" },
      { kind: "outline", at: { body: "bbz4" }, face: "fbz4:side" },
      { kind: "body", at: { body: "bbz1", path: ["ibz3", "ibz2"] } },
    ]);
    expect(sheet.dimensions[1]!.a).toEqual({ kind: "vertex", at: { body: "bbz1", path: ["ibz1"] }, vertex: "fbz1:end:pbz1" });
    expect(sheet.dimensions[2]!.more).toHaveLength(2);
    expect(sheet.dimensions[3]!.b).toMatchObject({ kind: "extent", bodies: [{ body: "bbz5" }, { body: "bbz4" }] });
    expect([sheet.title, sheet.notes, after.name]).toEqual([was.title, was.notes, before.name]);
    expect([sheet.dimensions[1]!.before, sheet.dimensions[1]!.after]).toEqual([was.dimensions[1]!.before, was.dimensions[1]!.after]);
    expect(documentProblems(renumberDocument(drawingBase(), { mark: "bz", top: "root" }))).toEqual([]);
  });

  it("a thing that gets another number takes the references along", () => {
    const doc = replaceIds(drawingBase(), (id) => (id === "b5" ? "b900" : id === "f5" ? "f900" : undefined));
    expect(drawing(doc).sheets[0]!.dimensions[0]!.a).toEqual({ kind: "edge", at: { body: "b900" }, edge: "f900:end:l4" });
    expect(bodyRefsOfDrawing(drawing(doc)).some((r) => r.body === "b5")).toBe(false);
  });
});

describe("other files", () => {
  it("a file that is put in leaves its drawings behind and says how many; those of the document stay", () => {
    const file = projectToInsert(drawingBase());
    for (const host of [without(), drawingBase()]) {
      const plan = planInsertProject(host, file, { name: "Neu", parent: "root" });
      if (!plan.ok) throw new Error(JSON.stringify(plan.refusal));
      expect(plan.doc.drawings).toEqual(host.drawings);
      expect(plan.doc.settings).toEqual(host.settings);
      expect(plan.facts.drawings).toBe(2);
      expect(documentProblems(plan.doc)).toEqual([]);
    }
  });

  it("a linked part can be drawn, and the document stays valid", () => {
    const { doc } = linkedDocument();
    const body = doc.components.find((c) => c.id === doc.links![0]!.component)!.bodies[0]!.id;
    const drawn = withCurrentFormat({ ...doc, drawings: [{ id: "z900", name: "Bein", target: { kind: "body", body }, way: "base", sheets: [emptySheet("z901")] }] });
    expect(drawn.format).toBe(DOCUMENT_FORMAT_SURFACES);
    expect(documentProblems(drawn)).toEqual([]);
  });

  it("an independent copy of a part gets no drawing of its own", () => {
    const store = new DocumentStore(drawingBase());
    const result = copyIndependent(store, { component: "h1", in: "root", name: "Kopie" });
    expect(result).toMatchObject({ ok: true });
    expect(store.getSnapshot().drawings).toEqual(drawingBase().drawings);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
  });
});

describe("the logo", () => {
  it("is a file of the document, named by the drawing", () => {
    const doc = drawingBase(), [logo] = drawingPicturesOf(doc);
    expect(meshesNamedBy(doc)).toEqual([{ checksum: logo!.checksum, format: "png" }]);
    expect(namersOf(doc, new Set([logo!.checksum]))).toEqual({ steps: [], appearances: ["Halter für Tisch"], surroundings: null });
  });

  it("that is lost leaves a backup that can be read, and the drawing without it", async () => {
    const doc = drawingBase(), checksum = drawingPicturesOf(doc)[0]!.checksum;
    const written = await withPlaceholders(doc, new Set([checksum]));
    expect(documentProblems(written.doc)).toEqual([]);
    expect([...written.files.keys()]).toEqual([drawingPicturesOf(written.doc)[0]!.checksum]);
    const read = withoutPlaceholders(written.doc, [...written.files].map(([sum, bytes]) => ({ checksum: sum, bytes })));
    expect(read.lostSurfaces).toEqual(["Halter für Tisch"]);
    expect(read.meshes).toEqual([]);
    const { logo: _logo, ...title } = drawing(doc).sheets[0]!.title;
    expect(drawing(read.doc).sheets[0]!.title).toEqual(title);
    expect(documentProblems(read.doc)).toEqual([]);
  });
});

it("a hundred drawings are the most", () => {
  expect(MAX_DRAWINGS).toBe(100);
});
