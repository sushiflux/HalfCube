// A rectangular or circular pattern: copies of points and curves at fixed offsets or turns, kept in one SketchPattern element. The copies
// are ordinary elements laid at their target; the engine ties their points to the sources by linear equations, so a copy needs no
// constraint of its own and the pattern stays editable (count, spacing, angle). The count is a whole number, spacing, direction
// and angle are quantities; each may be a formula. A count that follows a formula may become 1: then the pattern has no copy until it grows. Deleting a copy suppresses its whole instance (removal hook below).
import type { Quantity, Scalar } from "../../document/types.ts";
import { MAX_PATTERN_COPIED_VALUES, MAX_PATTERN_INSTANCES } from "../../engine/generated/protocol.ts";
import type { PointInput } from "../editors.ts";
import { patternRoom } from "../pattern-values.ts";
import {
  centreIsSourcePoint,
  checkedSources,
  circularInstances,
  copySources,
  rectangularInstances,
} from "../sketch-relations.ts";
import type { Fate, RemovalHook } from "../sketch-removal.ts";
import { Invalid, type ShapeModule } from "../sketch-shape.ts";
import type { SketchPattern } from "../../document/types.ts";

/** The spacing a pattern starts with, mm (every length of a feature command starts at 10 mm). */
export const DEFAULT_SPACING_MM = 10;

export interface RectangularPatternInput {
  kind: "rectangular";
  sources: string[];
  /** Number along direction 1, the sources included; a whole number, or one with its formula. */
  count1: number | Scalar;
  /** Number along direction 2, the sources included. Default 1. */
  count2?: number | Scalar;
  /** Angle of direction 1 against the u axis. Default 0 deg. */
  direction1?: Quantity;
  /** Distance between neighbours along direction 1. Default 10 mm. */
  spacing1?: Quantity;
  /** Default: a quarter turn counter-clockwise from direction 1 (with a formula in direction 1, that formula plus 90). */
  direction2?: Quantity;
  /** Default: the spacing of direction 1, formula included. */
  spacing2?: Quantity;
}

export interface CircularPatternInput {
  kind: "circular";
  sources: string[];
  /** Number around, the sources included; a whole number, or one with its formula. */
  count1: number | Scalar;
  /** The point the copies turn about; it cannot be one of the copied points. */
  center: PointInput;
  /** Total angle, greater than 0 and at most 360 deg. Default 360 deg. */
  angle?: Quantity;
}

export type PatternShapeInput = RectangularPatternInput | CircularPatternInput;

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    pattern: PatternShapeInput;
  }
}

/**
 * The most places one pattern may have (the protocol's limit, which the engine enforces); a request for more is refused before anything is
 * built (the sketch limits would refuse it later and less clearly). Taken from the generated protocol, so the two never differ.
 */
export { MAX_PATTERN_INSTANCES };

function whole(name: string, n: number): number {
  if (!Number.isInteger(n) || n < 1) throw new Invalid(`${name} must be a whole number of at least 1, got ${n}.`);
  return n;
}

const formulaOf = (n: number | Scalar | undefined): string | undefined => (typeof n === "object" ? n.expression : undefined);
const valueOf = (n: number | Scalar): number => (typeof n === "object" ? n.value : n);

function length(name: string, q: Quantity, positive: boolean): Quantity {
  if (q.unit !== "mm" || !Number.isFinite(q.value)) throw new Invalid(`${name} must be a length in mm.`);
  if (positive && !(q.value > 0)) throw new Invalid(`${name} must be greater than 0.`);
  return q;
}

function angle(name: string, q: Quantity): Quantity {
  if (q.unit !== "deg" || !Number.isFinite(q.value)) throw new Invalid(`${name} must be an angle in degrees.`);
  return q;
}

/**
 * The second direction a rectangular pattern gets when none is given: a quarter turn counter-clockwise from the first. It follows the first
 * one: with a formula in the first direction the second is that formula plus 90 degrees, so a change of a parameter turns both.
 */
export function quarterTurnAfter(direction: Quantity): Quantity {
  const value = direction.value + 90;
  return direction.expression === undefined ? { value, unit: "deg" } : { value, unit: "deg", expression: `(${direction.expression}) + 90` };
}

const pattern: ShapeModule<"pattern"> = {
  id: "pattern",
  step: "pattern",
  build(draft, input) {
    const sources = checkedSources(draft.sketch, input.sources, "A pattern");
    const count1 = whole("The count", valueOf(input.count1));
    const count1Expression = formulaOf(input.count1);
    const firstCount = { count1, ...(count1Expression !== undefined ? { count1Expression } : {}) };
    // The places this source leaves room for next to the patterns the sketch has (the engine refuses more, naming the same numbers).
    const room = patternRoom(draft.sketch, sources);
    // Not even one copy fits (the other patterns use the room, or one place of these sources copies more than the sketch takes): no count would do.
    const tooLarge = (places: number): Invalid =>
      room.maxPlaces < 2
        ? new Invalid(`No pattern of these sources fits in this sketch: the other patterns and one place of these sources already copy more than ${MAX_PATTERN_COPIED_VALUES} values.`, "patternNoRoom", { max: MAX_PATTERN_COPIED_VALUES })
        : new Invalid(`A pattern of these sources may have at most ${room.maxPlaces} places in this sketch (each place copies ${room.perPlace} values, at most ${MAX_PATTERN_COPIED_VALUES} per sketch), got ${places}.`, "patternValues", {
        places: room.maxPlaces,
        perPlace: room.perPlace,
        max: MAX_PATTERN_COPIED_VALUES,
      });
    if (input.kind === "rectangular") {
      const count2 = whole("The count in the second direction", valueOf(input.count2 ?? 1));
      const count2Expression = formulaOf(input.count2);
      const second = count2 > 1 || count2Expression !== undefined;
      if (count1 * count2 < 2 && count1Expression === undefined && count2Expression === undefined) throw new Invalid("A pattern needs at least two places; the count is 1.", "patternTooFew");
      if (count1 * count2 > MAX_PATTERN_INSTANCES) throw new Invalid(`A pattern may have at most ${MAX_PATTERN_INSTANCES} places, got ${count1 * count2}.`, "patternTooMany", { max: MAX_PATTERN_INSTANCES, got: count1 * count2 });
      if (count1 * count2 > room.maxPlaces) throw tooLarge(count1 * count2);
      const direction1 = angle("The direction", input.direction1 ?? { value: 0, unit: "deg" });
      const spacing1 = length("The spacing", input.spacing1 ?? { value: DEFAULT_SPACING_MM, unit: "mm" }, true);
      const direction2 = second ? angle("The second direction", input.direction2 ?? quarterTurnAfter(direction1)) : undefined;
      const spacing2 = second ? length("The second spacing", input.spacing2 ?? { ...spacing1 }, true) : undefined;
      const instances = rectangularInstances({
        count1,
        count2,
        direction1: direction1.value,
        spacing1: spacing1.value,
        direction2: direction2?.value ?? 0,
        spacing2: spacing2?.value ?? 0,
      }).map(({ index, transform }) => ({ index, copies: copySources(draft, sources, transform, { mirror: false }) as string[] }));
      draft.pattern({
        kind: "rectangular",
        sources,
        ...firstCount,
        ...(second ? { count2 } : {}),
        ...(count2Expression !== undefined ? { count2Expression } : {}),
        direction1,
        spacing1,
        ...(direction2 ? { direction2 } : {}),
        ...(spacing2 ? { spacing2 } : {}),
        instances,
      });
      return;
    }
    if (count1 < 2 && count1Expression === undefined) throw new Invalid("A circular pattern needs at least two places; the count is 1.", "patternTooFew");
    if (count1 > MAX_PATTERN_INSTANCES) throw new Invalid(`A pattern may have at most ${MAX_PATTERN_INSTANCES} places, got ${count1}.`, "patternTooMany", { max: MAX_PATTERN_INSTANCES, got: count1 });
    if (count1 > room.maxPlaces) throw tooLarge(count1);
    const total = angle("The angle", input.angle ?? { value: 360, unit: "deg" });
    if (!(total.value > 0 && total.value <= 360)) throw new Invalid("The angle of a circular pattern must be greater than 0 and at most 360 degrees.", "patternAngleRange");
    const center = draft.point(input.center);
    if (centreIsSourcePoint(draft.sketch, sources, center)) throw new Invalid("The centre of a circular pattern cannot be one of the points that are copied.", "patternCentreSource");
    const at = draft.position(center);
    const instances = circularInstances(count1, total.value, [at.x, at.y]).map(({ index, transform }) => ({
      index,
      copies: copySources(draft, sources, transform, { mirror: false }) as string[],
    }));
    draft.pattern({ kind: "circular", sources, ...firstCount, center, angle: total, instances });
  },

  removal: {
    pattern: {
      /**
       * Deleting a copy does not delete the pattern: the whole instance it belonged to is suppressed (`suppressed`, no copies) and the
       * other copies of that instance go with it, so nothing of the instance stays in the sketch. A pattern falls only with a source or
       * its centre; the copies of the instances that stay are left as ordinary elements.
       */
      fate(p: SketchPattern, removed: ReadonlySet<string>): Fate<SketchPattern> {
        if (p.sources.some((id) => removed.has(id)) || (p.center !== undefined && removed.has(p.center))) return "remove";
        const hit = p.instances.filter((i) => !i.suppressed && i.copies.some((c) => removed.has(c)));
        if (hit.length === 0) return "keep";
        const alsoGone = hit.flatMap((i) => i.copies).filter((c) => !removed.has(c));
        return {
          replace: { ...p, instances: p.instances.map((i) => (hit.includes(i) ? { index: i.index, copies: [], suppressed: true as const } : i)) },
          remove: alsoGone,
        };
      },
    } satisfies RemovalHook<SketchPattern>,
  },
};

export default pattern;
