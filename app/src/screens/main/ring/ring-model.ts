// The ring menu (roadmap 1.3, decision E138): what holding the right mouse button in the 3D view does, as pure functions (no React, no DOM, tested in
// Node): the arbitration between a short right click, a quick stroke and the open ring, the geometry of the ring, where it is placed, and the order
// the keys walk through its entries. The window part (listeners, drawing) is in use-ring-menu.tsx and RingMenu.tsx.
//
// The right button has two older jobs that stay exactly as they are (E97, E101): a short click on a body opens the context menu of the body, a
// short click in a sketch cancels what is not confirmed yet. A short click is a press that is released before RING_HOLD_MS without having moved
// RING_SLOP_PX. Anything longer or wider is the ring's:
//   - released before the hold time after moving on: a quick stroke, which takes the field in the stroke's direction without showing the ring;
//   - still held at the hold time: the ring opens, centred on the press point; releasing over a field or a row of the list after having moved
//     takes it, releasing anywhere else leaves the ring standing for a click or the keys.
import { nextMenuIndex } from "../../../ui/menu-keys.ts";
import type { GlyphName } from "../../../ui/glyph-data.ts";

/** How long the right button has to be held before the ring opens (a starting value to try out; the mockup gave 250 and 300 ms). */
export const RING_HOLD_MS = 300;
/**
 * How far the pointer may move with the right button down and still be a click, and how far a stroke has to go to count as one (E145: 24 px, about
 * 6 mm; below it a release is a short click and the normal context menu opens). The same value decides pressed to stroke and the stroke's release.
 */
export const RING_SLOP_PX = 24;
/** The ring: radius of the centre disc and of the outer edge, gap between two fields, how far outside the edge a field still counts as under the pointer. */
export const RING_INNER_PX = 34;
export const RING_OUTER_PX = 92;
export const RING_GAP_DEG = 2.2;
export const RING_REACH_PX = 40;
/** The number of fields of the ring (mockup variant 2). */
export const RING_FIELDS = 6;
/** The room the ring keeps from the window edge. */
export const RING_MARGIN_PX = 8;
/** The list under the ring: its width, the gap between the ring and the list (the name tag lies in it), and the heights of its parts. */
export const RING_LIST_WIDTH_PX = 270;
export const RING_LIST_GAP_PX = 44;
export const RING_ROW_PX = 32;
export const RING_ROW_NOTE_PX = 52;
export const RING_HEAD_PX = 28;
export const RING_SEP_PX = 9;
export const RING_LIST_PAD_PX = 8;

export interface Point {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// What the ring holds

export interface RingField {
  id: string;
  glyph: GlyphName;
  label: string;
  /** The key that starts the same tool (key map), shown next to the name under the ring; absent: none. */
  keys?: string | undefined;
  /** Why it cannot be used now (the registry's own reason); null: it can. */
  unavailable: string | null;
}

export interface RingRow {
  id: string;
  glyph: GlyphName;
  label: string;
  /** The value shown at the right ("50 %"). */
  value?: string | undefined;
  /** The key that does the same (shown at the right). */
  keys?: string | undefined;
  /** The row opens something to the side (a submenu): a chevron. */
  submenu?: boolean | undefined;
  unavailable: string | null;
  /** A thin line above the row. */
  separator?: boolean | undefined;
}

export interface RingContent {
  context: "body" | "sketch";
  /** The fields, clockwise from the top. */
  fields: readonly RingField[];
  /** The head of the list: what the list is about (the body's name) and what it is. Null: the list has no head. */
  head: { name: string; kind: string } | null;
  rows: readonly RingRow[];
  /** The centre of the ring: "repeat the last action". `label` is the name of the last action, null when there was none. */
  repeat: { label: string | null; unavailable: string | null };
}

/** What a place of the ring stands for. */
export type RingTarget = { kind: "field"; index: number } | { kind: "centre" } | { kind: "row"; id: string } | { kind: "none" };

export const sameTarget = (a: RingTarget | null, b: RingTarget | null): boolean => {
  if (a === null || b === null) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "field") return b.kind === "field" && a.index === b.index;
  if (a.kind === "row") return b.kind === "row" && a.id === b.id;
  return true;
};

/** The entries in the order the arrow keys walk: the fields clockwise, the centre, then the rows of the list. */
export function ringTargets(content: RingContent): RingTarget[] {
  return [
    ...content.fields.map((_, index): RingTarget => ({ kind: "field", index })),
    { kind: "centre" },
    ...content.rows.map((row): RingTarget => ({ kind: "row", id: row.id })),
  ];
}

/** The reason an entry cannot be used now, or null (also for a target that is no entry). */
export function reasonOf(content: RingContent, target: RingTarget): string | null {
  if (target.kind === "field") return content.fields[target.index]?.unavailable ?? null;
  if (target.kind === "centre") return content.repeat.unavailable;
  if (target.kind === "row") return content.rows.find((row) => row.id === target.id)?.unavailable ?? null;
  return null;
}

/**
 * The entry a key moves to: Down and Right go on, Up and Left go back (round and round), Home and End jump to the ends. Null for any other key.
 * From nothing the first entry is the one Down and Right go to, the last the one Up and Left go to.
 */
export function stepTarget(content: RingContent, current: RingTarget | null, key: string): RingTarget | null {
  const list = ringTargets(content);
  const at = current === null ? -1 : list.findIndex((target) => sameTarget(target, current));
  const mapped = key === "ArrowRight" ? "ArrowDown" : key === "ArrowLeft" ? "ArrowUp" : key;
  const next = nextMenuIndex(mapped, at, list.length);
  return next === null ? null : (list[next] ?? null);
}

/** The height of the list, from what it holds: a row that says why it cannot be used is taller. */
export function listHeight(content: RingContent): number {
  if (content.rows.length === 0) return 0;
  const rows = content.rows.reduce((sum, row) => sum + (row.unavailable !== null ? RING_ROW_NOTE_PX : RING_ROW_PX) + (row.separator ? RING_SEP_PX : 0), 0);
  return RING_LIST_PAD_PX + (content.head ? RING_HEAD_PX : 0) + rows;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry

const TAU = Math.PI * 2;

/** The field of a ring of `count` fields that a direction points to: 0 is the one at the top, clockwise. dx right, dy down. */
export function sectorOf(dx: number, dy: number, count: number = RING_FIELDS): number {
  const angle = ((Math.atan2(dx, -dy) % TAU) + TAU) % TAU;
  const step = TAU / count;
  return Math.floor((angle + step / 2) / step) % count;
}

/** The angle (degrees, 0 at the top, clockwise) of the middle of field `index`. */
export const sectorCentreDeg = (index: number, count: number = RING_FIELDS): number => (360 / count) * index;

/** What lies at `at` of a ring centred on `centre`: the centre disc, a field (up to RING_REACH_PX beyond its edge) or nothing. */
export function hitRing(centre: Point, at: Point, count: number = RING_FIELDS): RingTarget {
  const dx = at.x - centre.x;
  const dy = at.y - centre.y;
  const d = Math.hypot(dx, dy);
  if (d < RING_INNER_PX) return { kind: "centre" };
  if (d > RING_OUTER_PX + RING_REACH_PX) return { kind: "none" };
  return { kind: "field", index: sectorOf(dx, dy, count) };
}

/** The field a stroke from `from` to `to` points to, or null when it is shorter than a click may move. */
export function strokeField(from: Point, to: Point, count: number = RING_FIELDS): number | null {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.hypot(dx, dy) < RING_SLOP_PX) return null;
  return sectorOf(dx, dy, count);
}

export interface RingPlace {
  /** The centre of the ring: the press point, moved in when the ring would be cut off by the window edge. */
  centre: Point;
  /** Whether it had to move: then the pointer is not at the centre and a release without a move must not take what lies under it. */
  moved: boolean;
  /** The list: its left and top edge, and whether it stands above the ring (no room below). Null: no list. */
  list: { left: number; top: number; above: boolean } | null;
}

/** Where the ring and its list stand for a press at `press` in a window of `win`: the ring inside the window, the list under it or, without room, above it. */
export function placeRing(press: Point, win: { width: number; height: number }, content: RingContent): RingPlace {
  const reach = RING_OUTER_PX + 4;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const centre = {
    x: clamp(press.x, reach + RING_MARGIN_PX, Math.max(reach + RING_MARGIN_PX, win.width - reach - RING_MARGIN_PX)),
    y: clamp(press.y, reach + RING_MARGIN_PX, Math.max(reach + RING_MARGIN_PX, win.height - reach - RING_MARGIN_PX)),
  };
  const moved = centre.x !== press.x || centre.y !== press.y;
  const height = listHeight(content);
  if (height === 0) return { centre, moved, list: null };
  const left = clamp(centre.x - RING_LIST_WIDTH_PX / 2, RING_MARGIN_PX, Math.max(RING_MARGIN_PX, win.width - RING_LIST_WIDTH_PX - RING_MARGIN_PX));
  const below = centre.y + reach + RING_LIST_GAP_PX;
  // A row that cannot be used says why in its own text under it, so the list needs no room below itself.
  if (below + height + RING_MARGIN_PX <= win.height) return { centre, moved, list: { left, top: below, above: false } };
  return { centre, moved, list: { left, top: Math.max(RING_MARGIN_PX, centre.y - reach - RING_MARGIN_PX - height), above: true } };
}

// ---------------------------------------------------------------------------------------------------------------------
// The arbitration of the right button

export type RingPhase = "idle" | "pressed" | "stroke" | "ring";

export interface RingMachine {
  phase: RingPhase;
  /** Where the right button went down. */
  press: Point | null;
  /** Where the pointer is. */
  pointer: Point | null;
  /** The pointer has been RING_SLOP_PX or more away from the press point at some time. */
  moved: boolean;
}

export const idleMachine: RingMachine = { phase: "idle", press: null, pointer: null, moved: false };

export type RingInput =
  /** The right button went down at `at`; `eligible` says whether the press is ours (a mouse, alone, on the view, nothing else open). */
  | { type: "down"; at: Point; eligible: boolean }
  | { type: "move"; at: Point }
  /** The hold time is over. */
  | { type: "hold" }
  /** The right button came up; `target` is what lies under the pointer now (only asked of an open ring). */
  | { type: "up"; at: Point; target: RingTarget }
  /** Anything that ends the press without a result: Esc, the window loses the focus, the mode changes. */
  | { type: "cancel" };

export type RingEffect =
  | { kind: "none" }
  /** The ring opens, centred on the press point. */
  | { kind: "open"; at: Point }
  /** A quick stroke ended: take the field. The right-button event that follows is the ring's. */
  | { kind: "stroke"; field: number }
  /** The held ring was released over a field or a row after a move: take it. */
  | { kind: "choose"; target: RingTarget }
  /** The held ring was released over the centre or nothing, or without a move: it stays open for a click or the keys. */
  | { kind: "keep" }
  /** A short click: nothing of ours, the older meaning of the right button goes on. */
  | { kind: "click" };

export interface RingStep {
  state: RingMachine;
  effect: RingEffect;
}

const stay = (state: RingMachine): RingStep => ({ state, effect: { kind: "none" } });

/** One step of the arbitration; see the table at the top of the file. */
export function stepMachine(state: RingMachine, input: RingInput): RingStep {
  switch (input.type) {
    case "down":
      if (state.phase !== "idle" || !input.eligible) return stay(state);
      return stay({ phase: "pressed", press: input.at, pointer: input.at, moved: false });
    case "move": {
      if (state.phase === "idle" || !state.press) return stay(state);
      const far = Math.hypot(input.at.x - state.press.x, input.at.y - state.press.y) >= RING_SLOP_PX;
      const moved = state.moved || far;
      const phase = state.phase === "pressed" && far ? "stroke" : state.phase;
      return stay({ ...state, phase, pointer: input.at, moved });
    }
    case "hold":
      if ((state.phase !== "pressed" && state.phase !== "stroke") || !state.press) return stay(state);
      return { state: { ...state, phase: "ring" }, effect: { kind: "open", at: state.press } };
    case "up": {
      if (state.phase === "idle" || !state.press) return stay(state);
      const done = { ...idleMachine };
      if (state.phase === "pressed") return { state: done, effect: { kind: "click" } };
      if (state.phase === "stroke") {
        const field = strokeField(state.press, input.at);
        return { state: done, effect: field === null ? { kind: "click" } : { kind: "stroke", field } };
      }
      const takes = input.target.kind === "field" || input.target.kind === "row";
      return { state: done, effect: state.moved && takes ? { kind: "choose", target: input.target } : { kind: "keep" } };
    }
    case "cancel":
      return stay(idleMachine);
  }
}
