// Importing a file (STEP, IGES, 3MF, STL, OBJ). What the file is comes from its content, never from its extension; the engine reads it (cad.read for STEP
// and IGES, mesh.load for the others) and the document is made from what it answered, either as a fresh document or as steps added to the open one:
//
// - STEP, IGES: one base step (cadImport) holding every solid of the file as a body of its own, with the names and colours the file gives. The
//   shapes are kept as one shape file the step names by its checksum.
// - 3MF: one mesh step (meshImport, format 3mf) per object of the file, each a mesh body of its own, grouped in the timeline when there are several. A build
//   item that is put together from several objects gives one for each of them.
// - STL, OBJ: one mesh step (meshImport) with one mesh body; the file names no unit, so the unit is the user's choice.
//
// The assemblies of a file become components below the one the import goes into, or not, as the user chooses (import-tree.ts).
//
// Colours become appearances of the document (one per colour), face colours appearances of single faces. Nothing of the file is recognised as a feature:
// the bodies are what was read. Pure functions apart from the reader that is passed in; no React.
import { appearancesOf } from "../document/materials.ts";
import { groupNameKey, groupsOf, MAX_GROUP_NAME_CHARS } from "../document/step-groups.ts";
import type { Appearance, Body, CadImportFeature, FaceAppearance, HalfCubeDocument, MeshImportFeature, TimelineGroup } from "../document/types.ts";
import { MAX_MATERIAL_ENTRIES, MAX_MATERIAL_NAME_CHARS, type CadReadResult, type MeshLoadResult } from "../engine/generated/protocol.ts";
import { MAX_COMPONENT_DEPTH, ROOT_COMPONENT, componentDepth } from "../document/components.ts";
import type { MeshFacts } from "../model/meshes.ts";
import { fittingName, placeBodies, planComponents, withPlacesOfFile, type FileTree, type ImportLayout, type TreePlan } from "./import-tree.ts";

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
  /** The word for a component the file gives no name, e.g. "Komponente"; a number is put behind it. */
  componentName: string;
}

/** Where what an import makes goes. */
export interface ImportPlace {
  /** The component of the document the import goes into. Absent: root. */
  component?: string | undefined;
  /** Absent: the nesting of the file is kept. */
  layout?: ImportLayout;
  /** The document is a new one made for this import: a single component holding the whole file becomes its top component instead of lying in it. */
  fresh?: boolean;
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
  /** Components the import made. */
  components: number;
  /** Those of them that are further places of a part or an assembly the file repeats. */
  repeated: number;
  /** Further places of parts the file repeats that became equal parts (a file read with its places). Absent: none. */
  equal?: number;
  /** Components of the file that were joined with the one above them because they lie too deep. */
  folded: number;
  /** Components of the file that were not taken over because the user chose so. */
  flattened: number;
  /** Shapes of the file that are no solid and were left out (open shells, faces that close nothing, curves, points). */
  skipped: number;
  /** Other files the file refers to; none of them was read. Absent: none. */
  otherFiles?: number;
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
  take(kind: "f" | "b" | "y" | "g" | "h" | "i"): string {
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

const planFor = (base: HalfCubeDocument, name: string, tree: FileTree, component: string, layout: ImportLayout, fresh: boolean): TreePlan =>
  planComponents(tree, { layout, fileName: name, depth: componentDepth(base, component), fresh });

/** The name of the group of the steps one file makes: the one of the file, with a number when a group of the document has it (the same file again). */
function groupName(doc: HalfCubeDocument, name: string, fallback: string): string {
  const taken = new Set(groupsOf(doc).map((g) => groupNameKey(g.name)));
  const cut = (length: number): string => fittingName(name, length) || fallback;
  for (let k = 1; ; k++) {
    const candidate = k === 1 ? cut(MAX_GROUP_NAME_CHARS) : `${cut(MAX_GROUP_NAME_CHARS - ` ${k}`.length)} ${k}`;
    if (!taken.has(groupNameKey(candidate))) return candidate;
  }
}

/** Of the places of a file read with its places, those beyond the first of each part. */
function furtherPlaces(tree: FileTree): number {
  const count = new Map<number, number>();
  for (const o of tree.occurrences ?? []) count.set(o.component, (count.get(o.component) ?? 0) + 1);
  return [...count.values()].reduce((sum, n) => sum + n - 1, 0);
}

/** What the report says about the components. */
const treeFacts = (tree: FileTree, plan: TreePlan, layout: ImportLayout): Pick<ImportReport, "components" | "repeated" | "equal" | "folded" | "flattened"> => ({
  components: plan.nodes.length,
  repeated: plan.repeated,
  ...(furtherPlaces(tree) > 0 ? { equal: furtherPlaces(tree) } : {}),
  folded: plan.folded,
  flattened: layout === "keep" ? 0 : tree.components.length,
});

/** The components of a STEP or IGES file, and where its bodies lie. */
export const treeOfCad = (read: CadReadResult): FileTree => ({ components: read.components ?? [], bodies: read.bodies.map((b) => b.component), ...(read.occurrences ? { occurrences: read.occurrences } : {}) });

/** One object of a 3MF file a body is made of. */
export interface MeshObject {
  /** What the step stores (MeshImportFeature.part). */
  part: number;
  name: string;
  color?: string;
  closed: boolean;
  component?: number;
}

/** The objects of a 3MF file bodies are made of: the single objects where build items are put together from several, else the build items. */
export const objectsOf3mf = (read: MeshLoadResult): MeshObject[] => read.pieces ?? (read.parts ?? []).map((p, part) => ({ ...p, part }));

export const treeOf3mf = (read: MeshLoadResult): FileTree => ({ components: read.components ?? [], bodies: objectsOf3mf(read).map((o) => o.component) });

/**
 * The document with the base step of a STEP or IGES file the engine read (cad.read). The step belongs to the component the import goes into. Read with its places
 * (CadReadResult.occurrences), a part the file has several times becomes one component with that many occurrences, and its bodies a base step of its own in it:
 * the bodies of a step lie in one space. `shapeFile`: the file of CadReadResult.checksum, or one for each of CadReadResult.spaces.
 */
export function cadImportDocument(base: HalfCubeDocument, name: string, read: CadReadResult, shapeFile: Uint8Array | ImportedDocument["files"], labels: ImportLabels, into: ImportPlace = {}): ImportedDocument {
  const { component = ROOT_COMPONENT, layout = "keep", fresh = false } = into;
  const ids = new Ids(base.nextId);
  const spaces = read.spaces ?? [{ component: undefined, checksum: read.checksum, bodies: read.bodies.length }];
  const stepIds = spaces.map(() => ids.take("f"));
  const stepOf = spaces.flatMap((s, k) => new Array<string>(s.bodies).fill(stepIds[k]!));
  const colours = new Colours(ids, labels, roomFor(base));
  const bodies: Body[] = read.bodies.map((b, i) => {
    const stepId = stepOf[i]!;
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
  const tree = treeOfCad(read);
  const plan = planFor(base, name, tree, component, layout, fresh);
  const placed = placeBodies(base, component, plan, bodies, () => ids.take("h"), labels.componentName);
  const steps = spaces.map((space, k): CadImportFeature => {
    const node = space.component === undefined ? null : (plan.nodeOf?.[space.component] ?? null);
    const own = node === null ? undefined : placed.ids[node];
    return {
      id: stepIds[k]!,
      type: "cadImport",
      name: own === undefined ? name : (placed.components.find((c) => c.id === own)?.name ?? name),
      component: own ?? (layout === "one" ? (placed.componentOf[0] ?? component) : component),
      checksum: space.checksum,
      source: read.format,
      bodies: bodies.filter((_, i) => stepOf[i] === stepIds[k]).map((b) => b.id),
    };
  });
  const groups: TimelineGroup[] = steps.length > 1 ? [{ id: ids.take("g"), name: groupName(base, name, "STEP"), steps: steps.map((s) => s.id) }] : [];
  let doc: HalfCubeDocument = {
    ...base,
    components: placed.components,
    timeline: [...base.timeline, ...steps],
    ...(colours.added.length > 0 ? { appearances: [...appearancesOf(base), ...colours.added] } : {}),
    ...(groups.length > 0 ? { stepGroups: [...(base.stepGroups ?? []), ...groups] } : {}),
  };
  if (tree.occurrences) doc = withPlacesOfFile(doc, component, tree, plan, placed.ids, () => ids.take("i"));
  doc = { ...doc, nextId: ids.value };
  const namesWhere = (test: (b: CadReadResult["bodies"][number]) => boolean): string[] => read.bodies.flatMap((b, i) => (test(b) ? [bodies[i]?.name ?? ""] : []));
  return {
    doc,
    files: shapeFile instanceof Uint8Array ? [{ checksum: read.checksum, bytes: shapeFile }] : shapeFile,
    report: {
      kind: read.format,
      bodies: bodies.length,
      ...treeFacts(tree, plan, layout),
      skipped: read.skipped,
      ...(read.otherFiles !== undefined ? { otherFiles: read.otherFiles } : {}),
      invalid: namesWhere((b) => !b.valid),
      sewn: namesWhere((b) => b.sewn === true),
      open: [],
      ...(read.unitFromFile !== undefined ? { unitFromFile: read.unitFromFile } : {}),
    },
  };
}

/** The document with one mesh step per object of a 3MF file the engine read (mesh.load). A step belongs to the component of its body. */
export function threeMfDocument(base: HalfCubeDocument, name: string, read: MeshLoadResult, file: Uint8Array, labels: ImportLabels, into: ImportPlace = {}): ImportedDocument {
  const { component = ROOT_COMPONENT, layout = "keep", fresh = false } = into;
  const ids = new Ids(base.nextId);
  const colours = new Colours(ids, labels, roomFor(base));
  const parts = objectsOf3mf(read);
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
      component,
      checksum: read.checksum,
      format: "3mf",
      // The engine converts 3MF to mm when it reads the file.
      unit: "mm",
      placement: { x: { value: 0, unit: "mm" }, y: { value: 0, unit: "mm" }, z: { value: 0, unit: "mm" } },
      body: bodyId,
      part: p.part,
    });
    const appearance = colours.idOf(p.color);
    bodies.push({ id: bodyId, name: bodyName, createdBy: stepId, visible: true, ...(appearance !== undefined ? { appearance } : {}) });
  });
  const tree = treeOf3mf(read);
  const plan = planFor(base, name, tree, component, layout, fresh);
  const placed = placeBodies(base, component, plan, bodies, () => ids.take("h"), labels.componentName);
  steps.forEach((step, i) => {
    step.component = placed.componentOf[i] ?? component;
  });
  const groups: TimelineGroup[] = steps.length > 1 ? [{ id: ids.take("g"), name: groupName(base, name, "3MF"), steps: steps.map((s) => s.id) }] : [];
  const doc: HalfCubeDocument = {
    ...base,
    nextId: ids.value,
    components: placed.components,
    timeline: [...base.timeline, ...steps],
    ...(colours.added.length > 0 ? { appearances: [...appearancesOf(base), ...colours.added] } : {}),
    ...(groups.length > 0 ? { stepGroups: [...(base.stepGroups ?? []), ...groups] } : {}),
  };
  return {
    doc,
    files: [{ checksum: read.checksum, bytes: file }],
    report: {
      kind: "3mf",
      bodies: bodies.length,
      ...treeFacts(tree, plan, layout),
      skipped: 0,
      invalid: [],
      sewn: [],
      open: parts.flatMap((p, i) => (p.closed ? [] : [bodies[i]?.name ?? ""])),
      ...(read.unitFromFile !== undefined ? { unitFromFile: read.unitFromFile } : {}),
    },
  };
}

/** The document with one mesh step for an STL or OBJ file the engine read (mesh.load): one mesh body named like the file. `unit` is what the user chose. */
export function meshFileDocument(
  base: HalfCubeDocument,
  name: string,
  read: MeshFacts,
  file: Uint8Array,
  unit: MeshImportFeature["unit"],
  labels: Pick<ImportLabels, "componentName">,
  into: ImportPlace = {},
): ImportedDocument {
  const { component = ROOT_COMPONENT, layout = "keep", fresh = false } = into;
  const ids = new Ids(base.nextId);
  const stepId = ids.take("f");
  const bodyId = ids.take("b");
  const body: Body = { id: bodyId, name, createdBy: stepId, visible: true };
  const tree: FileTree = { components: [], bodies: [undefined] };
  const plan = planFor(base, name, tree, component, layout, fresh);
  const placed = placeBodies(base, component, plan, [body], () => ids.take("h"), labels.componentName);
  const step: MeshImportFeature = {
    id: stepId,
    type: "meshImport",
    name,
    component: placed.componentOf[0] ?? component,
    checksum: read.checksum,
    format: read.format === "obj" ? "obj" : "stl",
    unit,
    placement: { x: { value: 0, unit: "mm" }, y: { value: 0, unit: "mm" }, z: { value: 0, unit: "mm" } },
    body: bodyId,
  };
  const doc: HalfCubeDocument = { ...base, nextId: ids.value, components: placed.components, timeline: [...base.timeline, step] };
  return {
    doc,
    files: [{ checksum: read.checksum, bytes: file }],
    report: { kind: step.format, bodies: 1, ...treeFacts(tree, plan, layout), skipped: 0, invalid: [], sewn: [], open: read.closed ? [] : [name] },
  };
}

/** The lines of the report after an import: plain text, one fact per line; empty when there is nothing beyond the bodies themselves. */
export function reportLines(report: ImportReport, t: (key: string, values?: Record<string, string | number>) => string): string[] {
  const lines: string[] = [];
  if (report.components > 0) lines.push(t("files.import.report.components", { count: report.components }));
  if (report.repeated > 0) lines.push(t("files.import.report.repeated", { count: report.repeated }));
  if (report.equal !== undefined && report.equal > 0) lines.push(t("files.import.report.repeatedEqual", { count: report.equal }));
  if (report.folded > 0) lines.push(t("files.import.report.folded", { count: report.folded, max: MAX_COMPONENT_DEPTH }));
  if (report.flattened > 0) lines.push(t("files.import.report.flattened", { count: report.flattened }));
  if (report.otherFiles !== undefined && report.otherFiles > 0) lines.push(t("files.import.report.otherFiles", { count: report.otherFiles }));
  if (report.skipped > 0) lines.push(t("files.import.report.skipped", { count: report.skipped }));
  if (report.sewn.length > 0) lines.push(t("files.import.report.sewn", { names: report.sewn.join(", ") }));
  if (report.invalid.length > 0) lines.push(t("files.import.report.invalid", { names: report.invalid.join(", ") }));
  if (report.open.length > 0) lines.push(t("files.import.report.open", { names: report.open.join(", ") }));
  return lines;
}
