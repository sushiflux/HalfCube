// Opening a STEP, IGES or 3MF file as a new document: the kind is found from the content, the document is made from the engine's answer (base step or
// mesh steps, names, colours as appearances, face colours, a timeline group), it passes the document check, and the flow opens it untitled with unsaved
// changes, the report as a notice and the engine's refusals as problems.
import { describe, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { CadReadResult, MeshLoadResult } from "../../../app/src/engine/generated/protocol.ts";
import type { FileFlowDeps } from "../../../app/src/files/flow.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { cadImportDocument, detectImportKind, extensionMismatch, importName, meshFileDocument, reportLines, threeMfDocument, zipEntryNames } from "../../../app/src/files/import.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { meshesNamedBy } from "../../../app/src/model/meshes.ts";
import { rig } from "./flow-helpers.ts";

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const empty = () => createEmptyDocument({ rootName: "Teil", documentId: "00000000-0000-4000-8000-0000000000aa" });
const labels = { bodyName: (n: number) => `Körper ${n}`, colourName: (hex: string) => `Farbe ${hex}`, componentName: "Komponente" };
const CHECKSUM = "a".repeat(64);

/** A ZIP container with empty stored entries of these names (enough for the central directory). */
function zipOf(names: string[]): Uint8Array {
  const local: number[] = [];
  const central: number[] = [];
  const u16 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (a: number[], v: number) => a.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  for (const name of names) {
    const offset = local.length;
    const bytes = [...text(name)];
    // Local header: signature, version, flags, method, time, date, crc, sizes, name length, extra length, name.
    u32(local, 0x04034b50);
    for (let i = 0; i < 5; i++) u16(local, 0);
    for (let i = 0; i < 3; i++) u32(local, 0);
    u16(local, bytes.length);
    u16(local, 0);
    local.push(...bytes);
    // Central entry: signature, made by, version, flags, method, time, date, crc, sizes, name, extra and comment lengths, disk, internal and external
    // attributes, offset, name.
    u32(central, 0x02014b50);
    for (let i = 0; i < 6; i++) u16(central, 0);
    for (let i = 0; i < 3; i++) u32(central, 0);
    u16(central, bytes.length);
    for (let i = 0; i < 4; i++) u16(central, 0);
    u32(central, 0);
    u32(central, offset);
    central.push(...bytes);
  }
  const end: number[] = [];
  u32(end, 0x06054b50);
  u16(end, 0);
  u16(end, 0);
  u16(end, names.length);
  u16(end, names.length);
  u32(end, central.length);
  u32(end, local.length);
  u16(end, 0);
  return new Uint8Array([...local, ...central, ...end]);
}

const igesStart = `${"HalfCube IGES".padEnd(72, " ")}S      1\n${"1H,,1H;".padEnd(72, " ")}G      1\n`;

function cadRead(extra: Partial<CadReadResult> = {}): CadReadResult {
  return {
    type: "cadReadResult",
    replyTo: 1,
    checksum: CHECKSUM,
    file: { offset: 0, byteLength: 4 },
    format: "step",
    bodies: [
      { name: "Gehäuse", color: "#ff0000", faces: 6, volume: 24000, valid: true, faceColors: [{ face: 2, color: "#00ff00" }] },
      { name: "", faces: 3, volume: 6283, valid: false },
    ],
    assemblies: 1,
    skipped: 2,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 110, y: 40, z: 20 } },
    timeMs: 5,
    ...extra,
  };
}

function threeMfRead(): MeshLoadResult {
  return {
    type: "meshLoadResult",
    replyTo: 1,
    checksum: "b".repeat(64),
    format: "3mf",
    triangleCount: 8,
    vertexCount: 8,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 55, y: 10, z: 10 } },
    closed: false,
    parts: [
      { name: "Erster", color: "#0080ff", triangleCount: 4, closed: true },
      { name: "", triangleCount: 4, closed: false },
    ],
    unitFromFile: "millimeter",
    timeMs: 1,
  };
}

describe("the kind of a file to import", () => {
  it("is found from the content, never from a name", () => {
    expect(detectImportKind(text("ISO-10303-21;\nHEADER;\n"))).toBe("step");
    expect(detectImportKind(text("/* comment */\n  ISO-10303-21;\n"))).toBe("step");
    expect(detectImportKind(text(igesStart))).toBe("iges");
    expect(detectImportKind(zipOf(["[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"]))).toBe("3mf");
    expect(detectImportKind(zipOf(["manifest.json", "history.json"]))).toBe("hcube");
    expect(detectImportKind(zipOf(["word/document.xml"]))).toBeNull();
    expect(detectImportKind(text("solid x\nfacet normal 0 0 1\n"))).toBe("stl");
    expect(detectImportKind(text("# an object\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n"))).toBe("obj");
    expect(detectImportKind(text("just some text\n"))).toBeNull();
    expect(detectImportKind(new Uint8Array())).toBeNull();
  });

  it("reads the names of a ZIP container from its central directory and refuses what is none", () => {
    expect(zipEntryNames(zipOf(["a.txt", "b/c.txt"]))).toEqual(["a.txt", "b/c.txt"]);
    expect(zipEntryNames(text("PK but nothing more"))).toBeNull();
    expect(zipEntryNames(text("no zip"))).toBeNull();
  });

  it("names the document after the file without its extension", () => {
    expect(importName("Halter.step")).toBe("Halter");
    expect(importName("Teil.v2.igs")).toBe("Teil.v2");
    expect(importName(".step")).toBe(".step");
  });
});

describe("the document of a STEP or IGES file", () => {
  it("has one base step with every body, names, colours as appearances and face colours", () => {
    const shapeFile = new Uint8Array([1, 2, 3, 4]);
    const { doc, files, report } = cadImportDocument(empty(), "Halter", cadRead(), shapeFile, labels);
    expect(documentProblems(doc)).toEqual([]);
    expect(doc.timeline).toHaveLength(1);
    const step = doc.timeline[0];
    expect(step?.type).toBe("cadImport");
    if (step?.type !== "cadImport") return;
    expect(step).toMatchObject({ id: "f1", name: "Halter", checksum: CHECKSUM, source: "step", bodies: ["b2", "b5"] });
    const bodies = doc.components[0]?.bodies ?? [];
    expect(bodies.map((b) => [b.id, b.name, b.createdBy])).toEqual([
      ["b2", "Gehäuse", "f1"],
      ["b5", "Körper 2", "f1"],
    ]);
    expect(doc.appearances?.map((a) => [a.id, a.baseColor, a.name])).toEqual([
      ["y3", "#ff0000", "Farbe #ff0000"],
      ["y4", "#00ff00", "Farbe #00ff00"],
    ]);
    expect(bodies[0]?.appearance).toBe("y3");
    expect(bodies[0]?.faceAppearances).toEqual([{ face: "f1:face:2", appearance: "y4" }]);
    expect(bodies[1]?.appearance).toBeUndefined();
    expect(doc.nextId).toBe(6);
    expect(files).toEqual([{ checksum: CHECKSUM, bytes: shapeFile }]);
    expect(report).toMatchObject({ kind: "step", bodies: 2, components: 0, skipped: 2, invalid: ["Körper 2"], sewn: [] });
    // The shape file is one of the files the document names, so it is sent to the engine and saved with it.
    expect(meshesNamedBy(doc)).toEqual([{ checksum: CHECKSUM, format: "brep" }]);
  });

  it("joins the colours of the file: the same colour is one appearance", () => {
    const read = cadRead({
      bodies: [
        { name: "A", color: "#FF0000", faces: 6, volume: 1, valid: true },
        { name: "B", color: "#ff0000", faces: 6, volume: 1, valid: true, sewn: true },
      ],
    });
    const { doc, report } = cadImportDocument(empty(), "x", read, new Uint8Array(), labels);
    expect(doc.appearances).toHaveLength(1);
    expect(report.sewn).toEqual(["B"]);
  });
});

describe("the document of a 3MF file", () => {
  it("can be taken in twice: the second group of steps gets a number behind its name", () => {
    const first = threeMfDocument(empty(), "Druck", threeMfRead(), new Uint8Array([1]), labels).doc;
    const { doc } = threeMfDocument(first, "Druck", threeMfRead(), new Uint8Array([1]), labels);
    expect(doc.stepGroups!.map((g) => g.name)).toEqual(["Druck", "Druck 2"]);
    expect(documentProblems(doc)).toEqual([]);
  });

  it("has one mesh step per object in a timeline group, each with its part, in mm", () => {
    const file = new Uint8Array([9, 9]);
    const { doc, files, report } = threeMfDocument(empty(), "Druck", threeMfRead(), file, labels);
    expect(documentProblems(doc)).toEqual([]);
    expect(doc.timeline.map((f) => (f.type === "meshImport" ? [f.id, f.name, f.format, f.part, f.unit, f.body] : null))).toEqual([
      ["f1", "Erster", "3mf", 0, "mm", "b2"],
      ["f4", "Körper 2", "3mf", 1, "mm", "b5"],
    ]);
    expect(doc.stepGroups).toEqual([{ id: "g6", name: "Druck", steps: ["f1", "f4"] }]);
    expect(doc.appearances?.map((a) => a.baseColor)).toEqual(["#0080ff"]);
    expect(files).toEqual([{ checksum: "b".repeat(64), bytes: file }]);
    expect(report.open).toEqual(["Körper 2"]);
    expect(report.unitFromFile).toBe("millimeter");
  });
});

describe("the report after an import", () => {
  it("is a plain list of what the import did beyond reading the bodies", () => {
    const { t } = makeState("de");
    const lines = reportLines(
      { kind: "step", bodies: 3, components: 4, repeated: 1, folded: 0, flattened: 0, skipped: 1, invalid: ["A"], sewn: ["B", "C"], open: [] },
      (key, values) => t(key as Parameters<typeof t>[0], values),
    );
    expect(lines).toHaveLength(5);
    expect(lines.join("\n")).toContain("B, C");
    const others = cadImportDocument(empty(), "Teil", cadRead({ skipped: 0, bodies: [{ name: "A", faces: 6, volume: 1, valid: true }], otherFiles: 2 }), new Uint8Array(4), labels).report;
    expect(reportLines(others, (key, values) => t(key as Parameters<typeof t>[0], values))).toEqual([
      "Verweise auf andere Dateien: 2. Sie werden nicht mitgelesen; fehlen dadurch Teile, importiere sie bitte einzeln.",
    ]);
    expect(reportLines({ kind: "iges", bodies: 1, components: 0, repeated: 0, folded: 0, flattened: 0, skipped: 0, invalid: [], sewn: [], open: [] }, () => "x")).toEqual([]);
  });
});

describe("opening a file to import", () => {
  const source = (displayName: string, content = "ISO-10303-21;\nHEADER;\n") => ({ kind: "imported" as const, displayName, bytes: text(content) });

  it("hands a file the open dialog returned to the import dialog with the target new document; the document is not touched", async () => {
    const importDialog = vi.fn<NonNullable<FileFlowDeps["importDialog"]>>(() => true);
    const r = rig({ importDialog });
    const before = r.store.getSnapshot();
    r.bridge.openResults.push(source("Halter.step"));
    expect(await r.flow.open()).toBe("done");
    expect(importDialog).toHaveBeenCalledTimes(1);
    expect(importDialog.mock.calls[0]?.[0].displayName).toBe("Halter.step");
    expect(importDialog.mock.calls[0]?.[1]).toEqual({ target: "new", confirmed: true });
    expect(r.store.getSnapshot()).toBe(before);
    // Nothing to release: an imported file has no token.
    expect(r.bridge.release).not.toHaveBeenCalled();
  });

  it("says HC-FILE-016 when there is no dialog to show, and nothing when the window kept it from opening", async () => {
    const without = rig();
    without.bridge.openResults.push(source("Halter.step"));
    expect(await without.flow.open()).toBe("failed");
    expect(without.asker.problems()).toEqual(["HC-FILE-016"]);
    const refused = rig({ importDialog: () => false });
    refused.bridge.openResults.push(source("Halter.step"));
    expect(await refused.flow.open()).toBe("cancelled");
    expect(refused.asker.problems()).toEqual([]);
  });
});

describe("choosing a file with Importieren…", () => {
  it("asks the dialog for import files only and returns the name and the bytes", async () => {
    const r = rig();
    r.bridge.openResults.push({ kind: "imported", displayName: "Teil.stl", bytes: text("solid x\nfacet normal 0 0 1\n") });
    const picked = await r.flow.pickImport();
    expect(picked?.displayName).toBe("Teil.stl");
    expect(r.bridge.open.mock.calls[0]?.[0]).toMatchObject({ importOnly: true });
  });

  it("returns null when the user cancels, and shows the problem when the file cannot be read", async () => {
    const r = rig();
    r.bridge.openResults.push({ kind: "cancelled" });
    expect(await r.flow.pickImport()).toBeNull();
    expect(r.asker.problems()).toEqual([]);
    r.bridge.openResults.push({ kind: "error", error: { code: "HC-FILE-001", path: "Teil.stl", systemCode: "EACCES", systemText: "denied" } });
    expect(await r.flow.pickImport()).toBeNull();
    expect(r.asker.problems()).toEqual(["HC-FILE-001"]);
  });
});

describe("importing as a new document", () => {
  const made = (base: HalfCubeDocument) => cadImportDocument(base, "Halter", cadRead(), new Uint8Array([1, 2, 3, 4]), labels);

  it("replaces an empty, never saved document without asking, untitled and with unsaved changes, and hands over the shape file", async () => {
    const r = rig();
    expect(await r.flow.importAsNew(made, "Halter.step")).toBe("done");
    expect(r.asker.asked).toEqual([]);
    expect(r.store.getSnapshot().timeline[0]?.type).toBe("cadImport");
    expect(r.store.isDirty).toBe(true);
    expect(r.flow.getState().token).toBeNull();
    expect(r.meshes.files.get(CHECKSUM)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(r.host.prepared).toBe(1);
  });

  it("asks about unsaved work first and keeps the document when the user cancels", async () => {
    const r = rig();
    r.store.commit((d) => made(d).doc);
    const before = r.store.getSnapshot();
    r.asker.save.push("cancel");
    expect(await r.flow.importAsNew(made, "Halter.step")).toBe("cancelled");
    expect(r.store.getSnapshot()).toBe(before);
    r.asker.save.push("discard");
    expect(await r.flow.importAsNew(made, "Halter.step")).toBe("done");
    expect(r.store.getSnapshot().timeline).toHaveLength(1);
  });

  it("does not ask again when the question was asked already (Open asks before the file dialog)", async () => {
    const r = rig();
    r.store.commit((d) => made(d).doc);
    const before = r.store.getSnapshot();
    expect(await r.flow.importAsNew(made, "Halter.step", { confirmed: true })).toBe("done");
    expect(r.asker.asked).toEqual([]);
    expect(r.store.getSnapshot()).not.toBe(before);
  });

  it("shows the model guard's refusal as HC-FILE-007 and changes nothing", async () => {
    const r = rig({ modelGuard: { refusalFor: () => new Error("refused") } });
    const before = r.store.getSnapshot();
    expect(await r.flow.importAsNew(made, "Halter.step")).toBe("failed");
    expect(r.asker.problems()).toEqual(["HC-FILE-007"]);
    expect(r.store.getSnapshot()).toBe(before);
  });
});

describe("STL and OBJ by content", () => {
  it("finds a binary STL by its triangle count matching its length, also when its header says solid", () => {
    const header = new Uint8Array(84);
    header.set(text("solid binary but not text"), 0);
    new DataView(header.buffer).setUint32(80, 2, true);
    const file = new Uint8Array(84 + 100);
    file.set(header);
    expect(detectImportKind(file)).toBe("stl");
    new DataView(file.buffer).setUint32(80, 3, true);
    expect(detectImportKind(file)).toBeNull();
  });

  it("skips a byte order mark and refuses binary data as OBJ", () => {
    expect(detectImportKind(new Uint8Array([0xef, 0xbb, 0xbf, ...text("v 0 0 0\n")]))).toBe("obj");
    expect(detectImportKind(new Uint8Array([0x76, 0x20, 0x00, 0x01, 0x02]))).toBeNull();
  });
});

describe("the extension of a file against its content", () => {
  it("fits for the usual extensions of the kind, either letter case", () => {
    expect(extensionMismatch("Teil.STP", "step")).toBeNull();
    expect(extensionMismatch("Teil.igs", "iges")).toBeNull();
    expect(extensionMismatch("Teil.3mf", "3mf")).toBeNull();
  });

  it("names the extension and the kind when they do not fit; a name without an extension has none to compare", () => {
    expect(extensionMismatch("Halterung.stl", "3mf")).toEqual({ extension: "stl", kind: "3mf" });
    expect(extensionMismatch("Teil", "step")).toBeNull();
    expect(extensionMismatch(".step", "step")).toBeNull();
    expect(extensionMismatch("Teil.", "step")).toBeNull();
  });
});

describe("the document of an STL or OBJ file", () => {
  it("has one mesh step with the chosen unit and one mesh body named like the file, and passes the document check", () => {
    const facts = { checksum: "c".repeat(64), format: "stl" as const, triangleCount: 12, vertexCount: 8, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 84, y: 40, z: 22 } }, closed: false };
    const made = meshFileDocument(empty(), "Halterung", facts, new Uint8Array([1]), "cm", labels);
    const step = made.doc.timeline[0];
    expect(step).toMatchObject({ type: "meshImport", format: "stl", unit: "cm", name: "Halterung" });
    expect(step && "part" in step).toBe(false);
    expect(made.doc.components[0]?.bodies.map((b) => b.name)).toEqual(["Halterung"]);
    expect(made.report.open).toEqual(["Halterung"]);
    expect(documentProblems(made.doc)).toEqual([]);
    expect(meshesNamedBy(made.doc)).toEqual([{ checksum: facts.checksum, format: "stl" }]);
  });
});
