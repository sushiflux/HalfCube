// The multi-view of the 3D view, as plain data and pure functions (tested in Node): up to four views side by side, each with a
// camera of its own. A layout names how the area is split and what each view shows (its content: the perspective view or one of
// the six standard views). Optionally the standard views top, front and right are coupled: their viewing direction is held and
// they share pan and zoom (the same target and the same millimetres per pixel), so a point stays on one line in all three
// (third-angle arrangement in the layout of four: top above front, right beside front). Orbiting is never coupled.
// Nothing here knows three.js or the DOM; view-group.ts applies it to the running views.
import { DEFAULT_FOV_Y, HOME_AZIMUTH, HOME_ELEVATION, HALF_PI, cameraBasis, isOrthographic, standardViewOf, tanHalfFov, viewNameOfAxis, withProjection, withRoll, type AxisKey, type StandardViewName, type ViewState } from "./camera.ts";
import { boundsCenter, boundsCorners, dot, isEmptyBounds, sub, type Bounds, type Vec3 } from "./math.ts";
import type { Region } from "./region-select.ts";

/** How the view area is split: one view, two side by side, two stacked, three with one large, four in a 2 x 2 grid. */
export type LayoutKind = "one" | "twoH" | "twoV" | "three" | "four";
/** In the order the list "Aufteilung" lists them. */
export const layoutKinds: readonly LayoutKind[] = ["one", "twoH", "twoV", "three", "four"];

/** What a view shows: the free perspective view or one of the six standard views (orthographic). */
export type ViewContent = "perspective" | StandardViewName;
/** In the order the content menu lists them. */
export const viewContents: readonly ViewContent[] = ["perspective", "top", "front", "right", "left", "back", "bottom"];
/** The standard views that the coupling holds and links. */
export const couplableContents: readonly ViewContent[] = ["top", "front", "right"];

export interface ViewLayout {
  kind: LayoutKind;
  /** One entry per view, in the order of the cells (left to right, top to bottom; the large view of "three" first). */
  contents: readonly ViewContent[];
  /** Top, front and right keep their direction and share pan and zoom (a work switch of the list "Aufteilung", default on). */
  coupled: boolean;
}

/** What each view shows when a layout is chosen (the 2 x 2 grid in the usual technical arrangement: top above front, right beside it). */
export const defaultContents: Record<LayoutKind, readonly ViewContent[]> = {
  one: ["perspective"],
  twoH: ["perspective", "front"],
  twoV: ["perspective", "top"],
  three: ["perspective", "top", "front"],
  four: ["top", "perspective", "front", "right"],
};

export const SINGLE_LAYOUT: ViewLayout = { kind: "one", contents: defaultContents.one, coupled: true };

export const paneCount = (kind: LayoutKind): number => defaultContents[kind].length;

/** The CSS grid of a layout: column and row templates and the area of each view ("row-start / col-start / row-end / col-end"). */
export interface LayoutGrid {
  columns: string;
  rows: string;
  areas: readonly string[];
}

export function layoutGrid(kind: LayoutKind): LayoutGrid {
  switch (kind) {
    case "one": return { columns: "1fr", rows: "1fr", areas: ["1 / 1 / 2 / 2"] };
    case "twoH": return { columns: "1fr 1fr", rows: "1fr", areas: ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3"] };
    case "twoV": return { columns: "1fr", rows: "1fr 1fr", areas: ["1 / 1 / 2 / 2", "2 / 1 / 3 / 2"] };
    case "three": return { columns: "3fr 2fr", rows: "1fr 1fr", areas: ["1 / 1 / 3 / 2", "1 / 2 / 2 / 3", "2 / 2 / 3 / 3"] };
    case "four": return { columns: "1fr 1fr", rows: "1fr 1fr", areas: ["1 / 1 / 2 / 2", "1 / 2 / 2 / 3", "2 / 1 / 3 / 2", "2 / 2 / 3 / 3"] };
  }
}

/**
 * One view of a layout shown alone (a layout of one view with the content of that cell). The full layout stays remembered by whoever
 * shows the view alone (view-group.ts) and comes back with "Alle Ansichten zeigen"; the coupling is carried over unchanged.
 */
export function soloLayout(layout: ViewLayout, slot: number): ViewLayout {
  const content = layout.contents[slot] ?? "perspective";
  return { kind: "one", contents: [content], coupled: layout.coupled };
}

/**
 * The cells of a layout in a 24 x 24 box (x, y, width, height), for the layout icons of the layout button and its list. Same order as
 * the views.
 */
export function layoutCells(kind: LayoutKind): readonly (readonly [number, number, number, number])[] {
  switch (kind) {
    case "one": return [[3, 4.5, 18, 15]];
    case "twoH": return [[3, 4.5, 8.4, 15], [12.6, 4.5, 8.4, 15]];
    case "twoV": return [[3, 4.5, 18, 6.9], [3, 12.6, 18, 6.9]];
    case "three": return [[3, 4.5, 10.8, 15], [15, 4.5, 6, 6.9], [15, 12.6, 6, 6.9]];
    case "four": return [[3, 4.5, 8.4, 6.9], [12.6, 4.5, 8.4, 6.9], [3, 12.6, 8.4, 6.9], [12.6, 12.6, 8.4, 6.9]];
  }
}

const isKind = (value: unknown): value is LayoutKind => typeof value === "string" && (layoutKinds as readonly string[]).includes(value);
const isContent = (value: unknown): value is ViewContent => typeof value === "string" && (viewContents as readonly string[]).includes(value);

/** Another split: every view gets the default content of the new layout; the coupling stays as it was. */
export function withKind(layout: ViewLayout, kind: LayoutKind): ViewLayout {
  return { kind, contents: defaultContents[kind], coupled: layout.coupled };
}

/** One view shows something else (an index outside the layout changes nothing). */
export function withContent(layout: ViewLayout, slot: number, content: ViewContent): ViewLayout {
  if (slot < 0 || slot >= layout.contents.length || layout.contents[slot] === content) return layout;
  return { ...layout, contents: layout.contents.map((c, i) => (i === slot ? content : c)) };
}

export const withCoupling = (layout: ViewLayout, coupled: boolean): ViewLayout => (layout.coupled === coupled ? layout : { ...layout, coupled });

/** True when this view keeps its direction (coupled top, front or right while more than one view is shown). */
export function isLocked(layout: ViewLayout, slot: number): boolean {
  const content = layout.contents[slot];
  return layout.coupled && layout.contents.length > 1 && content !== undefined && couplableContents.includes(content);
}

/** The views that are coupled with each other, in slot order. */
export function lockedSlots(layout: ViewLayout): number[] {
  return layout.contents.flatMap((_, i) => (isLocked(layout, i) ? [i] : []));
}

// --- directions ---------------------------------------------------------------------------------------------------

/** The axis end the eye of a standard view looks from (+Z for top, -Y for front, +X for right ...). */
export const contentAxis: Record<StandardViewName, AxisKey> = { top: "+z", bottom: "-z", front: "-y", back: "+y", right: "+x", left: "-x" };

/**
 * The direction of a content: fixed angles, so the screen axes of a standard view are always the same (top: X to the right, Y up;
 * front: X right, Z up; right: Y right, Z up). The perspective content looks from the start direction (front, right, above).
 */
export function contentDirection(content: ViewContent): { azimuth: number; elevation: number } {
  switch (content) {
    case "perspective": return { azimuth: HOME_AZIMUTH, elevation: HOME_ELEVATION };
    case "top": return { azimuth: 0, elevation: HALF_PI };
    case "bottom": return { azimuth: 0, elevation: -HALF_PI };
    case "front": return { azimuth: 0, elevation: 0 };
    case "back": return { azimuth: Math.PI, elevation: 0 };
    case "right": return { azimuth: HALF_PI, elevation: 0 };
    case "left": return { azimuth: -HALF_PI, elevation: 0 };
  }
}

/** The projection a content starts with: perspective for the perspective view, orthographic for the standard views. */
export const contentProjection = (content: ViewContent): "perspective" | "orthographic" => (content === "perspective" ? "perspective" : "orthographic");

/** The view turned to a content: its direction and projection, upright; target and zoom value stay. */
export function viewForContent(view: ViewState, content: ViewContent): ViewState {
  const d = contentDirection(content);
  return withProjection(withRoll({ ...view, azimuth: d.azimuth, elevation: d.elevation }, 0), contentProjection(content));
}

/** What the name in the header of a view says: the standard view it looks along, otherwise "perspective" or (a turned orthographic view) "orthographic". */
export type PaneTitle = ViewContent | "orthographic";

export function paneTitle(view: ViewState): PaneTitle {
  const axis = standardViewOf(view);
  if (axis !== null) return viewNameOfAxis[axis];
  return isOrthographic(view) ? "orthographic" : "perspective";
}

// --- coupling ---------------------------------------------------------------------------------------------------------

const TAN_HALF_FOV = tanHalfFov({ fovY: DEFAULT_FOV_Y, width: 1, height: 1 });

/** Millimetres per CSS pixel of an orthographic view of this height (the zoom value is half the visible height over tan(fov / 2)). */
export function mmPerPixel(view: ViewState, heightPx: number): number {
  return (2 * view.distance * TAN_HALF_FOV) / Math.max(1, heightPx);
}

/** The zoom value that shows `mmPerPx` millimetres per pixel in a view of this height. */
export function distanceForScale(mmPerPx: number, heightPx: number): number {
  return (mmPerPx * Math.max(1, heightPx)) / (2 * TAN_HALF_FOV);
}

/**
 * The camera of a coupled view after another coupled view moved: the same target and the same millimetres per pixel as `source`
 * (pan and zoom are shared), its own direction (held) and the orthographic projection. A point then lies at the same horizontal
 * position in top and front and at the same height in front and right.
 */
export function coupledView(source: ViewState, sourceHeightPx: number, content: ViewContent, heightPx: number): ViewState {
  const distance = distanceForScale(mmPerPixel(source, sourceHeightPx), heightPx);
  return viewForContent({ ...source, target: [...source.target], distance }, content);
}

/** A view of the coupling for a joint fit: its content and its size in CSS pixels. */
export interface CoupledPane {
  content: ViewContent;
  widthPx: number;
  heightPx: number;
}

/**
 * The common target and scale that show the whole box in every coupled view (with a relative margin): the box centre, and the
 * largest millimetres per pixel any of the views needs across its own screen axes. An empty box stands for 200 mm round the origin.
 */
export function fitCoupled(bounds: Bounds, panes: readonly CoupledPane[], margin = 1.12): { target: Vec3; mmPerPx: number } {
  const box: Bounds = isEmptyBounds(bounds) ? { min: [-100, -100, -100], max: [100, 100, 100] } : bounds;
  const center = boundsCenter(box);
  let mmPerPx = 0;
  for (const pane of panes) {
    const basis = cameraBasis({ ...viewForContent({ target: center, azimuth: 0, elevation: 0, distance: 1 }, pane.content) });
    let halfX = 0, halfY = 0;
    for (const corner of boundsCorners(box)) {
      const rel = sub(corner, center);
      halfX = Math.max(halfX, Math.abs(dot(rel, basis.right)));
      halfY = Math.max(halfY, Math.abs(dot(rel, basis.up)));
    }
    mmPerPx = Math.max(mmPerPx, (2 * halfX * margin) / Math.max(1, pane.widthPx), (2 * halfY * margin) / Math.max(1, pane.heightPx));
  }
  // A point-like box still gets a usable zoom.
  return { target: center, mmPerPx: mmPerPx > 1e-9 ? mmPerPx : 0.1 };
}

// --- which view is which ------------------------------------------------------------------------------------------------

/**
 * Which running view (instance id) sits in which cell after a layout change. Instance 0 is the view the window started with; it
 * never goes away and moves to the cell that shows what it showed before (else the perspective view, else the first cell), so
 * the camera the user set up stays. The other cells reuse the remaining instances in their order and get new ids where more are
 * needed (ids are never reused: an id that went away may still be finishing its start). `preferredMainSlot` names the cell of the first
 * view instead.
 */
export function assignInstances(previous: readonly number[], previousLayout: ViewLayout | null, next: ViewLayout, nextId: number, preferredMainSlot?: number): { ids: number[]; nextId: number } {
  const count = next.contents.length;
  const wanted = previousLayout ? previousLayout.contents[Math.max(0, previous.indexOf(0))] ?? "perspective" : "perspective";
  let mainSlot = next.contents.indexOf(wanted);
  if (mainSlot < 0) mainSlot = next.contents.indexOf("perspective");
  if (mainSlot < 0) mainSlot = 0;
  // The caller may name the cell of the first view (a view shown alone goes back to the cell it came from).
  if (preferredMainSlot !== undefined && preferredMainSlot >= 0 && preferredMainSlot < count) mainSlot = preferredMainSlot;
  const pool = previous.filter((id) => id !== 0);
  const ids: number[] = [];
  let id = nextId;
  for (let slot = 0; slot < count; slot++) {
    if (slot === mainSlot) ids.push(0);
    else ids.push(pool.shift() ?? id++);
  }
  return { ids, nextId: id };
}

/** The view a click or a navigation in `slot` makes active: that one, unless a sketch holds the active view where it was opened. */
export function activeAfterInput(slot: number, sketchSlot: number | null): number {
  return sketchSlot ?? slot;
}

/** The axis (x, y or z) a sketch plane is normal to. */
const planeNormalAxis: Record<"xy" | "xz" | "yz", "x" | "y" | "z"> = { xy: "z", xz: "y", yz: "x" };

/**
 * The world axis a plane normal runs along (either way), or null for a normal that is not parallel to an axis (a sloped face, or a
 * side face turned about Z): no standard view looks along it, so a sketch there needs a view that is free to turn.
 */
export function normalAxisOf(normal: Vec3): "x" | "y" | "z" | null {
  const l = Math.hypot(normal[0], normal[1], normal[2]);
  if (!(l > 0)) return null;
  const tolerance = 1e-9;
  if (Math.abs(normal[0]) / l > 1 - tolerance) return "x";
  if (Math.abs(normal[1]) / l > 1 - tolerance) return "y";
  if (Math.abs(normal[2]) / l > 1 - tolerance) return "z";
  return null;
}

/**
 * Where a sketch opens: in the active view; only when that view is coupled (direction held) and does not look along the sketch
 * plane's normal, in the first view that is free to turn ("freie Ansicht"). `unlock` is true when the chosen view still is a coupled
 * one that would have to turn (every view is coupled): its direction is released while the sketch is open. plane: an origin plane,
 * or the normal of the sketch frame (a sketch on a body face); a normal that is not parallel to an axis is faced by no coupled view.
 */
export function sketchSlotFor(layout: ViewLayout, active: number, plane: "xy" | "xz" | "yz" | Vec3): { slot: number; unlock: boolean } {
  const axis = typeof plane === "string" ? planeNormalAxis[plane] : normalAxisOf(plane);
  const facing = (slot: number): boolean => {
    const content = layout.contents[slot];
    return axis !== null && content !== undefined && content !== "perspective" && contentAxis[content][1] === axis;
  };
  if (!isLocked(layout, active) || facing(active)) return { slot: active, unlock: false };
  const free = layout.contents.findIndex((_, i) => !isLocked(layout, i));
  if (free >= 0) return { slot: free, unlock: false };
  return { slot: active, unlock: true };
}

// --- the address bar ------------------------------------------------------------------------------------------------------

/** The layout as one value of the address bar: `four.top-perspective-front-right.k1`. */
export function formatLayout(layout: ViewLayout): string {
  return `${layout.kind}.${layout.contents.join("-")}.k${layout.coupled ? 1 : 0}`;
}

/** The layout of an address-bar value, or null when it is not a valid one (wrong count, unknown names). */
export function parseLayout(text: string | null | undefined): ViewLayout | null {
  if (!text) return null;
  const m = /^([a-zA-Z]+)\.([a-z]+(?:-[a-z]+){0,3})\.k([01])$/.exec(text);
  if (!m) return null;
  const kind = m[1];
  const contents = (m[2] ?? "").split("-");
  if (!isKind(kind) || contents.length !== paneCount(kind) || !contents.every(isContent)) return null;
  return { kind, contents, coupled: m[3] === "1" };
}

export const layoutsEqual = (a: ViewLayout, b: ViewLayout): boolean => formatLayout(a) === formatLayout(b);

// --- regions between the whole area and one view --------------------------------------------------------------------------

/** A selection region moved by (dx, dy) CSS pixels: from the coordinates of one view to those of the whole area and back. */
export function shiftRegion(region: Region, dx: number, dy: number): Region {
  if (dx === 0 && dy === 0) return region;
  const shiftBounds = (b: { minX: number; minY: number; maxX: number; maxY: number }) => ({ minX: b.minX + dx, minY: b.minY + dy, maxX: b.maxX + dx, maxY: b.maxY + dy });
  switch (region.kind) {
    case "rect": return { ...region, ...shiftBounds(region) };
    case "polygon": return {
      ...region,
      points: region.points.map(([x, y]) => [x + dx, y + dy] as const),
      bounds: shiftBounds(region.bounds),
      xs: region.xs.map((x) => x + dx),
      ys: region.ys.map((y) => y + dy),
    };
    case "paint": return { ...region, points: region.points.map(([x, y]) => [x + dx, y + dy] as const), bounds: shiftBounds(region.bounds) };
  }
}
