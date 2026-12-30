// The whole text of a diameter that says everything about its hole (DrawingDimension.full), from what the sheet knows: the facts of its body, the steps of the model and the
// threads of the shown bodies. The plan of the automatic dimensions and the finished sheet use the same one, so that the text gets the room it takes. Pure functions.
import type { DrawingAnchor, DrawingDimension, Feature } from "../document/types.ts";
import type { DrawingFactsResult } from "../engine/generated/protocol.ts";
import { AXES, NEAR, type Opening } from "./features.ts";
import { holeCallout, readHole, type Hole, type HoleCallout, type HoleHint, type HoleWords } from "./hole-text.ts";
import { entryOf } from "./requests.ts";
import { DIAMETER, dimensionFrame, roundNoise } from "./text.ts";
import type { SheetThread } from "./threads.ts";
import { dimensionWords, type DimensionFormat, type TolerancedDimension } from "./tolerance.ts";
import type { DimensionWords, SheetWords, ShownBody } from "./types.ts";

export interface HoleSource {
  readonly bodies: readonly ShownBody[];
  /** Of the single shown body. */
  readonly facts?: DrawingFactsResult | undefined;
  readonly timeline: readonly Feature[];
  readonly threads: readonly SheetThread[];
  readonly words: Pick<SheetWords, "deep" | "through" | "depthOpen" | "hole" | "number">;
}

export interface FullHole {
  /** Null: nothing can be said for sure beyond the diameter and what the form of the part says of its depth. */
  readonly callout: HoleCallout | null;
  /** The hole the text speaks of; absent with `callout` null. */
  readonly hole?: Hole;
  readonly hints: readonly HoleHint[];
}

/** The words for the whole text of a hole; null when some are missing. */
export const holeWordsOf = ({ deep, through, depthOpen, hole }: HoleSource["words"]): HoleWords | null => (deep && through !== undefined && depthOpen !== undefined && hole ? { deep, through, depthOpen, ...hole } : null);

/** What the holes a diameter is attached to say. `value`: the diameter that is measured there. */
export function fullHole(anchors: readonly DrawingAnchor[], value: number, source: HoleSource): FullHole {
  const holes = anchors.map((anchor) => {
    const entry = anchor.kind === "extent" ? undefined : entryOf(anchor.at, source.bodies);
    return readHole({ anchor, value, ...(source.facts ? { facts: source.facts } : {}), timeline: source.timeline, threads: source.threads.filter((t) => t.entry === entry) });
  });
  const [hole, ...others] = holes, words = holeWordsOf(source.words);
  if (!hole || !words) return { callout: null, hints: [] };
  const callout = holeCallout([hole, ...others], words, source.words.number);
  const { hints } = callout;
  // How deep the hole is may still be known from the form of the part.
  const open = hole.inside && !hole.through && hole.depth === undefined;
  return open || hints.includes("unclear") || hints.includes("differ") ? { callout: null, hints } : { callout, hole, hints };
}

const near = (a: number, b: number): boolean => Math.abs(a - b) < NEAR;

/** Whether an opening is a part of a hole whose text says it as well: its counterbore or countersink, or the hole behind that. `of`: the opening that is pointed at. */
export function saidWith(hole: Hole, of: Opening, other: Opening): boolean {
  if (!hole.sink || other.form !== "circle" || other.axis !== of.axis || other.radius === undefined) return false;
  const inLine = AXES.every((a) => a === of.axis || near(of.min[a] + of.max[a], other.min[a] + other.max[a]));
  return inLine && (near(2 * other.radius, hole.diameter) || near(2 * other.radius, hole.sink.diameter));
}

/** The words of a diameter with the whole text of its hole; null when the hole says another diameter than the one a tolerance or a frame of the user belongs to. */
export function fullHoleWords(d: TolerancedDimension, value: number, { diameter = value, head, suffix }: HoleCallout, format: DimensionFormat): DimensionWords | null {
  const own = d.tolerance !== undefined || d.exact === true || d.decimals !== undefined;
  if (own && !near(diameter, value)) return null;
  if (head === undefined) return dimensionWords(d, diameter, format, suffix);
  // The accuracy belongs to the number: it stays, and the thread stands behind it.
  if (own) return dimensionWords(d, diameter, format, `, ${head}${suffix}`);
  const { lead, after } = dimensionFrame(d), text = `${lead}${head}${after}`;
  return { text: `${d.bracket ? `(${text})` : text}${suffix}` };
}

/** The same as one line for the plan of the automatic dimensions. `count`: how many holes it stands for. */
export const fullHoleLine = (count: number, value: number, { diameter = value, head, suffix }: HoleCallout, number: (mm: number) => string): string =>
  `${count > 1 ? `${count}× ` : ""}${head ?? `${DIAMETER}${number(roundNoise(diameter))}`}${suffix}`;

/** Whether a sheet has a diameter that says all of its hole. */
export const saysHoles = (dimensions: readonly DrawingDimension[]): boolean => dimensions.some((d) => d.full);
