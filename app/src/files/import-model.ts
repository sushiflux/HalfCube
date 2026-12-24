// The rules of the import dialog, without React: what a file that was read says (its unit, its size, its bodies, what the reading found), what the dialog
// offers (the target, the unit of a file that names none) and how the document is made from the choice. The dialog (screens/main/ImportDialog.tsx) only draws
// this; the page's reader of files (model/meshes.ts) is passed in.
//
// Nothing here repairs or recognises anything: the report lists what the file holds and what the reader did, as plain lines.
import type { HalfCubeDocument, MeshImportFeature } from "../document/types.ts";
import type { BoundingBox, CadReadResult, MeshLoadResult } from "../engine/generated/protocol.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { CadFileRead, MeshFacts } from "../model/meshes.ts";
import { documentProblems } from "../document/validate.ts";
import { guessUnit } from "../steps/meshImport/spec.ts";
import { MAX_COMPONENT_DEPTH } from "../document/components.ts";
import { cadImportDocument, extensionMismatch, importName, meshFileDocument, objectsOf3mf, threeMfDocument, treeOf3mf, treeOfCad, type ImportKind, type ImportLabels, type ImportedDocument } from "./import.ts";
import { planComponents, type FileTree, type ImportLayout, type TreePlan } from "./import-tree.ts";

/** The units of a file that names none, in the order the dialog offers them. The numbers of such a file are meant in one of these. */
export const MESH_UNIT_CHOICES = ["mm", "cm", "m", "in"] as const;
export type MeshUnitChoice = (typeof MESH_UNIT_CHOICES)[number];

/** Where the bodies go: as steps of the open document, or into a fresh document that takes its place. */
export type ImportTarget = "insert" | "new";

/** What the engine read from a file to import. */
type CadRead<K extends "step" | "iges"> = {
  kind: K;
  facts: CadReadResult;
  shapeFile: Uint8Array;
  /** The same file with every repeated part once and its places (withPlaces). */
  placed?: Pick<CadFileRead, "facts" | "shapeFiles">;
};
type MeshRead<K extends "stl" | "obj"> = { kind: K; facts: MeshFacts };
export type ImportRead = CadRead<"step"> | CadRead<"iges"> | { kind: "3mf"; facts: MeshLoadResult } | MeshRead<"stl"> | MeshRead<"obj">;

/** How the page's reader of files is asked (model/meshes.ts). */
export interface ImportEngine {
  readCad(bytes: Uint8Array, options?: { places?: boolean }): Promise<Pick<CadFileRead, "facts" | "shapeFile"> & Partial<CadFileRead>>;
  readParts(bytes: Uint8Array): Promise<MeshLoadResult>;
  read(format: "stl" | "obj", bytes: Uint8Array): Promise<MeshFacts>;
}

async function cadRead(engine: ImportEngine, bytes: Uint8Array): Promise<{ facts: CadReadResult; shapeFile: Uint8Array }> {
  const { facts, shapeFile } = await engine.readCad(bytes);
  return { facts, shapeFile };
}

/** Reads a file of the given kind with the engine. Rejects with the engine's error. */
export async function readImport(engine: ImportEngine, kind: ImportKind, bytes: Uint8Array): Promise<ImportRead> {
  switch (kind) {
    case "step":
    case "iges":
      return { kind, ...(await cadRead(engine, bytes)) };
    case "3mf":
      return { kind, facts: await engine.readParts(bytes) };
    case "stl":
    case "obj":
      return { kind, facts: await engine.read(kind, bytes) };
  }
}

/**
 * Reads a STEP file that repeats parts once more, with their places, for an import that makes one component with several occurrences of each. Only where the
 * nesting of the file is kept: otherwise the read stays as it is, and every place becomes a component with bodies of its own.
 */
export async function withPlaces(engine: Pick<ImportEngine, "readCad">, read: ImportRead, bytes: Uint8Array, layout: ImportLayout): Promise<ImportRead> {
  if (layout !== "keep" || read.kind !== "step" || !read.facts.components?.some((c) => c.repeated === true)) return read;
  const { facts, shapeFiles } = await engine.readCad(bytes, { places: true });
  return facts.occurrences && shapeFiles ? { ...read, placed: { facts, shapeFiles } } : read;
}

/** The files a read brings, to be held until the document names them. */
export const filesOfRead = (read: ImportRead): string[] => [read.facts.checksum, ...((read.kind === "step" ? read.placed?.shapeFiles : undefined) ?? []).map((f) => f.checksum)];

export const isMeshRead = (read: ImportRead): boolean => read.kind === "3mf" || read.kind === "stl" || read.kind === "obj";

// ---- the unit -------------------------------------------------------------------------------------------------------------------

export type FileUnitId = "micron" | "mm" | "cm" | "m" | "in" | "ft";

/** What one unit of a file is in mm. */
export const MM_PER_FILE_UNIT: Readonly<Record<FileUnitId, number>> = { micron: 0.001, mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

/** The unit a file names, as the reader reports it; `id` is null for a name this program does not know (the shapes are converted all the same). */
export interface FileUnit {
  id: FileUnitId | null;
  /** The name as the file's reader gave it. */
  raw: string;
}

const UNIT_NAMES: readonly (readonly [FileUnitId, RegExp])[] = [
  ["micron", /^(micron|microns|micrometer|micrometre|um|µm)$/],
  ["mm", /^(mm|millimeter|millimeters|millimetre|millimetres)$/],
  ["cm", /^(cm|centimeter|centimeters|centimetre|centimetres)$/],
  ["m", /^(m|meter|meters|metre|metres)$/],
  ["in", /^(in|inch|inches)$/],
  ["ft", /^(ft|foot|feet)$/],
];

/** The unit a reader named ("MM", "INCH", "inch", "centimeter"); null when the file names none. */
export function fileUnitOf(raw: string | undefined): FileUnit | null {
  const text = raw?.trim() ?? "";
  if (text === "") return null;
  const lower = text.toLowerCase();
  return { id: UNIT_NAMES.find(([, pattern]) => pattern.test(lower))?.[0] ?? null, raw: text };
}

/** The unit a file of this read names; null for an STL or OBJ file, and for a STEP or IGES file that names none. */
export function unitOfRead(read: ImportRead): FileUnit | null {
  if (read.kind === "stl" || read.kind === "obj") return null;
  return fileUnitOf(read.facts.unitFromFile);
}

/** The unit an STL or OBJ file starts with: millimetres, unless the body would be a crumb then (the same guess as the mesh step's). */
export const suggestedMeshUnit = (bbox: BoundingBox): MeshUnitChoice => (guessUnit(bbox) === "m" ? "m" : "mm");

/** The factor of the file's unit to mm as text for a person ("25,4", "1000"): at most three decimals, none for whole numbers. */
export function factorText(factor: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 3 }).format(factor);
}

// ---- the size -------------------------------------------------------------------------------------------------------------------

/** The size of a box along the axes in mm; `factor` is what one unit of the box's numbers is in mm. */
export function sizeMm(bbox: BoundingBox, factor = 1): [number, number, number] {
  return [(bbox.max.x - bbox.min.x) * factor, (bbox.max.y - bbox.min.y) * factor, (bbox.max.z - bbox.min.z) * factor];
}

/** The size of the body of a read in mm, with the unit the user chose for a file that names none. */
export function readSizeMm(read: ImportRead, meshUnit: MeshUnitChoice): [number, number, number] {
  if (read.kind === "stl" || read.kind === "obj") return sizeMm(read.facts.bbox, MM_PER_FILE_UNIT[meshUnit]);
  return sizeMm(read.facts.bbox);
}

/** "84 × 40 × 22" with decimals only where the numbers are small; the unit is added by the caller. */
export function sizeText(size: readonly number[], language: string): string {
  return size.map((n) => new Intl.NumberFormat(language, { maximumFractionDigits: Math.abs(n) < 10 ? 2 : Math.abs(n) < 1000 ? 1 : 0 }).format(n)).join(" × ");
}

/** A size that is unusual for a part: longer than a metre or shorter than 2 mm in every direction. The unit is probably wrong. */
export function sizeWarning(size: readonly number[]): "big" | "small" | null {
  const longest = Math.max(...size);
  if (longest > 1000) return "big";
  if (longest < 2) return "small";
  return null;
}

// ---- the target -----------------------------------------------------------------------------------------------------------------

/** A document without a step and without a file: nothing in it is lost when a new one takes its place. */
export const isEmptyUnsaved = (doc: Pick<HalfCubeDocument, "timeline">, hasFile: boolean): boolean => doc.timeline.length === 0 && !hasFile;

/** The target the dialog starts with: the open document, or a new one when the open one is empty and was never saved (then both are the same). */
export const defaultTarget = (doc: Pick<HalfCubeDocument, "timeline">, hasFile: boolean): ImportTarget => (isEmptyUnsaved(doc, hasFile) ? "new" : "insert");

// ---- the content ----------------------------------------------------------------------------------------------------------------

/** The nesting the file holds; without components for a file that has none. */
export function treeOfRead(read: ImportRead): FileTree {
  if (read.kind === "step" || read.kind === "iges") return treeOfCad(read.facts);
  return read.kind === "3mf" ? treeOf3mf(read.facts) : { components: [], bodies: [undefined] };
}

/** One row of the content of a file: a component, or a body (its number in contentOf), with the level it lies on. */
export type ContentRow = { kind: "component"; name: string; level: number; repeated: boolean } | { kind: "body"; body: number; level: number };

/** The content in the order of the tree: in every component its bodies, then the components in it. Without the nesting, only the bodies. */
export function contentRows(tree: FileTree, nested: boolean): ContentRow[] {
  if (!nested || tree.components.length === 0) return tree.bodies.map((_, body) => ({ kind: "body", body, level: 0 }));
  const children = new Map<number | undefined, number[]>();
  const bodies = new Map<number | undefined, number[]>();
  const put = (map: Map<number | undefined, number[]>, key: number | undefined, value: number): void => {
    const list = map.get(key);
    if (list) list.push(value);
    else map.set(key, [value]);
  };
  tree.components.forEach((c, i) => put(children, c.parent, i));
  tree.bodies.forEach((component, i) => put(bodies, component, i));
  const out: ContentRow[] = [];
  const walk = (at: number | undefined, level: number): void => {
    for (const body of bodies.get(at) ?? []) out.push({ kind: "body", body, level });
    for (const i of children.get(at) ?? []) {
      const c = tree.components[i]!;
      out.push({ kind: "component", name: c.name, level, repeated: c.repeated === true });
      walk(i, level + 1);
    }
  };
  walk(undefined, 0);
  return out;
}

/** What the layout makes of the nesting of the file (the same plan the import carries out). */
export const planOfRead = (read: ImportRead, fileName: string, place: TreePlace): TreePlan => planComponents(treeOfRead(read), { ...place, fileName: importName(fileName) });

/** The layout, how deep the target lies in the document, and whether the document is a new one. */
export interface TreePlace {
  layout: ImportLayout;
  depth: number;
  fresh: boolean;
}

export interface ContentBody {
  name: string;
  /** The colour the file gives the body, #rrggbb; absent when it gives none. */
  colour?: string;
  mesh: boolean;
  /** The kernel's check finds faults in the body as it is in the file. */
  faulty: boolean;
  /** The file's loose faces were joined into this body. */
  sewn: boolean;
}

/** The bodies a read will make, in the order of the file. `fallback` names a body the file gives no name. */
export function contentOf(read: ImportRead, fileName: string, fallback: (n: number) => string): ContentBody[] {
  if (read.kind === "step" || read.kind === "iges") {
    return read.facts.bodies.map((b, i) => ({
      name: b.name.trim() !== "" ? b.name : fallback(i + 1),
      ...(b.color !== undefined ? { colour: b.color } : {}),
      mesh: false,
      faulty: !b.valid,
      sewn: b.sewn === true,
    }));
  }
  if (read.kind === "3mf") {
    return objectsOf3mf(read.facts).map((p, i) => ({
      name: p.name.trim() !== "" ? p.name : fallback(i + 1),
      ...(p.color !== undefined ? { colour: p.color } : {}),
      mesh: true,
      faulty: !p.closed,
      sewn: false,
    }));
  }
  return [{ name: importName(fileName), mesh: true, faulty: !read.facts.closed, sewn: false }];
}

// ---- the report -----------------------------------------------------------------------------------------------------------------

/** One line of "Beim Lesen gefunden": the text key with its values (the dialog translates), and whether it is a remark or only a fact. */
export interface ReportEntry {
  tone: "warn" | "info";
  key: MessageKey;
  values: Record<string, string | number>;
}

export interface ReportContext {
  fileName: string;
  /** The unit the user chose (or the suggested one) for a file that names none. */
  meshUnit: MeshUnitChoice;
  /** The user chose the unit himself. */
  unitChosen: boolean;
  language: string;
  /** The words for a unit id: "Millimeter", "Zoll". */
  unitName: (unit: MeshUnitChoice) => string;
  /** Names a body the file gives no name. */
  fallback: (n: number) => string;
  /** Where the bodies go. Absent: the nesting is kept, in a document with room for it. */
  place?: TreePlace;
}

/**
 * What the reading found, as plain lines: the unit of a file that names none, a size that is unusual, what becomes of the nesting, references to other
 * files (never read), shapes that were left out, bodies that were joined from single faces, bodies the kernel's check finds faults in, meshes that are not
 * closed, and the colours the file gave. Every line states a fact about the file or about what the reader did; nothing is judged beyond the size.
 */
export function reportOf(read: ImportRead, ctx: ReportContext): ReportEntry[] {
  const out: ReportEntry[] = [];
  const bodies = contentOf(read, ctx.fileName, ctx.fallback);
  const names = (pick: (b: ContentBody) => boolean): string => bodies.filter(pick).map((b) => b.name).join(", ");
  const mesh = read.kind === "stl" || read.kind === "obj";
  if (mesh) {
    const size = readSizeMm(read, ctx.meshUnit);
    out.push({ tone: "warn", key: ctx.unitChosen ? "steps.import.report.unitChosen" : "steps.import.report.unitMissing", values: { unit: ctx.unitName(ctx.meshUnit), size: sizeText(size, ctx.language) } });
  } else if ((read.kind === "step" || read.kind === "iges") && unitOfRead(read) === null) {
    out.push({ tone: "warn", key: "steps.import.report.unitAssumed", values: {} });
  }
  const warning = sizeWarning(readSizeMm(read, ctx.meshUnit));
  if (warning !== null) out.push({ tone: "warn", key: warning === "big" ? "steps.import.report.sizeBig" : "steps.import.report.sizeSmall", values: {} });
  const inFile = treeOfRead(read).components.length;
  if (inFile > 0) {
    const place = ctx.place ?? { layout: "keep", depth: 0, fresh: false };
    const plan = planOfRead(read, ctx.fileName, place);
    if (place.layout !== "keep") out.push({ tone: "warn", key: "files.import.report.flattened", values: { count: inFile } });
    else if (plan.nodes.length > 0) out.push({ tone: "info", key: "files.import.report.components", values: { count: plan.nodes.length } });
    // A STEP file whose nesting is kept brings its repeated parts as equal parts when their places were read (withPlaces); otherwise each is a component of its own.
    const equal = place.layout === "keep" && read.kind === "step" && read.placed !== undefined;
    if (plan.repeated > 0) out.push({ tone: "warn", key: equal ? "files.import.report.repeatedEqual" : "files.import.report.repeated", values: { count: plan.repeated } });
    if (place.layout === "keep" && plan.folded > 0) out.push({ tone: "warn", key: "files.import.report.folded", values: { count: plan.folded, max: MAX_COMPONENT_DEPTH } });
  }
  if (read.kind === "step" || read.kind === "iges") {
    const { skipped, otherFiles = 0 } = read.facts;
    if (otherFiles > 0) out.push({ tone: "warn", key: "files.import.report.otherFiles", values: { count: otherFiles } });
    if (skipped > 0) out.push({ tone: "warn", key: "files.import.report.skipped", values: { count: skipped } });
    if (bodies.some((b) => b.sewn)) out.push({ tone: "warn", key: "files.import.report.sewn", values: { names: names((b) => b.sewn) } });
    if (bodies.some((b) => b.faulty)) out.push({ tone: "warn", key: "files.import.report.invalid", values: { names: names((b) => b.faulty) } });
    const shell = read.facts.bodies.flatMap((b, i) => (b.fromShell === true ? [bodies[i]?.name ?? ""] : []));
    if (shell.length > 0) out.push({ tone: "info", key: "steps.import.report.fromShell", values: { names: shell.join(", ") } });
  } else if (bodies.some((b) => b.faulty)) {
    out.push({ tone: "warn", key: "files.import.report.open", values: { names: names((b) => b.faulty) } });
  } else {
    out.push({ tone: "info", key: "steps.import.report.closed", values: { count: bodies.length } });
  }
  const coloured = bodies.filter((b) => b.colour !== undefined).length;
  if (coloured > 0 && !mesh) out.push({ tone: "info", key: "steps.import.report.colours", values: { count: coloured, total: bodies.length } });
  return out;
}

/** The number of remarks in a report (the lines that are no plain facts). */
export const remarksIn = (report: readonly ReportEntry[]): number => report.filter((r) => r.tone === "warn").length;

/** Whether the reader joined loose faces of the file: then the footer of the report must not say that nothing was changed. */
export const joinedFaces = (read: ImportRead): boolean => (read.kind === "step" || read.kind === "iges") && read.facts.bodies.some((b) => b.sewn === true);

// ---- the document ---------------------------------------------------------------------------------------------------------------

export interface ImportChoice {
  meshUnit: MeshUnitChoice;
  /** The component of the open document the steps and bodies belong to (the active one). Absent: root, the only one of a fresh document. */
  component?: string | undefined;
  /** What becomes of the nesting of the file. Absent: it is kept. */
  layout?: ImportLayout;
  /** The document is a new one made for this import (ImportPlace.fresh). */
  fresh?: boolean;
}

/** The document the choice makes from `base` (the open document, or a fresh one); `base.nextId` has to be a number no id of the store reaches. */
export function buildImport(read: ImportRead, fileName: string, bytes: Uint8Array, base: HalfCubeDocument, choice: ImportChoice, labels: ImportLabels): ImportedDocument {
  const name = importName(fileName);
  if (read.kind === "step" && read.placed && choice.layout !== "one" && choice.layout !== "flat") {
    const made = cadImportDocument(base, name, read.placed.facts, read.placed.shapeFiles, labels, choice);
    // More places or levels than a document may have: then the file comes in as it does without places.
    if (documentProblems(made.doc).length === 0) return made;
  }
  if (read.kind === "step" || read.kind === "iges") return cadImportDocument(base, name, read.facts, read.shapeFile, labels, choice);
  if (read.kind === "3mf") return threeMfDocument(base, name, read.facts, bytes, labels, choice);
  return meshFileDocument(base, name, read.facts, bytes, choice.meshUnit satisfies MeshImportFeature["unit"], labels, choice);
}

/** The note when the extension of the file does not fit its content, or null. */
export const mismatchOf = (fileName: string, kind: ImportKind): { extension: string; kind: ImportKind } | null => extensionMismatch(fileName, kind);
