// The browser tree as a flat list of rows, built from the document and the step states of the last rebuild. Pure and
// testable. The components are nested: each has its own row and, when it is open, what belongs to it and the components in it. Origin planes and axes are fixed (they are always there); only whether they are shown is stored in the document
// (OriginHidden), and a row says so with its eye.
import type { EndedBody, StepStatus } from "../../engine/generated/protocol.ts";
import type { Analysis, Body, Component, Feature, HalfCubeDocument, Joint, NamedView, Animation, Occurrence, OriginPlane, SelectionSet, Drawing, DrawingView } from "../../document/types.ts";
import type { JointState } from "../../assembly/apply-joints.ts";
import { jointsOfComponent } from "../../document/joints.ts";
import type { PartFile } from "../../files/link-watch.ts";
import { linkedPartInfo, type LinkedFileState } from "./linked-part-model.ts";
import { meshBodyIds } from "../../document/analysis-resolve.ts";
import { bodiesInSubtree, containersOf, ROOT_COMPONENT } from "../../document/components.ts";
import { hasOwnSpace, occurrencesOf } from "../../document/occurrences.ts";
import { placeNames, placeNumbers } from "../../model/occurrence-edit.ts";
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

export type TreeRowKind = "component" | "origin" | "plane" | "axis" | "folder" | "datum" | "sketch" | "body" | "joint" | "settings" | "units" | "massUnits" | "projection" | "views" | "view" | "animations" | "animation" | "lamps" | "lamp" | "drawings" | "drawing" | "drawingView" | "analyses" | "analysis" | "selectionSets" | "selectionSet";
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
  /** Why the eye cannot be switched in this workspace; it still shows its state. Set by the tree, not by buildTree. */
  locked?: string;
  /** On the row of several equal parts of which only some are shown: how many of how many. The eye is on and drawn dotted; a click shows all. */
  mixed?: { shown: number; total: number };
}

/** One of the equal parts a row stands for. */
export interface TreePlace {
  occurrence: string;
  /** The ids of the occurrences on the way to it ("i7/i3"). */
  path: string;
  /** Its number among the places of the part ("Nr. 4"). */
  number: number;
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
  /** The saved view behind a "view" row, or the view of the sheet behind a "drawingView" row. */
  viewId?: string;
  /** The animation behind an "animation" row; `lost` when one of its movements has lost what it moves. */
  animationId?: string;
  lost?: true;
  /** The lamp behind a "lamp" row. */
  lampId?: string;
  /** The drawing behind a "drawing" or "drawingView" row, and for the latter the kind of the view. */
  drawingId?: string;
  viewKind?: DrawingView["kind"];
  /** The view is taken off the sheet: its eye is shut. */
  viewOff?: boolean;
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
  /** Where the row stands when its component is placed: the ids of the occurrences on the way ("i7/i3"). Absent in the space of the document. */
  place?: string;
  /** On the row of a part at a place: the occurrence. */
  occurrence?: string;
  /** On such a row: the name in it is that of the place and not of the part (there are several, or it has a name of its own). */
  byPlace?: true;
  /** On such a row: it is held and cannot be moved. */
  held?: true;
  /** On the row of a part that comes from a file: the file, and what is known about it (linked-part-model.ts). */
  linked?: { file: string; state: LinkedFileState; watch: PartFile | null };
  /** On such a row: it stands below the row of the equal parts, which carries their colour line. */
  inGroup?: true;
  /** On the one row of equal parts in a component ("Halter ×4"): the places it stands for. Its children are the rows of the places. */
  places?: readonly TreePlace[];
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
  /** On a body row: the only body of its component, standing beside the folders and not among other bodies, so its name keeps no room for a dot it does not have. */
  alone?: true;
  /** On a connection row: the connection, its kind, and what is wrong with it after the last rebuild (absent: it holds, or that is not known yet). */
  jointId?: string;
  jointKind?: Joint["kind"];
  jointTrouble?: JointTrouble;
  /** On a connection row: it is switched off and holds nothing. */
  jointSuppressed?: true;
  /** On a connection row: it follows another connection. */
  jointLinked?: true;
  /** On a connection row that stands away from its rest position: the rest values as text, for the button that puts it back. */
  jointRest?: string;
}

/** What is wrong with a connection: a point is no longer found ("Bezug fehlt"), it does not fit with the others of its loop, or it cannot be applied. Its parts stay where they are. */
export type JointTrouble = "lost" | "conflicting" | "skipped";

/** The trouble of a connection from its state after the last rebuild. */
export const jointTroubleOf = (state: JointState | undefined): JointTrouble | undefined =>
  state === undefined || state.state === "applied" || state.state === "suppressed" ? undefined : state.state === "lostReference" ? "lost" : state.state;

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
  /** The name of the folder of the connections and the names of their kinds; without them the tree has no such folder. */
  joints?: {
    folder: string;
    kinds: Readonly<Record<Joint["kind"], string>>;
    trouble: Readonly<Record<JointTrouble, string>>;
    /** The small text of a switched off connection. */
    suppressed?: string;
    /** Where a connection stands, as text, when that is away from its rest position (null at rest), and its rest position as text. */
    position?: (joint: Joint) => { now: string; rest: string } | null;
  };
}

export interface TreeInput {
  doc: HalfCubeDocument;
  steps: readonly StepStatus[];
  /** The bodies that a step used up, with that step (the engine's answer of the shown model); absent: none. */
  endedBodies?: readonly EndedBody[];
  /** Ids of folders and rows that are open. Rows that are not listed are closed. */
  expanded: ReadonlySet<string>;
  text: TreeText;
  /** The state of each connection after the last rebuild, by id; absent or without an entry: not known (the row says nothing). */
  jointStates?: ReadonlyMap<string, JointState>;
  /** What is known about the files of the linked parts, by component (files/link-watch.ts); absent: the signs only say that the part comes from a file. */
  linkedFiles?: ReadonlyMap<string, PartFile>;
}

/** The row ids of the origin node and of the plane and axis rows below it, as the command origin.setHidden names them ("origin", "plane:xz", "axis:y"). */
export const ORIGIN_ROW_ID = "origin";

export const planeOrder: readonly OriginPlane[] = ["xy", "xz", "yz"];

/** The folder of the connections of a component, after its parts. */
export const JOINTS_FOLDER_ID = "folder:joints";
/** The row of a connection. */
export const jointRowId = (joint: string): string => `joint:${joint}`;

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
  const id = baseOfRowId(row.id);
  if (id === inComponent(CONSTRUCTION_FOLDER_ID, component)) return mine.filter((f) => isConstructionFeature(f) && f.type !== "curve3d").map((f) => f.id);
  if (id === inComponent(CURVES_FOLDER_ID, component)) return mine.filter((f) => f.type === "curve3d").map((f) => f.id);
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
export const PROJECTION_ROW_ID = "projection";

/**
 * The node "Dokumenteinstellungen" with its rows "Einheiten" and "Masseneinheit": the document units are chosen here, in the tree, and not only in the
 * settings dialog (a deliberate exception). Open or closed, the node is the first row of the tree.
 */
export function settingsRows(expanded: boolean, text: { documentSettings: string; units: string; massUnit: string; projection: string }): TreeRow[] {
  const rows: TreeRow[] = [{ id: SETTINGS_ROW_ID, kind: "settings", label: text.documentSettings, depth: 0, hasChildren: true, expanded }];
  if (expanded) {
    rows.push({ id: UNITS_ROW_ID, kind: "units", label: text.units, depth: 1, hasChildren: false, expanded: false });
    rows.push({ id: MASS_UNITS_ROW_ID, kind: "massUnits", label: text.massUnit, depth: 1, hasChildren: false, expanded: false });
    rows.push({ id: PROJECTION_ROW_ID, kind: "projection", label: text.projection, depth: 1, hasChildren: false, expanded: false });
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

/** The row ids of the node "Leuchten" (the lamps of the document) and of one lamp in it. */
export const LAMPS_ROW_ID = "lamps";
export const lampRowId = (id: string): string => `lamp:${id}`;

/** The node "Leuchten" and, when it is open, one row per lamp in the order they were made. Like the views it belongs to the document. */
export function lampRows(lamps: readonly { readonly id: string; readonly name: string }[], expanded: boolean, text: { lamps: string }): TreeRow[] {
  const node: TreeRow = { id: LAMPS_ROW_ID, kind: "lamps", label: text.lamps, depth: 0, hasChildren: true, expanded, count: lamps.length };
  return [node, ...(expanded ? lamps.map((l): TreeRow => ({ id: lampRowId(l.id), kind: "lamp", label: l.name, depth: 1, hasChildren: false, expanded: false, lampId: l.id })) : [])];
}

/** The row ids of the node "Animationen" (the animations of the document) and of one animation in it. */
export const ANIMATIONS_ROW_ID = "animations";
export const animationRowId = (id: string): string => `animation:${id}`;

/**
 * The node "Animationen" and, when it is open, one row per animation in the order they were made. Like the views it belongs to the document; it stands behind
 * them. `lost`: the animations with a movement whose part, joint or view is gone.
 */
export function animationRows(animations: readonly Animation[], lost: ReadonlySet<string>, expanded: boolean, text: { animations: string }): TreeRow[] {
  const rows: TreeRow[] = [{ id: ANIMATIONS_ROW_ID, kind: "animations", label: text.animations, depth: 0, hasChildren: true, expanded, count: animations.length }];
  if (expanded) {
    for (const a of animations) rows.push({ id: animationRowId(a.id), kind: "animation", label: a.name, depth: 1, hasChildren: false, expanded: false, animationId: a.id, ...(lost.has(a.id) ? { lost: true as const } : {}) });
  }
  return rows;
}

/** The row ids of the node "Zeichnungen" (the drawings of the document), of one drawing in it and of a view of one. */
export const DRAWINGS_ROW_ID = "drawings";
export const drawingRowId = (id: string): string => `drawing:${id}`;

/**
 * The node "Zeichnungen": a top-level node like the animations, only there while the document has drawings. Under each drawing the views of one sheet,
 * unless it is folded: the shown sheet (`sheet`) where the drawing has it, else the first one.
 */
export function drawingRows(drawings: readonly Drawing[], expanded: boolean, folded: ReadonlySet<string>, text: { drawings: string; view: (view: DrawingView) => string }, sheet?: string): TreeRow[] {
  if (drawings.length === 0) return [];
  const rows: TreeRow[] = [{ id: DRAWINGS_ROW_ID, kind: "drawings", label: text.drawings, depth: 0, hasChildren: true, expanded, count: drawings.length }];
  if (!expanded) return rows;
  for (const d of drawings) {
    const views = (d.sheets.find((s) => s.id === sheet) ?? d.sheets[0])?.views ?? [];
    const open = !folded.has(d.id);
    rows.push({ id: drawingRowId(d.id), kind: "drawing", label: d.name, depth: 1, hasChildren: views.length > 0, expanded: open, drawingId: d.id });
    if (!open) continue;
    for (const view of views) rows.push({ id: `${drawingRowId(d.id)}:${view.id}`, kind: "drawingView", label: text.view(view), depth: 2, hasChildren: false, expanded: false, drawingId: d.id, viewKind: view.kind, viewId: view.id, viewOff: view.off === true });
  }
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
export type RowMenu = "transparency" | "sketchPlane" | "step" | "joint";
export function rowMenuOf(row: TreeRow): RowMenu | null {
  if (row.kind === "body" && row.bodyId !== undefined) return row.endedBy ? null : "transparency";
  if (row.kind === "component" && row.componentId !== undefined) return "transparency";
  if (row.kind === "sketch" && row.featureId !== undefined) return "sketchPlane";
  if (row.kind === "joint" && row.jointId !== undefined) return "joint";
  // A construction step or a 3D curve has the menu of its step; a part of a coordinate system is no step.
  if (isStepRow(row)) return "step";
  return null;
}

/**
 * Whether the row a selection id names has gone from the document (its sketch, body or construction step was deleted or undone away). A part of a
 * coordinate system ("datum:f1:xy") is no step of its own: it goes with its system, whose id is the middle part.
 */
export function selectedRowGone(id: string, doc: Pick<HalfCubeDocument, "timeline" | "components" | "occurrences" | "joints">): boolean {
  const rowId = baseOfRowId(id);
  const place = placeOfRowId(id);
  if (place !== null && place.split("/").some((o) => !occurrencesOf(doc).some((x) => x.id === o))) return true;
  if (rowId.startsWith("places:")) return occurrencesOf(doc).filter((o) => o.component === componentOfRowId(id)).length < 2;
  if (rowId.startsWith("sketch:")) return !doc.timeline.some((f) => `sketch:${f.id}` === rowId);
  if (rowId.startsWith("component:")) return !doc.components.some((c) => componentRowId(c.id) === rowId);
  if (rowId.startsWith("body:")) return !doc.components.some((c) => c.bodies.some((b) => `body:${b.id}` === rowId));
  if (rowId.startsWith("joint:")) return !(doc.joints ?? []).some((j) => jointRowId(j.id) === rowId);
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

// A row of something that stands at several places is there once for each: the way to the place is added to its id ("body:b1@i7/i3"). A part that is there once
// keeps the plain ids, so what names a row by a body or a step finds it either way (shownRow).

/** A row id without the place: what the row shows, wherever it stands. */
export const baseOfRowId = (id: string): string => id.split("@", 1)[0]!;
/** The way to the place a row id names, or null for a plain one. */
export const placeOfRowId = (id: string): string | null => (id.includes("@") ? id.slice(id.indexOf("@") + 1) : null);
/** The component whose row or whose row of equal parts this is, or null for any other row. */
export function componentOfRowId(id: string): string | null {
  const base = baseOfRowId(id);
  if (base.startsWith("component:")) return base.slice("component:".length);
  return base.startsWith("places:") ? base.split(":")[1]! : null;
}

const timesOf = (doc: Pick<HalfCubeDocument, "occurrences">): Map<string, number> => {
  const times = new Map<string, number>();
  for (const o of occurrencesOf(doc)) times.set(o.component, (times.get(o.component) ?? 0) + 1);
  return times;
};

/** What is added to the ids of the rows at a place: nothing while every part on the way is there once. */
function placeSuffix(doc: Pick<HalfCubeDocument, "occurrences">, path: string): string {
  if (path === "") return "";
  const times = timesOf(doc);
  const way = new Set(path.split("/"));
  return occurrencesOf(doc).some((o) => way.has(o.id) && times.get(o.component)! > 1) ? `@${path}` : "";
}

/** A plain row id at a place. */
export const atPlace = (doc: Pick<HalfCubeDocument, "occurrences">, id: string, path: string): string => id + placeSuffix(doc, path);
/** The row of a part at a place, or of a component without one. */
export const partRowId = (doc: Pick<HalfCubeDocument, "occurrences">, component: string, path: string): string => componentRowId(component) + placeSuffix(doc, path);
/** The row of the equal parts of a component that lie in another one. */
const groupRowId = (component: string, container: string, suffix: string): string => inComponent(`places:${component}`, container) + suffix;

/** The row that stands for a part at a place while the equal parts are folded: their one row, or its own when it has none beside it. */
export function equalRowId(doc: Pick<HalfCubeDocument, "occurrences">, component: string, path: string): string {
  const here = occurrencesOf(doc).find((o) => o.id === path.split("/").at(-1) && o.component === component);
  const equal = here ? occurrencesOf(doc).filter((o) => o.component === component && o.in === here.in).length : 0;
  return equal > 1 ? groupRowId(component, here!.in, placeSuffix(doc, path.split("/").slice(0, -1).join("/"))) : partRowId(doc, component, path);
}

/** The element of a row on the page: the row itself, or for a plain id the row of the same thing at a place, the chosen one first. */
export function treeRowElement(id: string): HTMLElement | null {
  const plain = document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id)}"]`);
  if (plain || id.includes("@")) return plain;
  const at = [...document.querySelectorAll<HTMLElement>(`[data-row-id^="${CSS.escape(`${id}@`)}"]`)];
  return at.find((el) => el.getAttribute("aria-selected") === "true") ?? at[0] ?? null;
}
/** Gives a row the focus once the tree is drawn anew; the first of the ids that is there. */
export function focusTreeRow(...ids: string[]): void {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      for (const id of ids) {
        const el = treeRowElement(id);
        if (el) return el.focus();
      }
    }),
  );
}

/** The way from a component at a place up to the top one: each component with the place it is at, itself first. */
export function wayUp(doc: Pick<HalfCubeDocument, "components" | "occurrences">, component: string, place: string): { component: string; place: string }[] {
  const out: { component: string; place: string }[] = [];
  let at: string | undefined = component;
  let path = place;
  while (at !== undefined && out.length <= doc.components.length) {
    out.push({ component: at, place: path });
    if (at === ROOT_COMPONENT) break;
    const id = path.split("/").at(-1);
    const here = occurrencesOf(doc).find((o) => o.id === id && o.component === at);
    if (here) path = path.split("/").slice(0, -1).join("/");
    const c = doc.components.find((x) => x.id === at);
    at = here ? here.in : c && containersOf(doc, c)[0];
  }
  return out;
}

/** The row that stands for an id now: the row itself; for a plain id the row of the thing at the place nearest to `near`; null when none is shown. */
export function shownRow(rows: readonly TreeRow[], id: string | null, near = ""): TreeRow | null {
  if (id === null) return null;
  const base = baseOfRowId(id);
  const place = placeOfRowId(id);
  let found: TreeRow | null = null;
  for (const row of rows) {
    if (row.id === id) return row;
    if (baseOfRowId(row.id) !== base || (place !== null && row.place !== place)) continue;
    if (found === null || (isAtOrAround(near, row.place ?? "") && !isAtOrAround(near, found.place ?? ""))) found = row;
  }
  return found;
}

/** Whether the place `at` is `outer` itself or lies in it. */
export const isAtOrAround = (at: string, outer: string): boolean => outer === "" || at === outer || at.startsWith(`${outer}/`);

/** Which of the equal parts of a folded row the chosen one is, or lies in; null: none. */
export function chosenIn(row: TreeRow, selectedId: string | null): TreePlace | null {
  const place = selectedId === null ? null : placeOfRowId(selectedId);
  return place === null || !row.places || row.expanded ? null : (row.places.find((p) => isAtOrAround(place, p.path)) ?? null);
}

/** Rows that are open when the window starts. */
export const initiallyExpanded: readonly string[] = ["component:root", "folder:sketches", CONSTRUCTION_FOLDER_ID, CURVES_FOLDER_ID, "folder:bodies"];

/** The rows that open when a component becomes the active one at a place: the way down to it, and the folders in it. */
export function expandedFor(doc: Pick<HalfCubeDocument, "components" | "occurrences">, id: string, place = ""): string[] {
  const way = wayUp(doc, id, place);
  const rows = way.flatMap(({ component, place: path }, i) => {
    const around = way[i + 1];
    const equal = around && path !== around.place ? occurrencesOf(doc).filter((o) => o.component === component && o.in === around.component).length : 0;
    return [...(equal > 1 ? [groupRowId(component, around!.component, placeSuffix(doc, around!.place))] : []), partRowId(doc, component, path)];
  });
  const suffix = placeSuffix(doc, place);
  return [...rows.reverse(), ...["folder:sketches", CONSTRUCTION_FOLDER_ID, CURVES_FOLDER_ID, "folder:bodies"].map((folder) => inComponent(folder, id) + suffix)];
}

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
 *
 * Equal parts (a component that is put into the same one several times) are one row with their number, which opens to a row for each of them; each opens to the
 * content of the part. Only what is open costs anything, so a part that is there a hundred times is one row until it is opened.
 */
export function buildTree({ doc, steps, endedBodies, expanded, text, jointStates, linkedFiles }: TreeInput): TreeRow[] {
  const statusOf = new Map(steps.map((s) => [s.featureId, s]));
  const stateOf = new Map(steps.map((s) => [s.featureId, s.state]));
  const rows: TreeRow[] = [];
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
  for (const c of doc.components) for (const parent of containersOf(doc, c)) (children.get(parent) ?? children.set(parent, []).get(parent)!).push(c);
  const placedIn = new Map<string, Occurrence[]>();
  for (const o of occurrencesOf(doc)) {
    const key = `${o.component} ${o.in}`;
    (placedIn.get(key) ?? placedIn.set(key, []).get(key)!).push(o);
  }
  const times = timesOf(doc);
  const names = placeNames(doc);
  const numbers = placeNumbers(doc);
  /** Some body of the component or below it is see-through. Worked out once for each, however often it is there. */
  const seeThroughIn = new Map<string, boolean>();
  const transparentIn = (c: Component): boolean => {
    const known = seeThroughIn.get(c.id);
    if (known !== undefined) return known;
    seeThroughIn.set(c.id, false);
    const any = builtBodies(c).some((b) => !endedStep.has(b.id) && transparencyOf(b) > 0) || (children.get(c.id) ?? []).some(transparentIn);
    seeThroughIn.set(c.id, any);
    return any;
  };
  /** The sign of a part from a file at the row of its component. */
  const linkedOf = (c: Component): Pick<TreeRow, "linked"> => {
    const info = linkedPartInfo(doc, c.id, linkedFiles);
    return info === null ? {} : { linked: { file: info.file, state: info.state, watch: info.watch } };
  };
  // A body whose step is switched off or lies behind the rollback marker is not built: the engine has no such body, so it is not listed.
  const builtBodies = (c: Component): Body[] => c.bodies.filter((b) => bodyIsBuilt(stateOf.get(b.createdBy)));

  const visibility = originVisibilityOf(doc);

  const addComponent = (c: Component, depth: number, coveredAbove: boolean, path: string, suffix: string, at?: Occurrence, inGroup = false): void => {
    const id = componentRowId(c.id) + suffix;
    const placed = path === "" ? {} : { place: path };
    const isOpen = expanded.has(id);
    const isRoot = c.id === ROOT_COMPONENT;
    /** The component is not shown, so neither is anything in it, whatever the eyes of the rows in it say. */
    const ownShown = c.hidden !== true && at?.hidden !== true;
    const covered = coveredAbove || !ownShown;
    const eyeOf = (shown: boolean): RowEye => (covered ? { shown: false, covered: true, byComponent: true } : { shown, covered: false });
    const mine = own.get(c.id) ?? [];
    const failed = isOpen ? undefined : mine.find((f) => stateOf.get(f.id) === "error");
    rows.push({
      id,
      kind: "component",
      label: at ? names.get(at.id)! : c.name,
      depth,
      hasChildren: true,
      expanded: isOpen,
      componentId: c.id,
      component: c.id,
      ...placed,
      ...(at ? { occurrence: at.id } : {}),
      ...(at && (times.get(c.id)! > 1 || at.name !== undefined) ? { byPlace: true as const } : {}),
      ...(at?.fixed ? { held: true as const } : {}),
      // Below the row of equal parts the sign stands on that row alone.
      ...(inGroup ? { inGroup: true as const } : linkedOf(c)),
      ...(isRoot ? {} : { eye: coveredAbove ? { shown: false, covered: true, byComponent: true } : { shown: ownShown, covered: false } }),
      // A folded component says that a step in it failed; in an open one the row of the thing itself does.
      ...(failed && !single ? { state: "error" as const, failedStepId: failed.id } : {}),
      ...(!isOpen && transparentIn(c) ? { transparentBelow: true } : {}),
    });
    if (!isOpen) return;
    const push = (row: Omit<TreeRow, "component">): void => {
      rows.push({ ...row, id: row.id + suffix, component: c.id, ...placed });
    };
    const open = (rowId: string): boolean => expanded.has(rowId + suffix);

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
    const addBody = (b: Body, bodyDepth: number, alone = false): void => {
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
        ...(alone ? { alone: true as const } : {}),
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
    if (!single && bodies.length === 1) addBody(bodies[0]!, depth + 1, true);
    else if (bodies.length > 0) {
      const folder = inComponent("folder:bodies", c.id);
      const seeThrough = bodies.some((b) => !endedStep.has(b.id) && transparencyOf(b) > 0);
      push({ id: folder, kind: "folder", label: text.bodies, depth: depth + 1, hasChildren: true, expanded: open(folder), ...(!single && !open(folder) ? { count: bodies.length } : {}), ...(!open(folder) && seeThrough ? { transparentBelow: true } : {}) });
      if (open(folder)) for (const b of bodies) addBody(b, depth + 2);
    }

    for (const child of children.get(c.id) ?? []) {
      const equal = hasOwnSpace(doc, child.id) ? (placedIn.get(`${child.id} ${c.id}`) ?? []) : [];
      if (equal.length === 0) addComponent(child, depth + 1, covered, path, suffix);
      else if (equal.length === 1) addComponent(child, depth + 1, covered, pathTo(path, equal[0]!), suffixAt(path, suffix, equal[0]!), equal[0]);
      else addEqual(child, equal, depth + 1, covered, path, suffix, groupRowId(child.id, c.id, suffix));
    }

    // The connections of the component, after its parts: one row each, its kind as the symbol; the small text after the name says what is wrong with it, that
    // it is switched off, or where it stands when that is away from its rest position. Each has its own eye, which hides only its sign in the view.
    const joints = text.joints === undefined ? [] : jointsOfComponent(doc, c.id);
    if (text.joints !== undefined && joints.length > 0) {
      const words = text.joints;
      const folder = inComponent(JOINTS_FOLDER_ID, c.id);
      push({ id: folder, kind: "folder", label: words.folder, depth: depth + 1, hasChildren: true, expanded: open(folder), ...(open(folder) ? {} : { count: joints.length }) });
      if (open(folder))
        for (const j of joints) {
          const trouble = jointTroubleOf(jointStates?.get(j.id));
          const position = j.suppressed ? null : (words.position?.(j) ?? null);
          const detail = trouble ? words.trouble[trouble] : j.suppressed ? words.suppressed : position?.now;
          push({
            id: jointRowId(j.id),
            kind: "joint",
            label: j.name,
            depth: depth + 2,
            hasChildren: false,
            expanded: false,
            jointId: j.id,
            jointKind: j.kind,
            ...(detail ? { detail } : {}),
            ...(trouble ? { jointTrouble: trouble } : {}),
            ...(j.suppressed ? { jointSuppressed: true as const } : {}),
            ...(j.link ? { jointLinked: true as const } : {}),
            ...(position ? { jointRest: position.rest } : {}),
            eye: { shown: j.hidden !== true, covered: false },
          });
        }
    }
  };
  const pathTo = (path: string, o: Occurrence): string => (path === "" ? o.id : `${path}/${o.id}`);
  const suffixAt = (path: string, suffix: string, o: Occurrence): string => (suffix !== "" || times.get(o.component)! > 1 ? `@${pathTo(path, o)}` : "");
  /** The one row of the equal parts of a component in another one, and below it, when it is open, a row for each. */
  const addEqual = (c: Component, equal: readonly Occurrence[], depth: number, covered: boolean, path: string, suffix: string, id: string): void => {
    const isOpen = expanded.has(id);
    const shown = c.hidden === true ? 0 : equal.filter((o) => o.hidden !== true).length;
    const failed = isOpen ? undefined : (own.get(c.id) ?? []).find((f) => stateOf.get(f.id) === "error");
    rows.push({
      id,
      kind: "component",
      label: c.name,
      depth,
      hasChildren: true,
      expanded: isOpen,
      componentId: c.id,
      component: c.id,
      ...(path === "" ? {} : { place: path }),
      places: equal.map((o) => ({ occurrence: o.id, path: pathTo(path, o), number: numbers.get(o.id)! })),
      count: equal.length,
      ...linkedOf(c),
      eye: covered ? { shown: false, covered: true, byComponent: true } : { shown: shown > 0, covered: false, ...(shown > 0 && shown < equal.length ? { mixed: { shown, total: equal.length } } : {}) },
      ...(failed ? { state: "error" as const, failedStepId: failed.id } : {}),
      ...(!isOpen && transparentIn(c) ? { transparentBelow: true } : {}),
    });
    if (isOpen) for (const o of equal) addComponent(c, depth + 1, covered, pathTo(path, o), suffixAt(path, suffix, o), o, true);
  };
  const root = doc.components[0];
  if (root) addComponent(root, 0, false, "", "");
  return rows;
}
