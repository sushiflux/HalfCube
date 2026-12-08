// The user coordinate system in the 3D view: what each of its seven parts is made of, in which colour and in which state, which planes are shown,
// and which are pickable.
// Pure functions (no three.js, no DOM), tested in Node; three-coordinate-system.ts puts the result on the screen and CoordinateSystemLabels.tsx
// draws the letters and the name over it.
//
//   axes     X red, Y green, Z blue (the theme's axis colours, the source of the origin and of the axis navigator), a round disc with the
//            letter beyond each end, a hovered or selected axis in the hover or selection colour
//   origin   a rhombus
//   planes   quarters between two positive axes with corner brackets, shown only while the system is touched, selected, or a command asks for planes
//   name     a tag at the origin, always shown
// Apart from the model origin (E95: open corner, always visible, the planes' own colour) by the rhombus, the discs with letters, the tag, the planes
// that come and go, and the colour of the planes and the rhombus.
//
// One part of the system is one item (construction-pick.ts: "f3:xy"). A pick, a hover or a selection may also name the whole system by its bare
// step id ("f3"): all seven parts then take that state (the browser tree hovers and selects the row of the system like that).
import { worldToScreen, type CameraBasis, type Ray } from "./camera.ts";
import { datumFills, datumStateLook, datumWidths, planeBuffers, pointGlyph, type DatumCamera, type DatumState, type PlaneBuffers } from "./construction.ts";
import {
  COORDINATE_SYSTEM_PARTS,
  coordinateSystemPartOfRef,
  planeHit,
  type ConstructionAxisItem,
  type ConstructionPickable,
  type ConstructionPlaneItem,
  type CoordinateSystemPart,
} from "./construction-pick.ts";
import { sub, type Vec3 } from "./math.ts";
import type { ViewportStyle } from "./style.ts";
import type { EntityRef, PickKind } from "./types.ts";

export type SystemPlaneKey = "xy" | "xz" | "yz";
export type SystemAxisKey = "x" | "y" | "z";
export const SYSTEM_PLANES: readonly SystemPlaneKey[] = ["xy", "xz", "yz"];
export const SYSTEM_AXES: readonly SystemAxisKey[] = ["x", "y", "z"];

// --- the items of the systems ------------------------------------------------------------------------------------------------

/** The parts of one coordinate system among the construction items. A part the host did not register is missing here and is not drawn. */
export interface CoordinateSystemGroup {
  step: string;
  /** The name of the system (the label of its origin item), null without one. */
  name: string | null;
  origin: Vec3 | null;
  planes: Partial<Record<SystemPlaneKey, ConstructionPlaneItem>>;
  axes: Partial<Record<SystemAxisKey, ConstructionAxisItem>>;
}

/** The construction items without the parts of coordinate systems (the plane, axis and point display of construction.ts draws these), and the systems. */
export interface SplitItems {
  plain: ConstructionPickable[];
  systems: CoordinateSystemGroup[];
}

const splits = new WeakMap<readonly ConstructionPickable[], SplitItems>();

/** Splits the items; the same array gives the same result object (the display compares by identity to see whether anything changed). */
export function splitCoordinateSystems(items: readonly ConstructionPickable[]): SplitItems {
  const known = splits.get(items);
  if (known) return known;
  const plain: ConstructionPickable[] = [];
  const byStep = new Map<string, CoordinateSystemGroup>();
  for (const item of items) {
    const ref = coordinateSystemPartOfRef({ kind: "construction", stepId: item.stepId });
    if (!ref) {
      plain.push(item);
      continue;
    }
    let group = byStep.get(ref.step);
    if (!group) {
      group = { step: ref.step, name: null, origin: null, planes: {}, axes: {} };
      byStep.set(ref.step, group);
    }
    if (item.type === "plane" && (ref.part === "xy" || ref.part === "xz" || ref.part === "yz")) group.planes[ref.part] = item;
    else if (item.type === "axis" && (ref.part === "x" || ref.part === "y" || ref.part === "z")) group.axes[ref.part] = item;
    else if (item.type === "point" && ref.part === "origin") {
      group.origin = item.point;
      group.name = item.label ?? null;
    }
  }
  const result: SplitItems = { plain, systems: [...byStep.values()] };
  splits.set(items, result);
  return result;
}

// --- states ------------------------------------------------------------------------------------------------------------------

export type SystemStates = Readonly<Record<CoordinateSystemPart, DatumState>>;

/** The state of each part of a system: selected wins over hovered; a ref that names the whole system (its bare step id) gives its state to every part. */
export function systemStates(step: string, hover: EntityRef | null, selection: readonly EntityRef[]): SystemStates {
  const state = (part: CoordinateSystemPart): DatumState => {
    const names = (ref: EntityRef | null): boolean => ref?.kind === "construction" && (ref.stepId === step || ref.stepId === `${step}:${part}`);
    if (selection.some(names)) return "selected";
    return names(hover) ? "hover" : "rest";
  };
  return Object.fromEntries(COORDINATE_SYSTEM_PARTS.map((part) => [part, state(part)])) as SystemStates;
}

/** The step of the coordinate system a ref names (a part or the whole), or null. */
export function systemOfRef(ref: EntityRef | null): string | null {
  if (ref?.kind !== "construction") return null;
  const part = coordinateSystemPartOfRef(ref);
  if (part) return part.step;
  // The bare id of a step: no colon in it (the ids of the origin axes "origin:x" have one and name no system).
  return ref.stepId.length > 0 && !ref.stepId.includes(":") ? ref.stepId : null;
}

/**
 * The single part the tag names next to the system's name ("Koordinatensystem 1 · X-Achse"): the one hovered part, else the one selected part,
 * null when none or several are in that state (the whole system hovered or selected is named by its name alone).
 */
export function activePart(states: SystemStates): CoordinateSystemPart | null {
  for (const wanted of ["hover", "selected"] as const) {
    const parts = COORDINATE_SYSTEM_PARTS.filter((p) => states[p] === wanted);
    if (parts.length === 1) return parts[0]!;
  }
  return null;
}

// --- which planes are shown ---------------------------------------------------------------------------------------------------

/**
 * How a plane is drawn: like the three states of every construction item, or "ask" (a command asks for a plane: quiet like at rest, a little
 * stronger so the plane can be found, like the origin planes while a sketch plane is chosen).
 */
export type PlaneLook = DatumState | "ask";
export const planeLooks: readonly PlaneLook[] = ["rest", "ask", "hover", "selected"];

/**
 * The look of a plane of a system, null while it is not shown. A plane is shown when its own state is hovered or selected, while the system is
 * revealed (the pointer is on one of its parts, see nextReveal), and while a command asks for planes (`asking`).
 */
export function planeLookOf(states: SystemStates, plane: SystemPlaneKey, revealed: boolean, asking: boolean): PlaneLook | null {
  const own = states[plane];
  if (own !== "rest") return own;
  if (revealed) return "rest";
  return asking ? "ask" : null;
}

/**
 * The systems whose planes the pointer reveals: the ones with a part under the pointer (hover set by the pointer), plus the ones that were revealed
 * and still have the pointer over one of their planes. The second part is what lets the pointer travel from an axis onto a plane: the plane is
 * not pickable at rest, so without it the planes would vanish the moment the pointer leaves the axis, before it could land on one.
 */
export function nextReveal(previous: ReadonlySet<string>, touched: ReadonlySet<string>, overPlane: ReadonlySet<string>): Set<string> {
  const next = new Set(touched);
  for (const step of previous) if (overPlane.has(step)) next.add(step);
  return next;
}

/** The systems with one of their planes' rectangles under the ray, shown or not. */
export function systemsUnderRay(groups: readonly CoordinateSystemGroup[], ray: Ray, basis: CameraBasis): Set<string> {
  const out = new Set<string>();
  for (const g of groups) {
    for (const key of SYSTEM_PLANES) {
      const plane = g.planes[key];
      if (plane && planeHit(plane, ray, basis)) {
        out.add(g.step);
        break;
      }
    }
  }
  return out;
}

/**
 * Whether the active field can take a plane of a system: nothing restricts the picks (null), a sketch plane is being chosen, or the host's kinds name
 * planes. A field for an axis or a point lists construction geometry and corners or edges but no plane, so no plane is shown or hit for it.
 */
export function fieldTakesPlanes(kinds: ReadonlySet<PickKind> | null, planeChoice: boolean): boolean {
  return kinds === null || planeChoice || kinds.has("plane");
}

/** Whether the planes of the systems show up on their own (not only under the pointer): a sketch plane is being chosen, or a field takes planes and construction geometry. */
export function fieldAsksForPlanes(kinds: ReadonlySet<PickKind> | null, planeChoice: boolean): boolean {
  return planeChoice || (kinds !== null && kinds.has("construction") && kinds.has("plane"));
}

/** What decides which planes are shown (and so pickable): the pointer's hover, the selection, the systems the pointer reveals, and a command that asks for planes. */
export interface RevealInput {
  hover: EntityRef | null;
  selection: readonly EntityRef[];
  revealed: ReadonlySet<string>;
  asking: boolean;
  /** False while the active field cannot take a plane (it asks for an axis or a point): no plane of a system is shown or hit then. Absent: true. */
  takesPlanes?: boolean;
}

/**
 * The items a pick may hit: a plane of a system that is not shown is left out. The same array when nothing is left out. Hidden planes must not be
 * hit at rest, and a plane that is shown stays hit-able while the pointer is on it (see nextReveal).
 */
export function pickableItems(items: readonly ConstructionPickable[], input: RevealInput): readonly ConstructionPickable[] {
  const { systems } = splitCoordinateSystems(items);
  if (systems.length === 0) return items;
  const hidden = new Set<string>();
  for (const g of systems) {
    const states = systemStates(g.step, input.hover, input.selection);
    const revealed = input.revealed.has(g.step);
    for (const key of SYSTEM_PLANES) {
      const plane = g.planes[key];
      if (plane && (input.takesPlanes === false || planeLookOf(states, key, revealed, input.asking) === null)) hidden.add(plane.stepId);
    }
  }
  return hidden.size === 0 ? items : items.filter((i) => !hidden.has(i.stepId));
}

// --- looks -------------------------------------------------------------------------------------------------------------------

/**
 * The colour of the planes and the rhombus at rest. The axes bring the colours (red, green, blue; in the colour-safe theme orange, light blue and pink), so the
 * rest takes the quiet neutral of the theme that no axis colour in any theme can be mistaken for: a magenta rest collided with the pink Z axis there.
 */
export const systemRestColour = (style: ViewportStyle): string => style.sketch.liveQuiet;

/** The colour of an axis at rest: the theme's axis colour, the one of the origin axes and the axis navigator. */
export const systemAxisColour = (style: ViewportStyle, axis: SystemAxisKey): string => style.lines[axis === "x" ? "axisX" : axis === "y" ? "axisY" : "axisZ"].color;

/** The colour of a part in a state: hovered and selected parts take the colours of hover and selection, a part at rest its own. */
export function systemColour(style: ViewportStyle, state: DatumState, rest: string): string {
  return state === "rest" ? rest : datumStateLook(style, state).color;
}

export interface PlaneLookValues {
  color: string;
  frame: number;
  brackets: number;
  fill: number;
}

/** Colour, line widths (CSS px) and fill opacity of a plane look. "ask" is the rest look made a little stronger (half of what hovering adds). */
export function planeLookValues(style: ViewportStyle, look: PlaneLook): PlaneLookValues {
  const v = style.datum;
  if (look === "ask") {
    const widths = datumWidths(style, "rest");
    const grow = 1 + (v.hoverWidthFactor - 1) / 2;
    return { color: systemRestColour(style), frame: widths.frame * grow, brackets: widths.brackets * grow, fill: Math.min(1, v.fillOpacity + v.hoverFillAdd / 2) };
  }
  const widths = datumWidths(style, look);
  return { color: systemColour(style, look, systemRestColour(style)), frame: widths.frame, brackets: widths.brackets, fill: datumFills(style, look).plane };
}

// --- buffers -----------------------------------------------------------------------------------------------------------------

/** The planes of the systems that are shown, in the buffers of their look (world mm). `lookOf` says the look of a plane, null when it is not shown. */
export function buildSystemPlanes(groups: readonly CoordinateSystemGroup[], lookOf: (group: CoordinateSystemGroup, plane: SystemPlaneKey) => PlaneLook | null, bracketShare: number): Record<PlaneLook, PlaneBuffers> {
  const out = Object.fromEntries(planeLooks.map((l) => [l, { fill: [], frame: [], brackets: [] }])) as unknown as Record<PlaneLook, PlaneBuffers>;
  for (const g of groups) {
    for (const key of SYSTEM_PLANES) {
      const item = g.planes[key];
      const look = item ? lookOf(g, key) : null;
      if (!item || look === null) continue;
      const b = planeBuffers(item, bracketShare);
      out[look].fill.push(...b.fill);
      out[look].frame.push(...b.frame);
      out[look].brackets.push(...b.brackets);
    }
  }
  return out;
}

/** Segments (x0 y0 z0 x1 y1 z1) with one CSS colour per segment. */
export interface ColouredSegments {
  positions: number[];
  colors: string[];
}

export interface SystemGlyphs {
  /** The axes and the outline of the rhombus, per state. */
  lines: Record<DatumState, ColouredSegments>;
  /** The triangles of the rhombus fill, per state. */
  rhombusFill: Record<DatumState, number[]>;
}

const perState = <T>(make: () => T): Record<DatumState, T> => ({ rest: make(), hover: make(), selected: make() });

/** The axes (their lines, in the axis colour at rest) and the rhombus at the origin of every system, per state. The rhombus has a size in pixels, so this depends on the camera. */
export function buildSystemGlyphs(groups: readonly CoordinateSystemGroup[], stateOf: (group: CoordinateSystemGroup, part: CoordinateSystemPart) => DatumState, cam: DatumCamera, style: ViewportStyle): SystemGlyphs {
  const out: SystemGlyphs = { lines: perState<ColouredSegments>(() => ({ positions: [], colors: [] })), rhombusFill: perState<number[]>(() => []) };
  for (const g of groups) {
    for (const key of SYSTEM_AXES) {
      const axis = g.axes[key];
      if (!axis) continue;
      const state = stateOf(g, key);
      out.lines[state].positions.push(...axis.from, ...axis.to);
      out.lines[state].colors.push(systemColour(style, state, systemAxisColour(style, key)));
    }
    if (g.origin) {
      const state = stateOf(g, "origin");
      const glyph = { lines: [] as number[], pointFill: [] as number[] };
      pointGlyph({ type: "point", stepId: g.step, point: g.origin }, cam, style.datum.rhombusPx, glyph);
      const colour = systemColour(style, state, systemRestColour(style));
      out.lines[state].positions.push(...glyph.lines);
      for (let i = 0; i < glyph.lines.length / 6; i++) out.lines[state].colors.push(colour);
      out.rhombusFill[state].push(...glyph.pointFill);
    }
  }
  return out;
}

// --- what is drawn over the view (letters, name) -----------------------------------------------------------------------------

/** How far beyond the end of an axis the centre of its disc lies (CSS px), and the shortest axis on the screen that still has a disc: head-on, the three would pile up on the origin. */
export const DISC_OFFSET_PX = 11;
export const DISC_MIN_AXIS_PX = 14;
/** Where the tag of a system stands to the lower right of its origin (CSS px): the left edge and the top edge of the tag. */
export const TAG_OFFSET_PX = { x: 12, y: 20 };

/** What the labels over the view need of one system: where its parts are on the screen (CSS px inside the view) and in which state. */
export interface SystemMark {
  step: string;
  name: string | null;
  origin: { x: number; y: number };
  discs: { axis: SystemAxisKey; x: number; y: number; state: DatumState }[];
  /** The one hovered or selected part the tag names, or null. */
  part: CoordinateSystemPart | null;
}

export function systemMarks(groups: readonly CoordinateSystemGroup[], statesOf: (group: CoordinateSystemGroup) => SystemStates, cam: DatumCamera): SystemMark[] {
  const marks: SystemMark[] = [];
  for (const g of groups) {
    if (!g.origin) continue;
    const o = worldToScreen(cam.view, cam.lens, g.origin, cam.basis);
    if (!o) continue;
    const states = statesOf(g);
    const discs: SystemMark["discs"] = [];
    for (const key of SYSTEM_AXES) {
      const axis = g.axes[key];
      const end = axis ? worldToScreen(cam.view, cam.lens, axis.to, cam.basis) : null;
      if (!axis || !end) continue;
      const dx = end.x - o.x, dy = end.y - o.y;
      const length = Math.hypot(dx, dy);
      if (length < DISC_MIN_AXIS_PX) continue;
      discs.push({ axis: key, x: end.x + (dx / length) * DISC_OFFSET_PX, y: end.y + (dy / length) * DISC_OFFSET_PX, state: states[key] });
    }
    marks.push({ step: g.step, name: g.name, origin: { x: o.x, y: o.y }, discs, part: activePart(states) });
  }
  return marks;
}

/** Two lists of marks that look the same on the screen (rounded to a pixel): the labels are not rendered again for a change nobody can see. */
export function sameMarks(a: readonly SystemMark[], b: readonly SystemMark[]): boolean {
  const r = (n: number) => Math.round(n);
  return (
    a.length === b.length &&
    a.every((m, i) => {
      const n = b[i]!;
      return (
        m.step === n.step &&
        m.name === n.name &&
        m.part === n.part &&
        r(m.origin.x) === r(n.origin.x) &&
        r(m.origin.y) === r(n.origin.y) &&
        m.discs.length === n.discs.length &&
        m.discs.every((d, k) => d.axis === n.discs[k]!.axis && d.state === n.discs[k]!.state && r(d.x) === r(n.discs[k]!.x) && r(d.y) === r(n.discs[k]!.y))
      );
    })
  );
}

// --- the size of a system ----------------------------------------------------------------------------------------------------

/**
 * The side (mm) of the planes of a coordinate system: a fifth of the diagonal of the bodies' box, rounded to a whole millimetre and never below `least`; without bodies `fallback`. Taken from the model, not from the camera.
 */
export function systemSize(boxes: readonly { min: Vec3; max: Vec3 }[], fallback: number, least = 4): number {
  if (boxes.length === 0) return fallback;
  let min: Vec3 = boxes[0]!.min, max: Vec3 = boxes[0]!.max;
  for (const b of boxes) {
    min = [Math.min(min[0], b.min[0]), Math.min(min[1], b.min[1]), Math.min(min[2], b.min[2])];
    max = [Math.max(max[0], b.max[0]), Math.max(max[1], b.max[1]), Math.max(max[2], b.max[2])];
  }
  const diagonal = Math.hypot(...sub(max, min));
  return Number.isFinite(diagonal) && diagonal > 0 ? Math.max(least, Math.round(diagonal / 5)) : fallback;
}
