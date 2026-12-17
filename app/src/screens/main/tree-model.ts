// The browser tree as a flat list of rows, built from the document and the step states of the last rebuild. Pure and
// testable. The components are nested: each has its own row and, when it is open, what belongs to it and the components in it. Origin planes and axes are fixed (they are always there); only whether they are shown is stored in the document
// (OriginHidden), and a row says so with its eye.
import type { EndedBody, StepStatus } from "../../engine/generated/protocol.ts";
import type { Analysis, Body, Component, Feature, HalfCubeDocument, NamedView, OriginPlane, SelectionSet } from "../../document/types.ts";
import { meshBodyIds } from "../../document/analysis-resolve.ts";
import { bodiesInSubtree, componentPath, parentOf, ROOT_COMPONENT } from "../../document/components.ts";
import { isConstructionFeature } from "../../document/construction-visible.ts";
import { originVisibilityOf } from "../../document/origin-hidden.ts";
import { transparencyOf } from "../../document/body-transparency.ts";
import { findAppearance, findMaterial } from "../../document/materials.ts";
import { effectiveAppearance, type AppearanceLook } from "../../materials/appearance.ts";
import { stepFor } from "../../steps/registry.ts";
import { bodyIsBuilt, stepLook, type StepLook } from "./timeline-edit-model.ts";
import { COORDINATE_SYSTEM_GLYPH } from "../../steps/coordinateSystem/glyph.ts";
import { CURVE3D_GLYPH } from "../../steps/curve3d/glyph.ts";
import { COORDINATE_SYSTEM_PARTS, coordinateSystemPartId, type CoordinateSystemPart } from "../../viewport/construction-pick.ts";
import type { EntityRef, FitTarget } from "../../viewport/types.ts";

export type TreeRowKind = "component" | "origin" | "plane" | "axis" | "folder" | "datum" | "sketch" | "body" | "settings" | "units" | "massUnits" | "views" | "view" | "analyses" | "analysis" | "selectionSets" | "selectionSet";
export type StepState = StepStatus["state"];

/**
 * The eye of a row: whether the thing is shown in the 3D view. A row has it only where hiding is possible (the origin and its planes and
 * axes, the sketches, the construction geometry and the bodies that are in the model).
 */
export interface RowEye {
  /** The row's own eye: on = shown. */
  shown: boolean;
  /** True when something above hides this row (the origin node hides its planes and axes): its eye is off, dimmed and cannot be switched. */
  covered: boolean;
  /** What hides it is the component it lies in (the tip says so). */
  byComponent?: true;
}

export interface TreeRow {
  /** Unique and stable, e.g. "component:root", "plane:xy", "sketch:f1", "folder:sketches". */
  id: string;
  kind: TreeRowKind;
  label: string;
  /** 0 for the top component. */
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  plane?: OriginPlane;
  axis?: "x" | "y" | "z";
  /** On a construction row: what kind of construction step, or part of a coordinate system, it is (its symbol); a 3D curve is a construction row too. */
  datum?: "plane" | "axis" | "point" | typeof COORDINATE_SYSTEM_GLYPH | typeof CURVE3D_GLYPH;
  /** On a row below a coordinate system: which of its parts it is (`featureId` names the coordinate system). */
  part?: CoordinateSystemPart;
  /** The timeline step behind a sketch, construction or body row. */
  featureId?: string;
  bodyId?: string;
  /** On a body row: the body is made of the triangles of a mesh file. */
  mesh?: true;
  state?: StepState;
  /** A body row: the step that failed on the body (a later step that joins into it or extrudes one of its faces, or the step that made it). */
  failedStepId?: string;
  /** Why the step behind the row failed (and which step to fix, when it is another one), or what its warning says; only on a failed step or a step with a warning. */
  reason?: string;
  /** On a sketch row whose step is switched off or lies behind the rollback marker (and on no other row): how it is shown differently. */
  look?: StepLook;
  /** The saved view behind a "view" row. */
  viewId?: string;
  /** The number of views, on the "views" node, of analysis entries, on the "analyses" node, or of bodies, on a folded folder "Körper" of an assembly. */
  count?: number;
  /** The selection set behind a "selectionSet" row (absent on the row that is the name field of a set that is about to be made). */
  setId?: string;
  /** The analysis entry behind an "analysis" row, its kind, and the small text after its name (what it points at). */
  analysisId?: string;
  analysisKind?: Analysis["kind"];
  detail?: string;
  /** The eye of the row (absent: the row cannot be hidden). */
  eye?: RowEye;
  /** The component behind a component row. */
  componentId?: string;
  /** The component the row belongs to: a component row to itself, everything in a component to that one. Absent on the rows outside the components. */
  component?: string;
  /** On the origin rows of a component below the top one: the part they stand for, as the command origin.setHidden names it (the row's own id has the component in it). */
  originPart?: string;
  /**
   * On a body row: the step that used the body up (a combine that did not keep its tools, a remove), as the engine reports it (ModelResult.endedBodies).
   * The body is no longer in the model, so the row says so and offers nothing that needs the body (no see-through menu, nothing to zoom to).
   */
  endedBy?: { stepId: string; stepName: string; /** "usedUp": a combine took it as a tool; "removed": a remove took it out. */ how: "usedUp" | "removed" };
  /** On a body row: how see-through the body is, in percent (only while above 0; absent = opaque). */
  transparency?: number;
  /** On a collapsed row that holds bodies (the component, the folder "Körper"): some body below it is see-through, so the row shows the drop. */
  transparentBelow?: boolean;
  /** On a body row: what the dot before the name and the tip of the row say (the appearance, the physical material). Absent: the body has neither, it follows the theme. */
  appearance?: RowAppearance;
}

/** The appearance and material of a body row: the dot shows `look`, the tip names the rest. */
export interface RowAppearance {
  /** The values the whole body is drawn with (its own appearance or its material's); null when only single faces have an appearance of their own. */
  look: AppearanceLook | null;
  /** The name of that appearance; null together with a null look. */
  name: string | null;
  /** The look comes from the physical material, not from the body itself. */
  fromMaterial: boolean;
  /** How many faces have an appearance of their own. */
  faces: number;
  /** The physical material of the body, for the tip. */
  material: { name: string; density: number } | null;
}

/** The dot and tip of a body row, or undefined for a body that has neither an appearance nor a material. */
export function rowAppearanceOf(doc: Pick<HalfCubeDocument, "materials" | "appearances">, body: Pick<Body, "material" | "appearance" | "faceAppearances">): RowAppearance | undefined {
  const effective = effectiveAppearance(doc, body);
  const material = body.material === undefined ? undefined : findMaterial(doc, body.material);
  const name = effective.appearanceId === null ? null : (findAppearance(doc, effective.appearanceId)?.name ?? null);
  const faces = effective.faces.length;
  if (effective.body === null && faces === 0 && !material) return undefined;
  return {
    look: effective.body,
    name,
    fromMaterial: effective.source === "material",
    faces,
    material: material ? { name: material.name, density: material.density } : null,
  };
}

export interface TreeText {
  origin: string;
  planes: Record<OriginPlane, string>;
  axes: Record<"x" | "y" | "z", string>;
  sketches: string;
  bodies: string;
  /** The name of the folder of the construction planes, axes, points and coordinate systems; without it the tree has no such folder. */
  construction?: string;
  /** The name of the folder of the 3D curves; without it the tree has no such folder (and the curves stand in none). */
  curves3d?: string;
  /** The words of the parts of a coordinate system ("XY-Ebene", "X-Achse", "Ursprung"); without them the rows show the letters and the origin's word. */
  systemParts?: Readonly<Record<CoordinateSystemPart, string>>;
}

export interface TreeInput {
  doc: HalfCubeDocument;
  steps: readonly StepStatus[];
  /** The bodies that a step used up, with that step (the engine's answer of the shown model); absent: none. */
  endedBodies?: readonly EndedBody[];
  /** Ids of folders and rows that are open. Rows that are not listed are closed. */
  expanded: ReadonlySet<string>;
  text: TreeText;
}

/** The row ids of the origin node and of the plane and axis rows below it, as the command origin.setHidden names them ("origin", "plane:xz", "axis:y"). */
export const ORIGIN_ROW_ID = "origin";

export const planeOrder: readonly OriginPlane[] = ["xy", "xz", "yz"];

/** The folder of the construction steps (planes, axes, points, coordinate systems): its eye shows and hides all of them, each row has its own. */
export const CONSTRUCTION_FOLDER_ID = "folder:construction";
/** The folder of the 3D curves, after "Konstruktion": its eye shows and hides all curves, each row has its own. */
export const CURVES_FOLDER_ID = "folder:curves3d";

/**
 * The steps whose eye the eye of a folder or a row switches (the command construction.setVisible): a construction or curve row its step, the folder
 * "Konstruktion" its planes, axes, points and coordinate systems, the folder "3D-Kurven" its curves; null for any other row.
 */
export function eyeStepsOfRow(row: Pick<TreeRow, "id" | "kind" | "featureId" | "component">, doc: Pick<HalfCubeDocument, "timeline">): string[] | null {
  if (row.kind === "datum" && row.featureId !== undefined) return [row.featureId];
  // The folder of a component is about the steps of that component only.
  const component = row.component ?? ROOT_COMPONENT;
  const mine = doc.timeline.filter((f) => f.component === component);
  if (row.id === inComponent(CONSTRUCTION_FOLDER_ID, component)) return mine.filter((f) => isConstructionFeature(f) && f.type !== "curve3d").map((f) => f.id);
  if (row.id === inComponent(CURVES_FOLDER_ID, component)) return mine.filter((f) => f.type === "curve3d").map((f) => f.id);
  return null;
}
const DATUM_OF_TYPE = { constructionPlane: "plane", constructionAxis: "axis", constructionPoint: "point", coordinateSystem: COORDINATE_SYSTEM_GLYPH, curve3d: CURVE3D_GLYPH } as const;
const DATUM_OF_PART = { xy: "plane", xz: "plane", yz: "plane", x: "axis", y: "axis", z: "axis", origin: "point" } as const satisfies Readonly<Record<CoordinateSystemPart, "plane" | "axis" | "point">>;

const FALLBACK_PART_WORDS = (origin: string): Readonly<Record<CoordinateSystemPart, string>> => ({ xy: "XY", xz: "XZ", yz: "YZ", x: "X", y: "Y", z: "Z", origin });

/**
 * The rows below an open coordinate system: its three planes, three axes and its origin. Each part is named by its own words ("XY-Ebene", "X-Achse") without the name of the system, which the row above
 * already carries; the words of the origin planes ("Oben", "Vorne") would be wrong for a coordinate system that is turned. The eye belongs to the coordinate system as a whole.
 */
function partRows(featureId: string, words: Readonly<Record<CoordinateSystemPart, string>>, depth: number): TreeRow[] {
  return COORDINATE_SYSTEM_PARTS.map((part) => ({
    id: `datum:${featureId}:${part}`,
    kind: "datum",
    label: words[part],
    depth,
    hasChildren: false,
    expanded: false,
    datum: DATUM_OF_PART[part],
    part,
    featureId,
  }));
}

/** The row ids of the document settings node and its "Einheiten" row; they stand above the component and are not part of buildTree. */
export const SETTINGS_ROW_ID = "settings";
export const UNITS_ROW_ID = "units";
export const MASS_UNITS_ROW_ID = "massUnits";

/**
 * The node "Dokumenteinstellungen" with its rows "Einheiten" and "Masseneinheit": the document units are chosen here, in the tree, and not only in the
 * settings dialog (a deliberate exception). Open or closed, the node is the first row of the tree.
 */
export function settingsRows(expanded: boolean, text: { documentSettings: string; units: string; massUnit: string }): TreeRow[] {
  const rows: TreeRow[] = [{ id: SETTINGS_ROW_ID, kind: "settings", label: text.documentSettings, depth: 0, hasChildren: true, expanded }];
  if (expanded) {
    rows.push({ id: UNITS_ROW_ID, kind: "units", label: text.units, depth: 1, hasChildren: false, expanded: false });
    rows.push({ id: MASS_UNITS_ROW_ID, kind: "massUnits", label: text.massUnit, depth: 1, hasChildren: false, expanded: false });
  }
  return rows;
}

/** The row ids of the node "Ansichten" (the saved camera views of the document) and of one view in it. */
export const VIEWS_ROW_ID = "views";
export const viewRowId = (viewId: string): string => `view:${viewId}`;

/**
 * The node "Ansichten" and, when it is open, one row per saved view in the order they were saved. The node belongs to the document,
 * not to a component, so it stands below the component rows and outside the active component's band.
 */
export function viewRows(views: readonly NamedView[], expanded: boolean, text: { views: string }): TreeRow[] {
  const rows: TreeRow[] = [{ id: VIEWS_ROW_ID, kind: "views", label: text.views, depth: 0, hasChildren: true, expanded, count: views.length }];
  if (expanded) for (const v of views) rows.push({ id: viewRowId(v.id), kind: "view", label: v.name, depth: 1, hasChildren: false, expanded: false, viewId: v.id });
  return rows;
}

/** The row ids of the node "Analysen" (the analysis entries of the document) and of one entry in it. */
export const ANALYSES_ROW_ID = "analyses";
export const analysisRowId = (id: string): string => `analysis:${id}`;

/**
 * The node "Analysen" and, when it is open, one row per entry in the order they were made. Like the views the node belongs to the document,
 * not to a component. Each entry has the eye that shows and hides it; `detail` says what it points at (the window words it).
 */
export function analysisRows(entries: readonly Analysis[], expanded: boolean, text: { analyses: string }, detailOf: (entry: Analysis) => string): TreeRow[] {
  const rows: TreeRow[] = [{ id: ANALYSES_ROW_ID, kind: "analyses", label: text.analyses, depth: 0, hasChildren: true, expanded, count: entries.length }];
  if (expanded) {
    for (const e of entries) {
      rows.push({ id: analysisRowId(e.id), kind: "analysis", label: e.name, depth: 1, hasChildren: false, expanded: false, analysisId: e.id, analysisKind: e.kind, detail: detailOf(e), eye: { shown: e.visible, covered: false } });
    }
  }
  return rows;
}

/** The row ids of the folder "Auswahlsätze" (the selection sets of the document), of one set in it and of the row that is the name field of a set that is about to be made. */
export const SELECTION_SETS_ROW_ID = "selectionSets";
export const selectionSetRowId = (id: string): string => `set:${id}`;
export const NEW_SELECTION_SET_ROW_ID = "set:new";

/**
 * The folder "Auswahlsätze" and, when it is open, one row per set in the order they were made, then the row of a set that is about to be made. Like the views
 * the folder belongs to the document, not to a component, so it stands at the end of the tree, outside the active component's band.
 */
export function selectionSetRows(sets: readonly SelectionSet[], expanded: boolean, text: { sets: string; newSet: string }, creating: boolean): TreeRow[] {
  const rows: TreeRow[] = [{ id: SELECTION_SETS_ROW_ID, kind: "selectionSets", label: text.sets, depth: 0, hasChildren: true, expanded, count: sets.length }];
  if (expanded) {
    for (const s of sets) rows.push({ id: selectionSetRowId(s.id), kind: "selectionSet", label: s.name, depth: 1, hasChildren: false, expanded: false, setId: s.id, count: s.members.length });
    if (creating) rows.push({ id: NEW_SELECTION_SET_ROW_ID, kind: "selectionSet", label: text.newSet, depth: 1, hasChildren: false, expanded: false });
  }
  return rows;
}

/**
 * The context menu a row has: the see-through value for a body and a component, "Skizzenebene neu wählen" for a sketch; none for every other
 * row (origin, planes, axes, folders, views, analyses, settings). A row has at most one.
 */
export type RowMenu = "transparency" | "sketchPlane" | "step";
export function rowMenuOf(row: TreeRow): RowMenu | null {
  if (row.kind === "body" && row.bodyId !== undefined) return row.endedBy ? null : "transparency";
  if (row.kind === "component" && row.componentId !== undefined) return "transparency";
  if (row.kind === "sketch" && row.featureId !== undefined) return "sketchPlane";
  // A construction step or a 3D curve has the menu of its step; a part of a coordinate system is no step.
  if (isStepRow(row)) return "step";
  return null;
}

/**
 * Whether the row a selection id names has gone from the document (its sketch, body or construction step was deleted or undone away). A part of a
 * coordinate system ("datum:f1:xy") is no step of its own: it goes with its system, whose id is the middle part.
 */
export function selectedRowGone(rowId: string, doc: Pick<HalfCubeDocument, "timeline" | "components">): boolean {
  if (rowId.startsWith("sketch:")) return !doc.timeline.some((f) => `sketch:${f.id}` === rowId);
  if (rowId.startsWith("component:")) return !doc.components.some((c) => componentRowId(c.id) === rowId);
  if (rowId.startsWith("body:")) return !doc.components.some((c) => c.bodies.some((b) => `body:${b.id}` === rowId));
  if (rowId.startsWith("datum:")) {
    const stepId = rowId.slice("datum:".length).split(":")[0];
    return !doc.timeline.some((f) => f.id === stepId && isConstructionFeature(f));
  }
  return false;
}

/**
 * What "Zoom auf Auswahl" frames for the item selected in the tree: a body, a component that holds bodies or a sketch. Everything else
 * (document settings, units, the origin and its parts, folders, views, analyses) has no extent in the view and gives null.
 */
export function fitTargetOfRow(row: TreeRow | undefined, doc: Pick<HalfCubeDocument, "components">): FitTarget | null {
  if (!row) return null;
  if (row.kind === "body" && row.bodyId) return row.endedBy ? null : { kind: "body", bodyId: row.bodyId };
  if (row.kind === "sketch" && row.featureId) return { kind: "sketch", sketchId: row.featureId };
  if (row.kind === "component" && row.componentId) {
    return bodiesInSubtree(doc, row.componentId).length > 0 ? { kind: "component", componentId: row.componentId } : null;
  }
  return null;
}

/**
 * What the 3D view marks as selected for the row selected in the tree: the construction geometry of a construction row (a plane, an axis, a point),
 * the whole coordinate system for its row (by the bare step id, so all its parts take the selection look), one part for a part row. Null for every
 * other row, which has no construction geometry to mark.
 */
export function viewRefOfRow(row: TreeRow | undefined): EntityRef | null {
  if (row?.kind !== "datum" || row.featureId === undefined) return null;
  return { kind: "construction", stepId: row.part === undefined ? row.featureId : coordinateSystemPartId(row.featureId, row.part) };
}

/** The row of a construction step or a 3D curve itself (not of a part of a coordinate system): it is renamed and deleted like a sketch. */
export const isStepRow = (row: TreeRow): boolean => row.kind === "datum" && row.part === undefined && row.featureId !== undefined;

/**
 * What a click on the row names in the 3D view while a command asks for something there: an origin plane, a construction step or a part of a coordinate
 * system; null for every other row.
 */
export function pickRefOfRow(row: TreeRow): EntityRef | null {
  return row.kind === "plane" && row.plane !== undefined ? { kind: "plane", plane: row.plane } : viewRefOfRow(row);
}

/** The ids of the rows of a component and of the folders in it. Those of the top component are the plain ones ("folder:sketches"). */
export const componentRowId = (id: string): string => `component:${id}`;
export const inComponent = (rowId: string, component: string): string => (component === ROOT_COMPONENT ? rowId : `${rowId}:${component}`);

/** Rows that are open when the window starts. */
export const initiallyExpanded: readonly string[] = ["component:root", "folder:sketches", CONSTRUCTION_FOLDER_ID, CURVES_FOLDER_ID, "folder:bodies"];

/** The rows that open when a component becomes the active one: the way down to it, and the folders in it. */
export const expandedFor = (doc: Pick<HalfCubeDocument, "components">, id: string): string[] => [
  ...componentPath(doc, id).map((c) => componentRowId(c.id)),
  ...["folder:sketches", CONSTRUCTION_FOLDER_ID, CURVES_FOLDER_ID, "folder:bodies"].map((folder) => inComponent(folder, id)),
];

/**
 * The state a body row shows: the step that made it, and every later step that works on the body (a join into it, an extrusion of one of
 * its faces). A failure of any of them is shown at the body, with the step that failed; a warning only when nothing failed.
 * Construction geometry (a plane, axis, point or coordinate system) only refers to a body and never builds or changes it, so its state is
 * its own and never marks the body it refers to.
 */
export function bodyState(doc: Pick<HalfCubeDocument, "timeline">, stateOf: ReadonlyMap<string, StepState>, body: { id: string; createdBy: string }): { state: StepState | undefined; failedStepId?: string } {
  return bodyStates(doc, stateOf)(body);
}

/** bodyState for many bodies: the steps that failed or warned are gone through once, so a document of hundreds of bodies costs no more than its few bad steps. */
function bodyStates(doc: Pick<HalfCubeDocument, "timeline">, stateOf: ReadonlyMap<string, StepState>): (body: { id: string; createdBy: string }) => { state: StepState | undefined; failedStepId?: string } {
  const failedOn = new Map<string, string>();
  const warnedOn = new Set<string>();
  for (const f of doc.timeline) {
    const state = stateOf.get(f.id);
    if ((state !== "error" && state !== "warning") || isConstructionFeature(f)) continue;
    for (const body of stepFor(f).affectedBodies(f)) {
      if (state === "warning") warnedOn.add(body);
      else if (!failedOn.has(body)) failedOn.set(body, f.id);
    }
  }
  return (body) => {
    const own = stateOf.get(body.createdBy);
    const failed = own === "error" ? body.createdBy : failedOn.get(body.id);
    if (failed !== undefined) return { state: "error", failedStepId: failed };
    return { state: own === "warning" || warnedOn.has(body.id) ? "warning" : own };
  };
}

const appearanceOfRow = (doc: Pick<HalfCubeDocument, "materials" | "appearances">, body: Pick<Body, "material" | "appearance" | "faceAppearances">): { appearance?: RowAppearance } => {
  const appearance = rowAppearanceOf(doc, body);
  return appearance ? { appearance } : {};
};

/**
 * The rows of the components. Each component has its row and, when it is open, what belongs to it (the origin, its sketches, construction geometry, curves and
 * bodies), then the components in it. A single body stands directly below its component, several stand in the folder "Körper"; the top component always has the
 * folder while it is the only one.
 */
export function buildTree({ doc, steps, endedBodies, expanded, text }: TreeInput): TreeRow[] {
  const statusOf = new Map(steps.map((s) => [s.featureId, s]));
  const stateOf = new Map(steps.map((s) => [s.featureId, s.state]));
  const rows: TreeRow[] = [];
  const open = (id: string) => expanded.has(id);
  const meshBodies = meshBodyIds(doc);
  // A body a step used up is still listed (it was made by a step that stays), with the step that ended it; it is not in the model any more.
  const endedStep = new Map((endedBodies ?? []).map((e) => [e.body, e.step]));
  const stepOf = new Map(doc.timeline.map((f) => [f.id, f]));
  const stateOfBody = bodyStates(doc, stateOf);
  const single = doc.components.length <= 1;

  // Everything that is asked once per component is sorted by component first, so a large assembly is gone through once.
  const own = new Map<string, Feature[]>();
  for (const f of doc.timeline) (own.get(f.component) ?? own.set(f.component, []).get(f.component)!).push(f);
  const children = new Map<string, Component[]>();
  for (const c of doc.components) {
    const parent = parentOf(c);
    if (parent !== null) (children.get(parent) ?? children.set(parent, []).get(parent)!).push(c);
  }
  /** Some body of the component or below it is see-through. */
  const transparentIn = (c: Component): boolean => builtBodies(c).some((b) => !endedStep.has(b.id) && transparencyOf(b) > 0) || (children.get(c.id) ?? []).some(transparentIn);
  // A body whose step is switched off or lies behind the rollback marker is not built: the engine has no such body, so it is not listed.
  const builtBodies = (c: Component): Body[] => c.bodies.filter((b) => bodyIsBuilt(stateOf.get(b.createdBy)));

  const visibility = originVisibilityOf(doc);

  const addComponent = (c: Component, depth: number, coveredAbove: boolean): void => {
    const id = componentRowId(c.id);
    const isOpen = open(id);
    const isRoot = c.id === ROOT_COMPONENT;
    /** The component is not shown, so neither is anything in it, whatever the eyes of the rows in it say. */
    const covered = coveredAbove || c.hidden === true;
    const eyeOf = (shown: boolean): RowEye => (covered ? { shown: false, covered: true, byComponent: true } : { shown, covered: false });
    const mine = own.get(c.id) ?? [];
    const failed = isOpen ? undefined : mine.find((f) => stateOf.get(f.id) === "error");
    rows.push({
      id,
      kind: "component",
      label: c.name,
      depth,
      hasChildren: true,
      expanded: isOpen,
      componentId: c.id,
      component: c.id,
      ...(isRoot ? {} : { eye: coveredAbove ? { shown: false, covered: true, byComponent: true } : { shown: c.hidden !== true, covered: false } }),
      // A folded component says that a step in it failed; in an open one the row of the thing itself does.
      ...(failed && !single ? { state: "error" as const, failedStepId: failed.id } : {}),
      ...(!isOpen && transparentIn(c) ? { transparentBelow: true } : {}),
    });
    if (!isOpen) return;
    const push = (row: Omit<TreeRow, "component">): void => {
      rows.push({ ...row, component: c.id });
    };

    // There is one origin: it is the same point, planes and axes in every component, so the rows in each of them have the same eye.
    const originId = inComponent(ORIGIN_ROW_ID, c.id);
    const part = (partId: string): { originPart?: string } => (isRoot ? {} : { originPart: partId });
    const originOff = !visibility.origin;
    push({ id: originId, kind: "origin", label: text.origin, depth: depth + 1, hasChildren: true, expanded: open(originId), ...part(ORIGIN_ROW_ID), eye: { shown: visibility.origin, covered: false } });
    if (open(originId)) {
      for (const plane of planeOrder)
        push({ id: inComponent(`plane:${plane}`, c.id), kind: "plane", label: text.planes[plane], depth: depth + 2, hasChildren: false, expanded: false, plane, ...part(`plane:${plane}`), eye: { shown: visibility.planes[plane] && !originOff, covered: originOff } });
      for (const axis of ["x", "y", "z"] as const)
        push({ id: inComponent(`axis:${axis}`, c.id), kind: "axis", label: text.axes[axis], depth: depth + 2, hasChildren: false, expanded: false, axis, ...part(`axis:${axis}`), eye: { shown: visibility.axes[axis] && !originOff, covered: originOff } });
    }

    /** What a step row says about its step. */
    const stepPart = (f: Feature): { featureId: string; state?: StepState; look?: StepLook } => {
      const state = stateOf.get(f.id);
      const look = stepLook(doc, statusOf.get(f.id));
      return { featureId: f.id, ...(state ? { state } : {}), ...(look ? { look } : {}) };
    };

    const sketches = mine.filter((f) => f.type === "sketch");
    if (sketches.length > 0) {
      const folder = inComponent("folder:sketches", c.id);
      push({ id: folder, kind: "folder", label: text.sketches, depth: depth + 1, hasChildren: true, expanded: open(folder) });
      if (open(folder)) for (const f of sketches) push({ id: `sketch:${f.id}`, kind: "sketch", label: f.name, depth: depth + 2, hasChildren: false, expanded: false, ...stepPart(f), eye: eyeOf(f.visible) });
    }

    // The 3D curves have a folder of their own after "Konstruktion" (with the same eye and rows); without its name they stand in none.
    const datums = text.construction === undefined ? [] : mine.filter((f) => isConstructionFeature(f) && f.type !== "curve3d");
    if (text.construction !== undefined && datums.length > 0) {
      const folder = inComponent(CONSTRUCTION_FOLDER_ID, c.id);
      push({ id: folder, kind: "folder", label: text.construction, depth: depth + 1, hasChildren: true, expanded: open(folder), eye: eyeOf(datums.some((f) => f.visible)) });
      if (open(folder)) {
        for (const f of datums) {
          const rowId = `datum:${f.id}`;
          const hasParts = f.type === "coordinateSystem";
          const partsShown = hasParts && open(rowId);
          push({ id: rowId, kind: "datum", label: f.name, depth: depth + 2, hasChildren: hasParts, expanded: partsShown, datum: DATUM_OF_TYPE[f.type], ...stepPart(f), eye: eyeOf(f.visible) });
          if (partsShown) for (const row of partRows(f.id, text.systemParts ?? FALLBACK_PART_WORDS(text.origin), depth + 3)) push(row);
        }
      }
    }

    const curves = text.curves3d === undefined ? [] : mine.filter((f) => f.type === "curve3d");
    if (text.curves3d !== undefined && curves.length > 0) {
      const folder = inComponent(CURVES_FOLDER_ID, c.id);
      push({ id: folder, kind: "folder", label: text.curves3d, depth: depth + 1, hasChildren: true, expanded: open(folder), eye: eyeOf(curves.some((f) => f.visible)) });
      if (open(folder)) for (const f of curves) push({ id: `datum:${f.id}`, kind: "datum", label: f.name, depth: depth + 2, hasChildren: false, expanded: false, datum: CURVE3D_GLYPH, ...stepPart(f), eye: eyeOf(f.visible) });
    }

    const bodies = builtBodies(c);
    const addBody = (b: Body, bodyDepth: number): void => {
      const endedId = endedStep.get(b.id);
      const ender = endedId === undefined ? undefined : stepOf.get(endedId);
      const percent = ender ? 0 : transparencyOf(b);
      const { state, failedStepId } = stateOfBody(b);
      push({
        id: `body:${b.id}`,
        kind: "body",
        label: b.name,
        depth: bodyDepth,
        hasChildren: false,
        expanded: false,
        bodyId: b.id,
        ...(meshBodies.has(b.id) ? { mesh: true as const } : {}),
        featureId: b.createdBy,
        ...(state ? { state } : {}),
        ...(failedStepId ? { failedStepId } : {}),
        ...(ender ? { endedBy: { stepId: ender.id, stepName: ender.name, how: ender.type === "remove" ? ("removed" as const) : ("usedUp" as const) } } : {}),
        ...(percent > 0 ? { transparency: percent } : {}),
        // A body a step used up is not in the model any more: there is nothing to show or hide.
        ...(ender ? {} : { eye: eyeOf(b.visible), ...appearanceOfRow(doc, b) }),
      });
    };
    if (!single && bodies.length === 1) addBody(bodies[0]!, depth + 1);
    else if (bodies.length > 0) {
      const folder = inComponent("folder:bodies", c.id);
      const seeThrough = bodies.some((b) => !endedStep.has(b.id) && transparencyOf(b) > 0);
      push({ id: folder, kind: "folder", label: text.bodies, depth: depth + 1, hasChildren: true, expanded: open(folder), ...(!single && !open(folder) ? { count: bodies.length } : {}), ...(!open(folder) && seeThrough ? { transparentBelow: true } : {}) });
      if (open(folder)) for (const b of bodies) addBody(b, depth + 2);
    }

    for (const child of children.get(c.id) ?? []) addComponent(child, depth + 1, covered);
  };
  const root = doc.components[0];
  if (root) addComponent(root, 0, false);
  return rows;
}
