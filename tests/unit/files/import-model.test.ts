// The rules of the import dialog: the unit a file names and the one offered for a file that names none, the size and its warning, the default target, the
// content, the list of what the reading found, and the document the choice makes.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { CadReadResult, MeshLoadResult } from "../../../app/src/engine/generated/protocol.ts";
import {
  MM_PER_FILE_UNIT,
  buildImport,
  contentOf,
  defaultTarget,
  factorText,
  fileUnitOf,
  isEmptyUnsaved,
  joinedFaces,
  readImport,
  readSizeMm,
  remarksIn,
  reportOf,
  sizeText,
  sizeWarning,
  suggestedMeshUnit,
  unitOfRead,
  type ImportRead,
  type ReportContext,
} from "../../../app/src/files/import-model.ts";
import type { MeshFacts } from "../../../app/src/model/meshes.ts";

const box = (x: number, y: number, z: number) => ({ min: { x: 0, y: 0, z: 0 }, max: { x, y, z } });
const labels = { bodyName: (n: number) => `Körper ${n}`, colourName: (hex: string) => `Farbe ${hex}`, componentName: "Komponente" };
const empty = () => createEmptyDocument({ rootName: "Teil", documentId: "00000000-0000-4000-8000-0000000000aa" });

function cad(extra: Partial<CadReadResult> = {}): CadReadResult {
  return {
    type: "cadReadResult",
    replyTo: 1,
    checksum: "a".repeat(64),
    file: { offset: 0, byteLength: 4 },
    format: "step",
    unitFromFile: "INCH",
    bodies: [
      { name: "Gehäuse", color: "#c4c8cc", faces: 6, volume: 1, valid: true },
      { name: "Deckel", faces: 6, volume: 1, valid: false },
      { name: "", faces: 6, volume: 1, valid: true, sewn: true },
    ],
    assemblies: 2,
    skipped: 1,
    bbox: box(96, 64, 41),
    timeMs: 1,
    ...extra,
  };
}

const stl = (x: number, y: number, z: number, closed = true): MeshFacts => ({ checksum: "c".repeat(64), format: "stl", triangleCount: 12, vertexCount: 8, bbox: box(x, y, z), closed });

const ctx = (extra: Partial<ReportContext> = {}): ReportContext => ({
  fileName: "Halterung.stl",
  meshUnit: "mm",
  unitChosen: false,
  language: "de",
  unitName: (u) => u,
  fallback: (n) => `Körper ${n}`,
  ...extra,
});

describe("the unit a file names", () => {
  it("is read from the names the readers give, in any case and in either spelling", () => {
    expect(fileUnitOf("INCH")).toEqual({ id: "in", raw: "INCH" });
    expect(fileUnitOf("MM")?.id).toBe("mm");
    expect(fileUnitOf("centimeter")?.id).toBe("cm");
    expect(fileUnitOf("Metre")?.id).toBe("m");
    expect(fileUnitOf("foot")?.id).toBe("ft");
    expect(fileUnitOf("micron")?.id).toBe("micron");
  });

  it("is none for an empty name, and an unknown name keeps its words", () => {
    expect(fileUnitOf(undefined)).toBeNull();
    expect(fileUnitOf("  ")).toBeNull();
    expect(fileUnitOf("FURLONG")).toEqual({ id: null, raw: "FURLONG" });
  });

  it("knows what one unit is in millimetres: an inch is 25.4, written with a decimal comma in German", () => {
    expect(MM_PER_FILE_UNIT.in).toBe(25.4);
    expect(factorText(25.4, "de")).toBe("25,4");
    expect(factorText(1000, "en")).toBe("1,000");
    expect(factorText(0.001, "de")).toBe("0,001");
  });

  it("of a read: STEP and IGES name it (or none), 3MF names it, STL and OBJ never do", () => {
    expect(unitOfRead({ kind: "step", facts: cad(), shapeFile: new Uint8Array() })?.id).toBe("in");
    expect(unitOfRead({ kind: "iges", facts: cad({ unitFromFile: undefined }), shapeFile: new Uint8Array() })).toBeNull();
    expect(unitOfRead({ kind: "stl", facts: stl(1, 1, 1) })).toBeNull();
  });
});

describe("the unit of a file that names none", () => {
  it("is suggested as millimetres, and as metres only when the body would be a crumb otherwise", () => {
    expect(suggestedMeshUnit(box(84, 40, 22))).toBe("mm");
    expect(suggestedMeshUnit(box(0.084, 0.04, 0.022))).toBe("m");
    expect(suggestedMeshUnit(box(1, 0.5, 0.5))).toBe("mm");
  });

  it("scales the size of the file by the chosen unit", () => {
    const read: ImportRead = { kind: "stl", facts: stl(3.78, 2.52, 1.61) };
    expect(readSizeMm(read, "in").map((n) => Math.round(n * 10) / 10)).toEqual([96, 64, 40.9]);
    expect(readSizeMm(read, "mm")).toEqual([3.78, 2.52, 1.61]);
    expect(readSizeMm(read, "cm")[0]).toBeCloseTo(37.8);
  });

  it("is not scaled for a file that names its unit: the engine converted it already", () => {
    expect(readSizeMm({ kind: "step", facts: cad(), shapeFile: new Uint8Array() }, "in")).toEqual([96, 64, 41]);
  });
});

describe("the size", () => {
  it("is written with decimals only where the numbers are small", () => {
    expect(sizeText([96, 64, 41.04], "de")).toBe("96 × 64 × 41");
    expect(sizeText([9.5, 0.25, 12], "de")).toBe("9,5 × 0,25 × 12");
    expect(sizeText([1500, 20, 2], "en")).toBe("1,500 × 20 × 2");
  });

  it("is called unusual beyond a metre or below two millimetres in every direction", () => {
    expect(sizeWarning([84, 40, 22])).toBeNull();
    expect(sizeWarning([1500, 40, 22])).toBe("big");
    expect(sizeWarning([1.9, 0.5, 0.2])).toBe("small");
    expect(sizeWarning([1.9, 0.5, 40])).toBeNull();
  });
});

describe("the target", () => {
  it("is the open document, and a new one only when the open one is empty and was never saved", () => {
    const empty0 = { timeline: [] };
    const full = { timeline: [{ id: "f1" }] } as never;
    expect(defaultTarget(empty0, false)).toBe("new");
    expect(defaultTarget(empty0, true)).toBe("insert");
    expect(defaultTarget(full, false)).toBe("insert");
    expect(isEmptyUnsaved(empty0, false)).toBe(true);
    expect(isEmptyUnsaved(full, false)).toBe(false);
  });
});

describe("the content", () => {
  it("lists the bodies of a STEP file in the order of the file, a nameless one with the fallback name, and marks faults and joined faces", () => {
    const bodies = contentOf({ kind: "step", facts: cad(), shapeFile: new Uint8Array() }, "Teil.step", (n) => `Körper ${n}`);
    expect(bodies.map((b) => b.name)).toEqual(["Gehäuse", "Deckel", "Körper 3"]);
    expect(bodies.map((b) => b.colour)).toEqual(["#c4c8cc", undefined, undefined]);
    expect(bodies.map((b) => b.faulty)).toEqual([false, true, false]);
    expect(bodies.map((b) => b.sewn)).toEqual([false, false, true]);
    expect(bodies.every((b) => !b.mesh)).toBe(true);
  });

  it("is one mesh body named like the file for an STL file, and one per object for a 3MF file", () => {
    expect(contentOf({ kind: "stl", facts: stl(1, 1, 1, false) }, "Halterung.stl", (n) => `K${n}`)).toEqual([{ name: "Halterung", mesh: true, faulty: true, sewn: false }]);
    const threeMf: MeshLoadResult = {
      type: "meshLoadResult",
      replyTo: 1,
      checksum: "b".repeat(64),
      format: "3mf",
      triangleCount: 8,
      vertexCount: 8,
      bbox: box(10, 10, 10),
      closed: true,
      parts: [
        { name: "Rahmen", color: "#3a3d42", triangleCount: 4, closed: true },
        { name: "", triangleCount: 4, closed: false },
      ],
      unitFromFile: "millimeter",
      timeMs: 1,
    };
    const bodies = contentOf({ kind: "3mf", facts: threeMf }, "Drohne.3mf", (n) => `K${n}`);
    expect(bodies.map((b) => [b.name, b.colour, b.mesh, b.faulty])).toEqual([
      ["Rahmen", "#3a3d42", true, false],
      ["K2", undefined, true, true],
    ]);
  });
});

describe("what the reading found", () => {
  it("lists for a STEP file the components, the shapes left out, the joined and the faulty bodies and the colours, each as a plain line with its values", () => {
    const read: ImportRead = { kind: "step", facts: cad({ components: [{ name: "A" }, { name: "B", parent: 0 }, { name: "B", parent: 0, repeated: true }] }), shapeFile: new Uint8Array() };
    const lines = reportOf(read, ctx({ fileName: "Teil.step" }));
    expect(lines.map((l) => l.key)).toEqual([
      "files.import.report.components",
      "files.import.report.repeated",
      "files.import.report.skipped",
      "files.import.report.sewn",
      "files.import.report.invalid",
      "steps.import.report.colours",
    ]);
    expect(lines.find((l) => l.key === "files.import.report.components")?.values).toEqual({ count: 3 });
    expect(lines.find((l) => l.key === "files.import.report.repeated")?.values).toEqual({ count: 1 });
    // With the places read, the repeated ones are equal parts, and the note says so.
    const placed = reportOf({ ...read, placed: { facts: read.facts, shapeFiles: [] } }, ctx({ fileName: "Teil.step" }));
    expect(placed.find((l) => l.key === "files.import.report.repeatedEqual")?.values).toEqual({ count: 1 });
    expect(placed.some((l) => l.key === "files.import.report.repeated")).toBe(false);
    const flat = reportOf(read, ctx({ place: { layout: "flat", depth: 0, fresh: false } }));
    expect(flat[0]).toEqual({ tone: "warn", key: "files.import.report.flattened", values: { count: 3 } });
    expect(flat.some((l) => l.key === "files.import.report.repeated")).toBe(false);
    const deep = reportOf(read, ctx({ place: { layout: "keep", depth: 31, fresh: false } }));
    expect(deep.find((l) => l.key === "files.import.report.folded")?.values).toEqual({ count: 2, max: 32 });
    expect(lines.find((l) => l.key === "files.import.report.sewn")?.values).toEqual({ names: "Körper 3" });
    expect(lines.find((l) => l.key === "files.import.report.invalid")?.values).toEqual({ names: "Deckel" });
    expect(lines.find((l) => l.key === "steps.import.report.colours")?.values).toEqual({ count: 1, total: 3 });
    expect(remarksIn(lines)).toBe(4);
    expect(joinedFaces(read)).toBe(true);
  });

  it("says how many other files a file refers to, as a remark of its own before the shapes left out, and nothing when there are none", () => {
    const keys = (otherFiles?: number) => reportOf({ kind: "step", facts: cad(otherFiles === undefined ? {} : { otherFiles }), shapeFile: new Uint8Array() }, ctx());
    expect(keys(3).slice(0, 2)).toEqual([
      { tone: "warn", key: "files.import.report.otherFiles", values: { count: 3 } },
      { tone: "warn", key: "files.import.report.skipped", values: { count: 1 } },
    ]);
    expect(keys().some((l) => l.key === "files.import.report.otherFiles")).toBe(false);
  });

  it("says for a STEP file without a unit that its numbers are read as millimetres", () => {
    const read: ImportRead = { kind: "step", facts: cad({ unitFromFile: undefined, bodies: [{ name: "A", faces: 1, volume: 1, valid: true }], assemblies: 0, skipped: 0 }), shapeFile: new Uint8Array() };
    const lines = reportOf(read, ctx());
    expect(lines.map((l) => l.key)).toEqual(["steps.import.report.unitAssumed"]);
    expect(joinedFaces(read)).toBe(false);
  });

  it("says for an STL file that it names no unit, with the unit used and the size it gives, or that the user chose it", () => {
    const read: ImportRead = { kind: "stl", facts: stl(84, 40, 22) };
    const guessed = reportOf(read, ctx());
    expect(guessed[0]).toMatchObject({ tone: "warn", key: "steps.import.report.unitMissing", values: { unit: "mm", size: "84 × 40 × 22" } });
    expect(guessed.at(-1)).toMatchObject({ tone: "info", key: "steps.import.report.closed" });
    const chosen = reportOf(read, ctx({ meshUnit: "cm", unitChosen: true }));
    expect(chosen[0]).toMatchObject({ key: "steps.import.report.unitChosen", values: { unit: "cm", size: "840 × 400 × 220" } });
  });

  it("adds the unusual size, and says for a mesh that is not closed that it bounds no volume", () => {
    const lines = reportOf({ kind: "stl", facts: stl(84, 40, 22, false) }, ctx({ meshUnit: "m", unitChosen: true }));
    expect(lines.map((l) => l.key)).toEqual(["steps.import.report.unitChosen", "steps.import.report.sizeBig", "files.import.report.open"]);
  });
});

describe("reading with the engine", () => {
  const engine = {
    readCad: async () => ({ facts: cad(), shapeFile: new Uint8Array([9]) }),
    readParts: async () => ({ checksum: "b".repeat(64) }) as MeshLoadResult,
    read: async (format: "stl" | "obj") => ({ ...stl(1, 1, 1), format }),
  };

  it("asks the reader that fits the kind of the file", async () => {
    expect((await readImport(engine, "step", new Uint8Array())).kind).toBe("step");
    expect((await readImport(engine, "iges", new Uint8Array())).kind).toBe("iges");
    expect((await readImport(engine, "3mf", new Uint8Array())).kind).toBe("3mf");
    const obj = await readImport(engine, "obj", new Uint8Array());
    expect(obj).toMatchObject({ kind: "obj", facts: { format: "obj" } });
  });

  it("passes the engine's refusal on", async () => {
    await expect(readImport({ ...engine, readCad: () => Promise.reject(new Error("cad_unreadable")) }, "step", new Uint8Array())).rejects.toThrow("cad_unreadable");
  });
});

describe("the document the choice makes", () => {
  it("takes the open document as its base: the new step and bodies come after what is there, with ids that no earlier one has", () => {
    const base = buildImport({ kind: "step", facts: cad({ bodies: [{ name: "A", faces: 1, volume: 1, valid: true }], assemblies: 0, skipped: 0 }), shapeFile: new Uint8Array([1]) }, "Eins.step", new Uint8Array(), empty(), { meshUnit: "mm" }, labels);
    const second = buildImport({ kind: "stl", facts: stl(84, 40, 22) }, "Halterung.stl", new Uint8Array([2]), base.doc, { meshUnit: "cm" }, labels);
    expect(second.doc.timeline.map((f) => f.type)).toEqual(["cadImport", "meshImport"]);
    expect(second.doc.timeline[1]).toMatchObject({ unit: "cm", name: "Halterung" });
    const ids = [...second.doc.timeline.map((f) => f.id), ...second.doc.components.flatMap((c) => c.bodies.map((b) => b.id))];
    expect(new Set(ids).size).toBe(ids.length);
    expect(documentProblems(second.doc)).toEqual([]);
    expect(second.files.map((f) => f.bytes[0])).toEqual([2]);
  });
});
