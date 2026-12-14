// Importing a file (STEP, IGES, 3MF, STL, OBJ). What the file is comes from its content, never from its extension; the engine reads it (cad.read for STEP
// and IGES, mesh.load for the others) and the document is made from what it answered, either as a fresh document or as steps added to the open one:
//
// - STEP, IGES: one base step (cadImport) holding every solid of the file as a body of its own, with the names and colours the file gives. The
//   shapes are kept as one shape file the step names by its checksum. Assemblies are flattened (the document has one component); the report says so.
// - 3MF: one mesh step (meshImport, format 3mf) per object the file builds, each a mesh body of its own, grouped in the timeline when there are several.
// - STL, OBJ: one mesh step (meshImport) with one mesh body; the file names no unit, so the unit is the user's choice.
//
// Colours become appearances of the document (one per colour), face colours appearances of single faces. Nothing of the file is recognised as a feature:
// the bodies are what was read. Pure functions apart from the reader that is passed in; no React.
import { appearancesOf } from "../document/materials.ts";
import type { Appearance, Body, CadImportFeature, FaceAppearance, HalfCubeDocument, MeshImportFeature, TimelineGroup } from "../document/types.ts";
import { MAX_MATERIAL_ENTRIES, MAX_MATERIAL_NAME_CHARS, type CadReadResult, type MeshLoadResult } from "../engine/generated/protocol.ts";
import { ROOT_COMPONENT } from "../model/doc-edit.ts";
import type { MeshFacts } from "../model/meshes.ts";

export type ImportKind = "step" | "iges" | "3mf" | "stl" | "obj";

/** The extensions each kind of file is usually written with (lower case, no dot); only for the hint when a file's extension does not fit its content. */
export const KIND_EXTENSIONS: Readonly<Record<ImportKind, readonly string[]>> = {
  step: ["step", "stp"],
  iges: ["iges", "igs"],
  "3mf": ["3mf"],
  stl: ["stl"],
  obj: ["obj"],
};

const ascii = (bytes: Uint8Array, from: number, length: number): string => {
  let out = "";
  for (let i = from; i < Math.min(bytes.length, from + length); i++) out += String.fromCharCode(bytes[i] ?? 0);
  return out;
};

/** The names of the entries of a ZIP container, read from its central directory; null when it is none. At most `limit` names. */
export function zipEntryNames(bytes: Uint8Array, limit = 1000): string[] | null {
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record is in the last 22 + 65535 bytes (its comment may be that long).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return null;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names: string[] = [];
  for (let n = 0; n < Math.min(count, limit); n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) return names;
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    names.push(ascii(bytes, at + 46, nameLength));
    at += 46 + nameLength + extra + comment;
  }
  return names;
}

/**
 * What a file to import is, by its content: STEP by its first record ISO-10303-21 (after comments), IGES by its fixed 80-column records (S or G in
 * column 73, the sequence number after it), 3MF by a ZIP container with a 3D model part, STL binary by its triangle count matching its length and STL text
 * by "solid" with "facet" after it, OBJ by a vertex line in a text. "hcube" for a project file (a ZIP container with manifest.json first); null for
 * anything else. The same rules as the engine's (engine/src/exchange/format_detect.cpp).
 */
export function detectImportKind(bytes: Uint8Array): ImportKind | "hcube" | null {
  const names = zipEntryNames(bytes);
  if (names !== null) {
    if (names[0] === "manifest.json") return "hcube";
    if (names.some((n) => /^3d\/.*\.model$/i.test(n))) return "3mf";
    return null;
  }
  // A UTF-8 byte order mark in front of a text is skipped (it reads as three Latin-1 characters here).
  const head = ascii(bytes, 0, 4096).replace(/^ï»¿/, "");
  // STEP: comments and white space may come before the first record.
  const step = head.replace(/^(\s|\/\*[\s\S]*?\*\/)*/, "");
  if (step.startsWith("ISO-10303-21;")) return "step";
  // IGES: the first record is 80 columns (plus the line end), column 73 the section letter, 74 to 80 its sequence number.
  const firstLine = head.split(/\r?\n|\r/, 1)[0] ?? "";
  if (firstLine.length >= 80 && /^[SG]$/.test(firstLine[72] ?? "") && /^ *\d+$/.test(firstLine.slice(73, 80))) return "iges";
  // STL binary: 80 bytes of header, a u32 triangle count, 50 bytes per triangle; the count has to match the length exactly.
  if (bytes.length >= 84) {
    const count = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
    if (count > 0 && 84 + count * 50 === bytes.length) return "stl";
  }
  if (/^\s*solid/.test(head) && head.includes("facet")) return "stl";
  // OBJ: only text, with a vertex line near the start.
  // eslint-disable-next-line no-control-regex
  if (!/[\x00-\x08\x0e-\x1f]/.test(head) && head.split("\n").some((line) => /^\s*v[ \t]/.test(line))) return "obj";
  return null;
}

/**
 * The note when the extension of a file does not fit what is in it: the extension of the name (lower case, without the dot) and what the content is. Null
 * when they fit, or when the name has no extension to compare. The file is read by its content all the same.
 */
export function extensionMismatch(displayName: string, kind: ImportKind): { extension: string; kind: ImportKind } | null {
  const dot = displayName.lastIndexOf(".");
  if (dot <= 0 || dot === displayName.length - 1) return null;
  const extension = displayName.slice(dot + 1).toLowerCase();
  return KIND_EXTENSIONS[kind].includes(extension) ? null : { extension, kind };
}

/** The name of a document made from a file: the file name without its extension. */
export function importName(displayName: string): string {
  const dot = displayName.lastIndexOf(".");
  const base = (dot > 0 ? displayName.slice(0, dot) : displayName).trim();
  return base === "" ? displayName : base;
}

/** The texts the document gets (translated by the caller). */
export interface ImportLabels {
  /** The name of a body the file gives no name, e.g. "Körper 3". */
  bodyName: (n: number) => string;
  /** The name of the appearance of a colour of the file, e.g. "Farbe #ff0000". */
  colourName: (hex: string) => string;
}

/** What the document holds besides the steps: the files they name, and what the report tells. */
export interface ImportedDocument {
  doc: HalfCubeDocument;
  /** The files the steps name by their checksum (the shape file, or the 3MF file), kept by the page and saved with the document. */
  files: { checksum: string; bytes: Uint8Array }[];
  report: ImportReport;
}

/** The plain facts of an import, for the report after it. */
export interface ImportReport {
  kind: ImportKind;
  bodies: number;
  /** Assemblies of the file that were flattened into bodies. */
  assemblies: number;
  /** Shapes of the file that are no solid and were left out (open shells, faces that close nothing, curves, points). */
  skipped: number;
  /** Bodies the kernel's check finds faults in, as read (nothing was repaired). */
  invalid: string[];
  /** Bodies whose loose faces were joined into a closed shell. */
  sewn: string[];
  /** 3MF objects that are not closed (they bound no volume). */
  open: string[];
  /** The unit the file named; the bodies are in mm. */
  unitFromFile?: string;
}

/** Counts the ids of a document the way the document store does (kind letter plus the counter nextId). */
class Ids {
  private next: number;
  constructor(next: number) {
    this.next = next;
  }
  take(kind: "f" | "b" | "y" | "g"): string {
    return `${kind}${this.next++}`;
  }
  get value(): number {
    return this.next;
  }
}

/** Appearances for the colours of the file, one per colour, ids taken in the order the colours first appear. The document may hold MAX_MATERIAL_ENTRIES. */
class Colours {
  readonly added: Appearance[] = [];
  private readonly byColour = new Map<string, string>();
  private readonly ids: Ids;
  private readonly labels: ImportLabels;
  private room: number;
  constructor(ids: Ids, labels: ImportLabels, room: number) {
    this.ids = ids;
    this.labels = labels;
    this.room = room;
  }
  idOf(colour: string | undefined): string | undefined {
    if (colour === undefined) return undefined;
    const hex = colour.toLowerCase();
    const known = this.byColour.get(hex);
    if (known !== undefined) return known;
    if (this.room <= 0) return undefined;
    this.room--;
    const id = this.ids.take("y");
    this.byColour.set(hex, id);
    this.added.push({ id, name: Array.from(this.labels.colourName(hex)).slice(0, MAX_MATERIAL_NAME_CHARS).join(""), baseColor: hex, metalness: 0, roughness: 0.5, source: "custom" });
    return id;
  }
}

const roomFor = (doc: HalfCubeDocument): number => MAX_MATERIAL_ENTRIES - appearancesOf(doc).length - (doc.materials ?? []).length;

const withRoot = (doc: HalfCubeDocument, bodies: Body[]): HalfCubeDocument["components"] =>
  doc.components.map((c) => (c.id === ROOT_COMPONENT ? { ...c, bodies: [...c.bodies, ...bodies] } : c));

/** The document with the base step of a STEP or IGES file the engine read (cad.read). `empty` is a fresh document. */
export function cadImportDocument(empty: HalfCubeDocument, name: string, read: CadReadResult, shapeFile: Uint8Array, labels: ImportLabels): ImportedDocument {
  const ids = new Ids(empty.nextId);
  const stepId = ids.take("f");
  const colours = new Colours(ids, labels, roomFor(empty));
  const bodies: Body[] = read.bodies.map((b, i) => {
    const id = ids.take("b");
    const appearance = colours.idOf(b.color);
    const faceAppearances: FaceAppearance[] = [];
    for (const fc of b.faceColors ?? []) {
      const faceAppearance = colours.idOf(fc.color);
      if (faceAppearance !== undefined) faceAppearances.push({ face: `${stepId}:face:${fc.face}`, appearance: faceAppearance });
    }
    return {
      id,
      name: b.name.trim() !== "" ? b.name : labels.bodyName(i + 1),
      createdBy: stepId,
      visible: true,
      ...(appearance !== undefined ? { appearance } : {}),
      ...(faceAppearances.length > 0 ? { faceAppearances } : {}),
    };
  });
  const step: CadImportFeature = {
    id: stepId,
    type: "cadImport",
    name,
    component: ROOT_COMPONENT,
    checksum: read.checksum,
    source: read.format,
    bodies: bodies.map((b) => b.id),
  };
  const doc: HalfCubeDocument = {
    ...empty,
    nextId: ids.value,
    components: withRoot(empty, bodies),
    timeline: [...empty.timeline, step],
    ...(colours.added.length > 0 ? { appearances: [...appearancesOf(empty), ...colours.added] } : {}),
  };
  const namesWhere = (test: (b: CadReadResult["bodies"][number]) => boolean): string[] => read.bodies.flatMap((b, i) => (test(b) ? [bodies[i]?.name ?? ""] : []));
  return {
    doc,
    files: [{ checksum: read.checksum, bytes: shapeFile }],
    report: {
      kind: read.format,
      bodies: bodies.length,
      assemblies: read.assemblies,
      skipped: read.skipped,
      invalid: namesWhere((b) => !b.valid),
      sewn: namesWhere((b) => b.sewn === true),
      open: [],
      ...(read.unitFromFile !== undefined ? { unitFromFile: read.unitFromFile } : {}),
    },
  };
}

/** The document with one mesh step per object of a 3MF file the engine read (mesh.load). `empty` is a fresh document. */
export function threeMfDocument(empty: HalfCubeDocument, name: string, read: MeshLoadResult, file: Uint8Array, labels: ImportLabels): ImportedDocument {
  const ids = new Ids(empty.nextId);
  const colours = new Colours(ids, labels, roomFor(empty));
  const parts = read.parts ?? [];
  const steps: MeshImportFeature[] = [];
  const bodies: Body[] = [];
  parts.forEach((p, i) => {
    const stepId = ids.take("f");
    const bodyId = ids.take("b");
    const bodyName = p.name.trim() !== "" ? p.name : labels.bodyName(i + 1);
    steps.push({
      id: stepId,
      type: "meshImport",
      name: parts.length > 1 ? bodyName : name,
      component: ROOT_COMPONENT,
      checksum: read.checksum,
      format: "3mf",
      // The engine converts 3MF to mm when it reads the file.
      unit: "mm",
      placement: { x: { value: 0, unit: "mm" }, y: { value: 0, unit: "mm" }, z: { value: 0, unit: "mm" } },
      body: bodyId,
      part: i,
    });
    const appearance = colours.idOf(p.color);
    bodies.push({ id: bodyId, name: bodyName, createdBy: stepId, visible: true, ...(appearance !== undefined ? { appearance } : {}) });
  });
  const groups: TimelineGroup[] = steps.length > 1 ? [{ id: ids.take("g"), name: Array.from(name).slice(0, 64).join("").trim() || "3MF", steps: steps.map((s) => s.id) }] : [];
  const doc: HalfCubeDocument = {
    ...empty,
    nextId: ids.value,
    components: withRoot(empty, bodies),
    timeline: [...empty.timeline, ...steps],
    ...(colours.added.length > 0 ? { appearances: [...appearancesOf(empty), ...colours.added] } : {}),
    ...(groups.length > 0 ? { stepGroups: [...(empty.stepGroups ?? []), ...groups] } : {}),
  };
  return {
    doc,
    files: [{ checksum: read.checksum, bytes: file }],
    report: {
      kind: "3mf",
      bodies: bodies.length,
      assemblies: 0,
      skipped: 0,
      invalid: [],
      sewn: [],
      open: parts.flatMap((p, i) => (p.closed ? [] : [bodies[i]?.name ?? ""])),
      ...(read.unitFromFile !== undefined ? { unitFromFile: read.unitFromFile } : {}),
    },
  };
}

/** The document with one mesh step for an STL or OBJ file the engine read (mesh.load): one mesh body named like the file. `unit` is what the user chose. */
export function meshFileDocument(base: HalfCubeDocument, name: string, read: MeshFacts, file: Uint8Array, unit: MeshImportFeature["unit"]): ImportedDocument {
  const ids = new Ids(base.nextId);
  const stepId = ids.take("f");
  const bodyId = ids.take("b");
  const step: MeshImportFeature = {
    id: stepId,
    type: "meshImport",
    name,
    component: ROOT_COMPONENT,
    checksum: read.checksum,
    format: read.format === "obj" ? "obj" : "stl",
    unit,
    placement: { x: { value: 0, unit: "mm" }, y: { value: 0, unit: "mm" }, z: { value: 0, unit: "mm" } },
    body: bodyId,
  };
  const body: Body = { id: bodyId, name, createdBy: stepId, visible: true };
  const doc: HalfCubeDocument = { ...base, nextId: ids.value, components: withRoot(base, [body]), timeline: [...base.timeline, step] };
  return {
    doc,
    files: [{ checksum: read.checksum, bytes: file }],
    report: { kind: step.format, bodies: 1, assemblies: 0, skipped: 0, invalid: [], sewn: [], open: read.closed ? [] : [name] },
  };
}

/** The lines of the report after an import: plain text, one fact per line; empty when there is nothing beyond the bodies themselves. */
export function reportLines(report: ImportReport, t: (key: string, values?: Record<string, string | number>) => string): string[] {
  const lines: string[] = [];
  if (report.assemblies > 0) lines.push(t("files.import.report.flattened", { count: report.assemblies }));
  if (report.skipped > 0) lines.push(t("files.import.report.skipped", { count: report.skipped }));
  if (report.sewn.length > 0) lines.push(t("files.import.report.sewn", { names: report.sewn.join(", ") }));
  if (report.invalid.length > 0) lines.push(t("files.import.report.invalid", { names: report.invalid.join(", ") }));
  if (report.open.length > 0) lines.push(t("files.import.report.open", { names: report.open.join(", ") }));
  return lines;
}
