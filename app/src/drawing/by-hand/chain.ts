// Chain and baseline dimensions the user makes by clicking several references and then one place. The whole set is made in one go and is ordinary dimensions from then
// on: each can be moved, changed or deleted by itself. Nothing here reads or changes the dimensions that are already on the sheet, except that a dragged new line may
// snap to one of them. Pure functions.
import type { DrawingDimension } from "../../document/types.ts";
import { snapLinePlace, type LinearPlace } from "../dimension.ts";
import { NEAR, type Ref } from "../features.ts";
import { ROW_STEP } from "../paper.ts";
import { MAX_DRAWING_PAPER_MM } from "../../engine/generated/protocol.ts";
import { roundNoise } from "../text.ts";
import type { FlatPoint } from "../curves.ts";
import type { SceneBox } from "../types.ts";
import { measureDimension, type MeasuredView } from "../viewspace.ts";

/** chain: each dimension goes from one reference to the next. baseline: all of them start at the reference that was clicked first. */
export type ChainKind = "chain" | "baseline";
export type ChainAxis = "horizontal" | "vertical";

/** A dimension that still needs its id from the document counter. */
export type NewDimension = Omit<DrawingDimension, "id">;

export type ChainRefusal =
  /** The view takes no dimensions, such as the pictorial one. */
  | { readonly reason: "view" }
  /** Fewer than two places that differ. */
  | { readonly reason: "tooFew" }
  /** The reference at this place of the list has no single position in the measured direction. */
  | { readonly reason: "notMeasurable"; readonly at: number }
  /** The place does not go with the direction, or the rows or distances it would need do not exist. */
  | { readonly reason: "place" };

export interface Chain {
  /** In the order along the view (chain) or from the shortest to the longest (baseline). */
  readonly dimensions: readonly NewDimension[];
  /** Places in the list of references that lie where another one already is, so that no dimension of length zero is made. */
  readonly skipped: readonly number[];
}

export interface ChainInput {
  readonly kind: ChainKind;
  /** Id of the view the references were clicked in. */
  readonly view: string;
  /** How that view looks at the model. */
  readonly basis: MeasuredView;
  readonly axis: ChainAxis;
  /** Where the line stands: for a baseline set the first of its rows, the others follow outwards. */
  readonly place: LinearPlace;
  /** In the order they were clicked. */
  readonly refs: readonly Ref[];
}

export const isChainRefusal = (value: Chain | ChainRefusal): value is ChainRefusal => "reason" in value;

/** The furthest row a place can name (DrawingRowPlace.row). */
const LAST_ROW = 1000;

/** The position of a reference along the axis, or null. */
function positionOf(basis: MeasuredView, axis: ChainAxis, ref: Ref): number | null {
  const measured = measureDimension({ kind: "distance", axis, a: ref.anchor, b: ref.anchor }, basis, ref.shape, ref.shape);
  if (measured?.geometry.kind !== "linear") return null;
  return axis === "horizontal" ? measured.geometry.a.u : measured.geometry.a.v;
}

interface Placed {
  readonly index: number;
  readonly at: number;
  readonly ref: Ref;
}

/** The references with their positions, without those that lie where an earlier one is. */
function distinctOf(basis: MeasuredView, axis: ChainAxis, refs: readonly Ref[]): { distinct: Placed[]; skipped: number[] } | ChainRefusal {
  const distinct: Placed[] = [];
  const skipped: number[] = [];
  for (const [index, ref] of refs.entries()) {
    const at = positionOf(basis, axis, ref);
    if (at === null) return { reason: "notMeasurable", at: index };
    if (distinct.some((d) => Math.abs(d.at - at) < NEAR)) skipped.push(index);
    else distinct.push({ index, at, ref });
  }
  return { distinct, skipped };
}

/** The directions in which every reference has a position and at least two of them differ. */
export function chainAxes(basis: MeasuredView, refs: readonly Ref[]): ChainAxis[] {
  return (["horizontal", "vertical"] as const).filter((axis) => {
    const found = distinctOf(basis, axis, refs);
    return !("reason" in found) && found.distinct.length >= 2;
  });
}

/**
 * The direction and the line for the pointer: above or below the view measures level, left or right of it upright. Where only one direction is possible, that one is
 * taken. `others`: the places of the dimensions of the same view and direction, onto which the line may snap. Undefined: neither direction is possible.
 */
export function chainPlaceAt(
  view: SceneBox,
  pointer: FlatPoint,
  axes: readonly ChainAxis[],
  others: Readonly<Partial<Record<ChainAxis, readonly LinearPlace[]>>> = {},
): { readonly axis: ChainAxis; readonly place: LinearPlace } | undefined {
  // How far the pointer is outside the view, as a part of its size, so that a long narrow view does not favour one direction.
  const outX = Math.max(view.x - pointer.x, pointer.x - view.x - view.width, 0) / Math.max(view.width, 1);
  const outY = Math.max(view.y - pointer.y, pointer.y - view.y - view.height, 0) / Math.max(view.height, 1);
  const wanted: ChainAxis = outX > outY ? "vertical" : "horizontal";
  const axis = axes.includes(wanted) ? wanted : axes[0];
  if (!axis) return undefined;
  return { axis, place: snapLinePlace(view, axis === "horizontal", pointer, others[axis] ?? []) };
}

/** The place `steps` rows further out; null when there is none. */
function further(place: LinearPlace, steps: number): LinearPlace | null {
  if (place.kind === "row") return place.row + steps <= LAST_ROW ? { ...place, row: place.row + steps } : null;
  const offset = roundNoise(place.offset + steps * ROW_STEP);
  return Math.abs(offset) <= MAX_DRAWING_PAPER_MM ? { ...place, offset } : null;
}

const sideFits = (axis: ChainAxis, place: LinearPlace): boolean => (place.side === "above" || place.side === "below") === (axis === "horizontal");

export function makeChain({ kind, view, basis, axis, place, refs }: ChainInput): Chain | ChainRefusal {
  if (basis === "pictorial") return { reason: "view" };
  if (!sideFits(axis, place)) return { reason: "place" };
  const found = distinctOf(basis, axis, refs);
  if ("reason" in found) return found;
  const { distinct, skipped } = found;
  if (distinct.length < 2) return { reason: "tooFew" };

  const dimension = (a: Ref, b: Ref, at: LinearPlace, textAt?: "a"): NewDimension | null => {
    const measured = measureDimension({ kind: "distance", axis, a: a.anchor, b: b.anchor }, basis, a.shape, b.shape);
    if (!measured) return null;
    return { view, kind: "distance", a: a.anchor, b: b.anchor, axis, place: at, ...(textAt ? { textAt } : {}), was: roundNoise(measured.value) };
  };

  const dimensions: NewDimension[] = [];
  if (kind === "chain") {
    const along = [...distinct].sort((p, q) => p.at - q.at);
    for (let i = 1; i < along.length; i++) {
      // Where the first number does not fit between its arrows it goes outwards, not over the next one.
      const made = dimension(along[i - 1]!.ref, along[i]!.ref, place, i === 1 && along.length > 2 ? "a" : undefined);
      if (!made) return { reason: "notMeasurable", at: along[i]!.index };
      dimensions.push(made);
    }
  } else {
    const [base, ...rest] = distinct;
    // Each side of the base fills its own rows, the shortest inside, so no extension line of a longer one crosses a shorter one.
    const rows = new Map<number, number>();
    for (const other of rest.sort((p, q) => Math.abs(p.at - base!.at) - Math.abs(q.at - base!.at) || p.at - q.at)) {
      const side = Math.sign(other.at - base!.at);
      const row = rows.get(side) ?? 0;
      rows.set(side, row + 1);
      const at = further(place, row);
      if (!at) return { reason: "place" };
      const made = dimension(base!.ref, other.ref, at);
      if (!made) return { reason: "notMeasurable", at: other.index };
      dimensions.push(made);
    }
  }
  return { dimensions, skipped };
}
