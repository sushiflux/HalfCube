// What the menu entry "Durchsichtigkeit" works on and says: which bodies a right-click stands for, the one value (or "gemischt") they show,
// the note under the slider, and the slider's own arithmetic. Pure and testable; the menu itself is TransparencyMenu.tsx.
import {
  TRANSPARENCY_MAX,
  TRANSPARENCY_MIN,
  TRANSPARENCY_STEP,
  allBodies,
  bodyIdsOfComponent,
  snapTransparency,
  summarizeTransparency,
  transparencyOf,
  type TransparencySummary,
} from "../../document/body-transparency.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { EntityRef } from "../../viewport/types.ts";

/** Where the menu was asked for: a row of the browser tree or the 3D view (the menu returns the focus to a row). */
export type TransparencySource = { kind: "tree"; rowId: string } | { kind: "view"; rowId?: string | undefined };

/** One request to open the menu. */
export interface TransparencyRequest {
  /** Window coordinates of the pointer (or of the row for the menu key). */
  x: number;
  y: number;
  /** The window those coordinates belong to when it is not the main window (the browser in its own window). */
  host?: Window | undefined;
  /** The bodies the value goes to, in document order (a component's bodies are already in here). */
  bodies: string[];
  /** Set when the request is for one component: the value goes to all its bodies, in every occurrence. */
  component: { id: string; name: string } | null;
  source: TransparencySource;
}

/** The bodies a thing in the view stands for: a body, a face, an edge or a corner of it, or every body of a component. Nothing else has any. */
export function bodiesOfRef(doc: Pick<HalfCubeDocument, "components">, ref: EntityRef): string[] {
  switch (ref.kind) {
    case "body":
    case "face":
    case "edge":
    case "vertex":
      return allBodies(doc).some((b) => b.id === ref.bodyId) ? [ref.bodyId] : [];
    case "component":
      return bodyIdsOfComponent(doc, ref.componentId);
    case "plane":
    case "construction":
    case "profile":
    case "sketch":
    case "sketchPoint":
      return [];
  }
}

/** The bodies of everything selected in the view, each once, in document order. */
export function bodiesOfSelection(doc: Pick<HalfCubeDocument, "components">, selection: readonly EntityRef[]): string[] {
  const wanted = new Set(selection.flatMap((ref) => bodiesOfRef(doc, ref)));
  return allBodies(doc)
    .map((b) => b.id)
    .filter((id) => wanted.has(id));
}

/**
 * The bodies the menu works on: a right-click on something that is part of a selection of several bodies is for the whole selection,
 * a right-click anywhere else is for what was clicked alone.
 */
export function chooseTargets(clicked: readonly string[], selected: readonly string[]): string[] {
  if (selected.length > 1 && clicked.some((id) => selected.includes(id))) return [...selected];
  return [...clicked];
}

/** What the bodies show now: one value, several (mixed) or nothing (no body). */
export function summaryOfBodies(doc: Pick<HalfCubeDocument, "components">, ids: readonly string[]): TransparencySummary {
  const wanted = new Set(ids);
  return summarizeTransparency(allBodies(doc).filter((b) => wanted.has(b.id)).map(transparencyOf));
}

/** One body with its stored value, for the note of a mixed selection. */
export interface NamedValue {
  name: string;
  value: number;
}

export function namedValues(doc: Pick<HalfCubeDocument, "components">, ids: readonly string[]): NamedValue[] {
  const wanted = new Set(ids);
  return allBodies(doc)
    .filter((b) => wanted.has(b.id))
    .map((b) => ({ name: b.name, value: transparencyOf(b) }));
}

/** The note under the slider. Each kind has its own text in i18n; the menu reserves room for the longest. */
export type TransparencyNote = "rest" | "pending" | "mixed" | "component";

export function noteFor(input: { pending: boolean; mixed: boolean; component: boolean }): TransparencyNote {
  if (input.pending) return "pending";
  if (input.mixed) return "mixed";
  if (input.component) return "component";
  return "rest";
}

// ---- the slider -------------------------------------------------------------------------------------------------------------------

/** The position of a value on the slider, 0 (left end) to 1 (right end). */
export function sliderFraction(value: number): number {
  return (Math.min(TRANSPARENCY_MAX, Math.max(TRANSPARENCY_MIN, value)) - TRANSPARENCY_MIN) / (TRANSPARENCY_MAX - TRANSPARENCY_MIN);
}

/** The value at a position along the track (0 .. 1), taken to the nearest step. */
export function valueAtFraction(fraction: number): number {
  const f = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  return snapTransparency(TRANSPARENCY_MIN + f * (TRANSPARENCY_MAX - TRANSPARENCY_MIN));
}

/** What a key does to the slider (arrows one step, Page keys two steps, Home and End the ends); null for a key that is not the slider's. */
export function sliderKey(key: string, value: number): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return snapTransparency(value - TRANSPARENCY_STEP);
    case "ArrowRight":
    case "ArrowUp":
      return snapTransparency(value + TRANSPARENCY_STEP);
    case "PageDown":
      return snapTransparency(value - 2 * TRANSPARENCY_STEP);
    case "PageUp":
      return snapTransparency(value + 2 * TRANSPARENCY_STEP);
    case "Home":
      return TRANSPARENCY_MIN;
    case "End":
      return TRANSPARENCY_MAX;
    default:
      return null;
  }
}

/**
 * The value a slider that shows "gemischt" (no thumb) takes on a key: the first key press leaves the mixed state at a value next to the
 * lowest mark in the direction of the key (never a value that was not asked for by the keys).
 */
export function startValueFromMixed(key: string, values: readonly number[]): number | null {
  if (sliderKey(key, 0) === null) return null;
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (key === "Home" || key === "End") return sliderKey(key, 0);
  const up = key === "ArrowRight" || key === "ArrowUp" || key === "PageUp";
  return up ? snapTransparency(high + (key === "PageUp" ? 2 : 1) * TRANSPARENCY_STEP) : snapTransparency(low - (key === "PageDown" ? 2 : 1) * TRANSPARENCY_STEP);
}

/** "50 %". */
export const percentText = (value: number): string => `${value} %`;

// ---- where the menu stands ---------------------------------------------------------------------------------------------------------

export interface MenuPlacement {
  root: { left: number; top: number };
  sub: { left: number; top: number };
}

const MARGIN = 8;
/** How far the block reaches under the entry's edge (the two outlines overlap, so they read as one piece). */
const OVERLAP = 2;
/** The block starts a little above the entry, so the entry and the block's header are on one line. */
const SUB_RAISE = 5;

/** Places the entry's menu at the pointer and the block to its right (to its left when the window ends there), kept inside the window. */
export function placeMenu(at: { x: number; y: number }, root: { width: number; height: number }, sub: { width: number; height: number }, win: { width: number; height: number }): MenuPlacement {
  const rootLeft = Math.max(MARGIN, Math.min(at.x, win.width - root.width - MARGIN));
  const rootTop = Math.max(MARGIN, Math.min(at.y, win.height - root.height - MARGIN));
  const fitsRight = rootLeft + root.width - OVERLAP + sub.width + MARGIN <= win.width;
  const subLeft = fitsRight ? rootLeft + root.width - OVERLAP : Math.max(MARGIN, rootLeft - sub.width + OVERLAP);
  const subTop = Math.max(MARGIN, Math.min(rootTop + 4 - SUB_RAISE, win.height - sub.height - MARGIN));
  return { root: { left: rootLeft, top: rootTop }, sub: { left: subLeft, top: subTop } };
}
