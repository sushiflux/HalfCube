// A project file inserted into the open document: everything the file holds comes in as one new component, a copy that depends on nothing around it. It keeps its
// component tree with the occurrences and joints in it, all its steps with their values and formulas, its sketches, bodies, materials, parameters and groups, so it can be edited like anything else
// in the document; the file itself is not linked to it. The linked parts inside the file (document/links.ts) stay parts of their own files: their links come along.
//
// What is put together here is one document, made before anything is changed (planInsertProject, a pure function): the ids of the file get a mark of their own
// (document/renumber.ts), names that are taken get a new one and the formulas follow, the steps go where a new step goes. The result is closed: no step of the
// part names anything outside it and nothing outside names anything in it. Materials and appearances belong to the document, not to a part of it: an equal entry
// is used again instead of being added twice, but never one that belongs to a linked part, here or in the file: those change with their file.
//
// What is not taken over, because it belongs to the whole document and not to a part of it: the document settings (the open document keeps its units; every
// length of the file means what it meant), the saved views, the start view and what is hidden of the origin, the analyses (one over "all bodies" would mean
// something else here) and the animations (they show the whole file with its own views). The rollback marker of the file is not one of this document either: the steps behind it come in switched off, so the part looks
// as the file does when it is opened.
//
// The same way of putting a file together serves the part that stays the part of its file (link-project.ts): embedProject adds the content, settledPlan checks the whole.
import { withCurrentFormat } from "../document/create.ts";
import { numberNamesInDocument } from "../document/migrate.ts";
import { recalculateOpened, refusalMessage, settleExpressions, withUnitsWritten } from "../document/expression-bindings.ts";
import { componentDepth, hasComponent, MAX_COMPONENT_DEPTH, nextComponentColor, ROOT_COMPONENT, settleBodyPlaces, subtreeHeight, withParent } from "../document/components.ts";
import { idNumber, markedId, markOf } from "../document/id-number.ts";
import { appearancesOf, materialsOf, MAX_MATERIAL_ENTRIES } from "../document/materials.ts";
import { jointsOf, settleJoints } from "../document/joints.ts";
import { linkedParts, linksOf, partMark, settleLinks } from "../document/links.ts";
import { hasOwnSpace, occurrencesOf } from "../document/occurrences.ts";
import { MAX_PARAMETER_NAME_LENGTH } from "../document/parameters.ts";
import { highestParameterNumber, nextParameterOf } from "../document/parameter-names.ts";
import { renumberDocument } from "../document/renumber.ts";
import { MAX_SELECTION_SETS, MAX_SELECTION_SET_NAME_LENGTH, selectionSetsOf } from "../document/selection-sets.ts";
import { freeLightName, lampsOf, lightGroupsOf, MAX_LAMPS, MAX_LIGHT_GROUPS } from "../document/lights.ts";
import { groupNameKey, groupsOf, groupSpan, settleStepGroups } from "../document/step-groups.ts";
import { shortened } from "../document/text.ts";
import { isDimension, type Appearance, type Component, type FileLink, type HalfCubeDocument, type PhysicalMaterial, type TimelineGroup } from "../document/types.ts";
import { lengthUnitOf } from "../document/units.ts";
import { documentProblems, serializeDocument } from "../document/validate.ts";
import { MAX_HISTORY_BYTES, MAX_PROJECT_ENTRIES, type LimitDetail } from "../engine/generated/protocol.ts";
import { ownAppearancesOf, ownMaterialsOf } from "../materials/own-look.ts";
import { componentNameError } from "../model/component-edit.ts";
import { insertionIndex } from "../model/doc-edit.ts";
import { surfaceLimit, surfacePicturesOf } from "../document/surface.ts";
import { MAX_DOCUMENT_MESH_BYTES, meshesNamedBy } from "../model/meshes.ts";
import { MAX_NAME_LENGTH, normalizeName, withSuppressed, type NameError } from "../model/timeline-edit.ts";

/** Why a project cannot be inserted; nothing was changed. */
export type InsertRefusal =
  | { reason: "not_found"; id: string }
  | { reason: "name"; error: NameError; name: string }
  /** The components would lie deeper than the document allows. */
  | { reason: "depth"; actual: number; allowed: number }
  | { reason: "materials" | "appearances" | "lamps" | "lightGroups"; actual: number; allowed: number }
  /** The document would be too large for a project file. */
  | { reason: "limit"; limit: LimitDetail }
  /** The document check, the formulas or the engine do not accept the result. */
  | { reason: "invalid"; problems: readonly string[] };

export interface InsertPlace {
  /** The name of the new component. */
  name: string;
  /** The component it lies in. */
  parent: string;
}

export interface InsertOptions extends InsertPlace {
  /** The counters of the document store, which may be ahead of the document (an undo gives no number back). */
  nextId?: number;
  nextParameter?: number;
  /** The size of a kept file (a mesh or a shape) by its checksum; undefined: unknown, counts as 0. */
  fileBytes?: (checksum: string) => number | undefined;
}

/** What came in, for the dialog and the tests. */
export interface InsertFacts {
  components: number;
  bodies: number;
  steps: number;
  /** Parameters that got another name, in the order of the file. */
  renamed: { from: string; to: string }[];
  /** Steps that are switched off because the file was rolled back before them. */
  rolledBack: number;
  /** Analyses of the file, which stay behind. */
  analyses: number;
  /** Animations of the file, which stay behind. */
  animations: number;
  /** Drawings of the file, which stay behind. */
  drawings: number;
  /** The selection sets were left out because the document would have too many. */
  setsLeftOut: boolean;
}

export type InsertPlan = { ok: true; doc: HalfCubeDocument; component: string; facts: InsertFacts } | { ok: false; refusal: InsertRefusal };

/** Numbers above this are no counters of a document somebody made; they do not push the counters of the open document up. */
const PLAUSIBLE_NUMBER = 1_000_000_000;

const keyOf = (name: string): string => name.normalize("NFC").toLowerCase();

/** What stands before the number of a name, for its next number: "Breite_2" gives "Breite_", "Breite" too. */
function numberStem(name: string, separator: string): { stem: string; number: number | null } {
  const numbered = (separator === "_" ? /^(.+_)(\d{1,9})$/u : /^(.*\D)(\d{1,9})$/u).exec(name);
  return numbered ? { stem: numbered[1]!, number: Number(numbered[2]) } : { stem: `${name}${separator}`, number: null };
}

const numberedName = ({ stem }: { stem: string }, limit: number, digits: string): string => shortened(stem, limit - digits.length) + digits;

/** Gives names that are free: one that is taken gets the next free number behind it ("Breite" to "Breite_2", "Extrusion4" to "Extrusion9"). */
export class FreeNames {
  private readonly taken = new Set<string>();
  private readonly next = new Map<string, number>();
  private readonly separator: string;
  private readonly limit: number;
  constructor(separator: string, limit: number, taken: Iterable<string>) {
    this.separator = separator;
    this.limit = limit;
    for (const name of taken) this.taken.add(this.key(name));
  }
  private key(name: string): string {
    return this.separator === "_" ? keyOf(name) : groupNameKey(name);
  }
  has(name: string): boolean {
    return this.taken.has(this.key(name));
  }
  claim(name: string): string {
    this.taken.add(this.key(name));
    return name;
  }
  /** A name like this one that nobody has. Parameters only count a number behind "_": the 2 of "M2" is part of the name. */
  like(name: string): string {
    const { stem, number } = numberStem(name, this.separator);
    for (let n = this.next.get(stem) ?? (number === null ? 2 : number + 1); ; n++) {
      const free = numberedName({ stem }, this.limit, String(n));
      if (this.has(free)) continue;
      this.next.set(stem, n + 1);
      return this.claim(free);
    }
  }
}

/** The numbers a document's ids go up to. */
function highestNumber(doc: HalfCubeDocument): number {
  let top = 0;
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (!Array.isArray(node)) {
      const { id } = node as { id?: unknown };
      const n = typeof id === "string" ? idNumber(id) : null;
      if (n !== null && n <= PLAUSIBLE_NUMBER) top = Math.max(top, n);
    }
    for (const child of Object.values(node)) visit(child);
  };
  visit(doc);
  return top;
}

/** The new numbers of the dimensions: all moved up by the same amount, or counted anew when the file's own numbers are out of any proportion. */
function dimensionNumbers(doc: HalfCubeDocument, from: number): { of: (n: number) => number; next: number } {
  const top = highestParameterNumber(doc);
  if (top < 1_000_000) return { of: (n) => from + n, next: from + top + 1 };
  const numbers = doc.timeline.flatMap((f) => (f.type === "sketch" ? f.sketch.constraints.flatMap((c) => (isDimension(c) && c.number !== undefined ? [c.number] : [])) : []));
  const rank = new Map([...new Set(numbers)].sort((a, b) => a - b).map((n, i) => [n, from + i]));
  return { of: (n) => rank.get(n) ?? n, next: from + rank.size };
}

const sameBut = (value: object, other: object): string => JSON.stringify(Object.entries({ ...value, id: "", ...other }).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

/**
 * The materials and appearances of the file that something in it uses: which ones the document has already (equal but for the id), and the ones to add. Those of a
 * linked part are always added: shared with anything else, they could be changed there; so all of them are when the whole file comes in as one (`linked`).
 * `looks` says what each id of the file is called in the document; the ids of the ones to add are still the file's.
 */
function looksOf(doc: HalfCubeDocument, file: HalfCubeDocument, linked: boolean): { looks: Map<string, string>; materials: Set<string>; appearances: Set<string> } {
  const bodies = file.components.flatMap((c) => c.bodies);
  const usedMaterials = new Set(bodies.flatMap((b) => (b.material === undefined ? [] : [b.material])));
  const materials = materialsOf(file).filter((m) => usedMaterials.has(m.id));
  const usedAppearances = new Set([
    ...bodies.flatMap((b) => [...(b.appearance === undefined ? [] : [b.appearance]), ...(b.faceAppearances ?? []).map((f) => f.appearance)]),
    ...materials.flatMap((m) => (m.appearance === undefined ? [] : [m.appearance])),
  ]);
  const looks = new Map<string, string>();
  const missing = { materials: new Set<string>(), appearances: new Set<string>() };
  const parts = linkedParts(file);
  const here = new Map(ownAppearancesOf(doc).map((a: Appearance) => [sameBut(a, {}), a.id]));
  for (const a of appearancesOf(file)) {
    if (!usedAppearances.has(a.id)) continue;
    const same = !linked && parts.outer(a.id) === null ? here.get(sameBut(a, {})) : undefined;
    if (same === undefined) missing.appearances.add(a.id);
    else looks.set(a.id, same);
  }
  const herePhysical = new Map(ownMaterialsOf(doc).map((m: PhysicalMaterial) => [sameBut(m, {}), m.id]));
  for (const m of materials) {
    // A material is the same only when the appearance it names is.
    const appearance = m.appearance === undefined ? undefined : looks.get(m.appearance);
    const same = linked || parts.outer(m.id) !== null || (m.appearance !== undefined && appearance === undefined) ? undefined : herePhysical.get(sameBut(m, appearance === undefined ? {} : { appearance }));
    if (same === undefined) missing.materials.add(m.id);
    else looks.set(m.id, same);
  }
  return { looks, ...missing };
}

/** A project file ready to be inserted: what the engine read of it, in the state it has when it is opened. */
export function projectToInsert(read: HalfCubeDocument): HalfCubeDocument {
  return recalculateOpened(numberNamesInDocument(read)).doc;
}

/**
 * The document with `file` (projectToInsert) in it as a new component, or why that cannot be. Nothing is changed and nothing is kept. The result has passed the
 * document's own check and its formulas are calculated; whether the engine can build it, only the engine says (insert-project-run.ts asks it).
 */
export function planInsertProject(doc: HalfCubeDocument, file: HalfCubeDocument, options: InsertOptions): InsertPlan {
  const place = checkedPlace(doc, file, options);
  if (!place.ok) return place;
  const embedded = embedProject(doc, file, { ...options, component: `h${freeNumber(doc, options.nextId)}`, linked: false, top: (top) => withParent({ ...top, name: place.name, color: nextComponentColor(doc) }, options.parent) });
  if (!embedded.ok) return embedded;
  const settled = settledPlan(embedded.doc, doc, options.fileBytes);
  return settled.ok ? { ok: true, doc: settled.doc, component: embedded.component, facts: embedded.facts } : settled;
}

type InsertRefused = { ok: false; refusal: InsertRefusal };
const refused = (refusal: InsertRefusal): InsertRefused => ({ ok: false, refusal });

/** The name for the new component in the form it is stored, or why the file cannot come in below this component. */
export function checkedPlace(doc: HalfCubeDocument, file: HalfCubeDocument, place: InsertPlace): { ok: true; name: string } | InsertRefused {
  if (!hasComponent(doc, place.parent)) return refused({ reason: "not_found", id: place.parent });
  const name = normalizeName(place.name);
  const error = componentNameError(doc, place.parent, name);
  if (error) return refused({ reason: "name", error, name });
  const tooDeep = depthRefusal(doc, file, [place.parent]);
  return tooDeep ? { ok: false, refusal: tooDeep } : { ok: true, name };
}

/** Why the components of the file would lie too deep in one of these components, or null. */
export function depthRefusal(doc: HalfCubeDocument, file: HalfCubeDocument, containers: readonly string[]): InsertRefusal | null {
  const depth = Math.max(0, ...containers.map((c) => componentDepth(doc, c))) + 1 + subtreeHeight(file, ROOT_COMPONENT);
  return depth > MAX_COMPONENT_DEPTH ? { reason: "depth", actual: depth, allowed: MAX_COMPONENT_DEPTH } : null;
}

/** A number for a new component. One number of the document's counter makes the mark, so no mark comes back, not after an undo either. */
export function freeNumber(doc: HalfCubeDocument, nextId = 1): number {
  let number = Math.max(doc.nextId, nextId);
  while (hasMark(doc, markOf(number))) number++;
  return number;
}

/** What the things of an earlier state of the same file are called here, by their ids: those that are still there keep their names and numbers. */
export interface FormerNames {
  parameters: ReadonlyMap<string, string>;
  /** Steps and groups of the time line. */
  steps: ReadonlyMap<string, string>;
  /** The numbers of the dimensions, by dimensionKey. */
  dimensions: ReadonlyMap<string, number>;
}

/** One dimension of a document: ids of constraints are unique in their sketch only. */
export const dimensionKey = (sketch: string, constraint: string): string => `${sketch} ${constraint}`;

export interface Embedding extends Pick<InsertOptions, "nextParameter"> {
  /** The id of the component that stands for the file. It makes the mark (partMark), so no id of the document may have that one. */
  component: string;
  /**
   * The file comes in as a part that stays the part of it (document/links.ts): its materials and appearances are never shared with equal ones of the document, every
   * length in its formulas is written with its unit, and its selection sets stay behind.
   */
  linked: boolean;
  /** The component that stands for the file, made from the file's top one: its name, its colour and what it lies in. */
  top: (top: Component) => Component;
  former?: FormerNames;
  /** Where its steps go in the time line; absent: where a new step goes. */
  at?: number;
  /** The steps go into a group of the document that is added again with them, so the file's own groups stay behind: a step is in one group only. */
  grouped?: boolean;
}

export type Embedded = { ok: true; doc: HalfCubeDocument; component: string; facts: InsertFacts } | InsertRefused;

/** The document with the content of the file added, not settled and not checked yet (settledPlan does that when everything around it is done). */
export function embedProject(doc: HalfCubeDocument, file: HalfCubeDocument, how: Embedding): Embedded {
  const own = looksOf(doc, file, how.linked);
  for (const [reason, here, coming] of [
    ["materials", materialsOf(doc).length, own.materials.size],
    ["appearances", appearancesOf(doc).length, own.appearances.size],
  ] as const) {
    if (coming > 0 && here + coming > MAX_MATERIAL_ENTRIES) return refused({ reason, actual: here + coming, allowed: MAX_MATERIAL_ENTRIES });
  }
  const { component, former } = how;
  const mark = partMark(component);
  if (mark === null) throw new Error(`"${component}" makes no mark.`);

  // The names of the parameters: one that the document has gets a number. The other names of the file are taken too, so no new name meets one of them.
  const hereNames = new Set(doc.parameters.map((p) => keyOf(p.name)));
  const keptNames = new Map(file.parameters.flatMap((p) => keptName(p, former?.parameters.get(markedId(p.id, mark)), "_", MAX_PARAMETER_NAME_LENGTH, (n) => hereNames.has(keyOf(n)))));
  for (const [from, to] of keptNames) if (from !== to) hereNames.add(keyOf(to));
  const parameterNames = new FreeNames("_", MAX_PARAMETER_NAME_LENGTH, [...hereNames, ...file.parameters.map((p) => p.name)]);
  const renamed = file.parameters.flatMap((p) => {
    const kept = keptNames.get(p.name);
    const to = kept ?? (hereNames.has(keyOf(p.name)) ? parameterNames.like(p.name) : p.name);
    return to === p.name ? [] : [{ from: p.name, to }];
  });

  const nextParameter = Math.max(nextParameterOf(doc), how.nextParameter ?? 0);
  const dimensions = former ? formerNumbers(file, mark, former.dimensions, nextParameter) : dimensionNumbers(file, nextParameter);

  const used = (list: readonly { id: string }[], wanted: ReadonlySet<string>) => list.filter((e) => wanted.has(e.id));
  const { views: _views, analyses: _analyses, animations: _animations, render: _render, drawings: _drawings, materials: _materials, appearances: _appearances, ...rest } = !how.linked && lengthUnitOf(file.settings) === lengthUnitOf(doc.settings) ? file : withUnitsWritten(file);
  if (how.linked) delete rest.selectionSets;
  const part = renumberDocument(
    {
      ...rest,
      ...(own.materials.size > 0 ? { materials: used(materialsOf(file), own.materials) as PhysicalMaterial[] } : {}),
      ...(own.appearances.size > 0 ? { appearances: used(appearancesOf(file), own.appearances) as Appearance[] } : {}),
    },
    { mark, top: component, looks: own.looks, dimension: dimensions.of, parameters: new Map(renamed.map((r) => [r.from, r.to])) },
  );

  // The steps: the ones behind the file's rollback marker are switched off, and their names are free ones.
  const marker = part.rollbackBefore === undefined ? -1 : part.timeline.findIndex((f) => f.id === part.rollbackBefore);
  const behind = marker < 0 ? [] : part.timeline.slice(marker).filter((f) => f.suppressed !== true).map((f) => f.id);
  const partGroups = how.grouped ? [] : groupsOf(part);
  const timelineNames = [...doc.timeline, ...groupsOf(doc)].map((x) => x.name);
  const taken = new Set(timelineNames.map(groupNameKey));
  const keptSteps = new Map([...part.timeline, ...partGroups].flatMap((x) => keptName(x, former?.steps.get(x.id), " ", MAX_NAME_LENGTH, (n) => taken.has(groupNameKey(n))).map(([from, to]) => [x.id, { from, to }] as const)));
  for (const { from, to } of keptSteps.values()) if (from !== to) taken.add(groupNameKey(to));
  const free = new FreeNames(" ", MAX_NAME_LENGTH, [...timelineNames, ...part.timeline.map((f) => f.name), ...partGroups.map((g) => g.name), ...[...keptSteps.values()].map((k) => k.to)]);
  const freeName = <T extends { id: string; name: string }>(thing: T): T => {
    const kept = keptSteps.get(thing.id);
    if (kept) return kept.to === thing.name ? thing : { ...thing, name: kept.to };
    return taken.has(groupNameKey(thing.name)) ? { ...thing, name: free.like(thing.name) } : thing;
  };
  const steps = withSuppressed(part, behind, true).timeline.map(freeName);

  const at = how.at ?? insertionIndex(doc);
  const timeline = [...doc.timeline.slice(0, at), ...steps, ...doc.timeline.slice(at)];
  // A marker inside a group: what comes in at it belongs to that group, and a step is in one group only.
  const spans = groupsOf(doc).map((g) => groupSpan(doc, g));
  const inside = spans.some((s) => s !== null && s.first < at && s.last >= at);
  const before = spans.filter((s) => s !== null && s.first < at).length;
  const groups: TimelineGroup[] = inside ? [...groupsOf(doc)] : [...groupsOf(doc).slice(0, before), ...partGroups.map(freeName), ...groupsOf(doc).slice(before)];

  const components = part.components.map((c): Component => {
    // A component with occurrences has no parent: they say what it lies in, and the one for the file's top component follows its new id.
    if (c.id !== component) return c.parent === undefined && !hasOwnSpace(part, c.id) ? withParent(c, component) : c;
    const { hidden: _hidden, parent: _parent, ...top } = c;
    return how.top(top);
  });

  const sets = selectionSetsOf(part);
  const setsFit = selectionSetsOf(doc).length + sets.length <= MAX_SELECTION_SETS;
  const setNames = new FreeNames(" ", MAX_SELECTION_SET_NAME_LENGTH, [...selectionSetsOf(doc), ...sets].map((s) => s.name));
  const hereSets = new Set(selectionSetsOf(doc).map((s) => groupNameKey(s.name)));

  // A linked part keeps the names of its file.
  const named = <T extends { name: string }>(here: readonly T[], coming: readonly T[]): T[] =>
    coming.reduce<T[]>((all, x) => [...all, how.linked ? x : { ...x, name: freeLightName(all, x.name) }], [...here]);

  const listed = <K extends string, T>(key: K, list: readonly T[]): Partial<Record<K, T[]>> => (list.length > 0 ? ({ [key]: [...list] } as Record<K, T[]>) : {});
  const joined: HalfCubeDocument = withCurrentFormat({
    ...doc,
    nextId: Math.max(doc.nextId, idNumber(component)! + 1, highestNumber(file) + 1),
    ...(dimensions.next > 0 ? { nextParameter: dimensions.next } : {}),
    parameters: [...doc.parameters, ...part.parameters],
    components: [...doc.components, ...components],
    timeline,
    ...listed("occurrences", [...occurrencesOf(doc), ...occurrencesOf(part)]),
    // The joints of the file come along: those of its top component lie in the new one, which stays in the space it is put in, so every path still starts there.
    ...listed("joints", [...jointsOf(doc), ...jointsOf(part)]),
    // A folder of a link is told from the folder of the file it stands in, so it says nothing here; the name is looked for next to this project.
    ...listed("links", [...linksOf(doc), ...linksOf(part).map(({ folder: _folder, ...link }): FileLink => link)]),
    ...listed("stepGroups", groups),
    ...listed("lamps", named(lampsOf(doc), lampsOf(part))),
    ...listed("lightGroups", named(lightGroupsOf(doc), lightGroupsOf(part))),
    ...listed("materials", [...materialsOf(doc), ...materialsOf(part)]),
    ...listed("appearances", [...appearancesOf(doc), ...appearancesOf(part)]),
    ...(setsFit ? listed("selectionSets", [...selectionSetsOf(doc), ...sets.map((s) => (hereSets.has(groupNameKey(s.name)) ? { ...s, name: setNames.like(s.name) } : s))]) : {}),
  });
  return {
    ok: true,
    doc: joined,
    component,
    facts: {
      components: components.length,
      bodies: components.reduce((n, c) => n + c.bodies.length, 0),
      steps: steps.length,
      renamed,
      rolledBack: behind.length,
      analyses: file.analyses?.length ?? 0,
      animations: file.animations?.length ?? 0,
      drawings: file.drawings?.length ?? 0,
      setsLeftOut: !setsFit,
    },
  };
}

/** The document as the store will hold it after a commit of `joined` onto `before`, or why it cannot be. What the store does with every commit is done here already, so what is checked is what comes to be. */
export function settledPlan(joined: HalfCubeDocument, before: HalfCubeDocument, fileBytes: InsertOptions["fileBytes"]): { ok: true; doc: HalfCubeDocument } | InsertRefused {
  const settled = settleExpressions(withCurrentFormat(joined));
  if (!settled.ok) return refused({ reason: "invalid", problems: [refusalMessage({ kind: "invalid", problems: settled.problems })] });
  const doc = settleLinks(settleJoints(settleBodyPlaces(settleStepGroups(settled.doc), before)));
  // Asked before the check of the document, which knows these limits too but only as a sentence.
  for (const [reason, actual, allowed] of [
    ["lamps", lampsOf(doc).length, MAX_LAMPS],
    ["lightGroups", lightGroupsOf(doc).length, MAX_LIGHT_GROUPS],
  ] as const) {
    if (actual > allowed) return refused({ reason, actual, allowed });
  }
  const pictures = surfaceLimit(surfacePicturesOf(doc));
  if (pictures) return refused({ reason: "limit", limit: pictures });
  const problems = documentProblems(doc);
  if (problems.length > 0) return refused({ reason: "invalid", problems });
  const limit = tooLarge(doc, fileBytes ?? (() => undefined));
  return limit ? refused({ reason: "limit", limit }) : { ok: true, doc };
}

/**
 * The name a thing had here before, as [name in the file, name here], when it still says the same: it is the name of the file, or that name with the number it got
 * because it was taken. Empty for a thing that is new, was renamed in the file, or whose name something else has by now.
 */
function keptName(thing: { name: string }, former: string | undefined, separator: string, limit: number, taken: (name: string) => boolean): [string, string][] {
  if (former === undefined || taken(former)) return [];
  if (former === thing.name) return [[thing.name, former]];
  const digits = /\d+$/.exec(former)?.[0];
  if (digits === undefined) return [];
  return numberedName(numberStem(thing.name, separator), limit, digits) === former ? [[thing.name, former]] : [];
}

/** The numbers of the dimensions of a newer state: those the document had already stay, a new one gets the next free number. */
function formerNumbers(file: HalfCubeDocument, mark: string, former: ReadonlyMap<string, number>, from: number): { of: (n: number) => number; next: number } {
  const numbers = new Map<number, number>();
  const fresh = new Set<number>();
  for (const f of file.timeline) {
    if (f.type !== "sketch") continue;
    for (const c of f.sketch.constraints) {
      if (!isDimension(c) || c.number === undefined) continue;
      const had = former.get(dimensionKey(markedId(f.id, mark), markedId(c.id, mark)));
      if (had === undefined) fresh.add(c.number);
      else numbers.set(c.number, had);
    }
  }
  let next = from;
  for (const n of [...fresh].sort((a, b) => a - b)) if (!numbers.has(n)) numbers.set(n, next++);
  return { of: (n) => numbers.get(n) ?? n, next };
}

/** An id of the document has the mark (a document made elsewhere may have ids of any shape). */
export function hasMark(doc: HalfCubeDocument, mark: string): boolean {
  let found = false;
  const visit = (node: unknown): void => {
    if (found || node === null || typeof node !== "object") return;
    const id = (node as { id?: unknown }).id;
    if (typeof id === "string" && id.startsWith(mark, 1)) found = true;
    for (const child of Object.values(node)) visit(child);
  };
  visit(doc);
  return found;
}

/** The entries every project file has besides the files it names: the manifest, the history and the picture. */
const OWN_ENTRIES = 3;

/** The limit of a project file the document would break, or null. Found now, because a document that cannot be saved must never come to be. */
function tooLarge(doc: HalfCubeDocument, fileBytes: (checksum: string) => number | undefined): LimitDetail | null {
  const history = new TextEncoder().encode(serializeDocument(doc)).byteLength;
  if (history > MAX_HISTORY_BYTES) return { what: "historyBytes", actual: history, allowed: MAX_HISTORY_BYTES };
  const files = [...new Set(meshesNamedBy(doc).map((m) => m.checksum))];
  if (files.length + OWN_ENTRIES > MAX_PROJECT_ENTRIES) return { what: "entries", actual: files.length + OWN_ENTRIES, allowed: MAX_PROJECT_ENTRIES };
  const bytes = files.reduce((sum, checksum) => sum + (fileBytes(checksum) ?? 0), 0);
  return bytes > MAX_DOCUMENT_MESH_BYTES ? { what: "meshBytes", actual: bytes, allowed: MAX_DOCUMENT_MESH_BYTES } : null;
}
