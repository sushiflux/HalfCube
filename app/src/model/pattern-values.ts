// How many values the patterns of a sketch copy, and how many places a new pattern may have: the engine's rule
// (engine/src/sketch/sketch_relations.cpp, copiedValuesPerPlace and patternValuesOverrun) counted the same way here, so a count field can say
// the most a source allows before the engine is asked, and the shape refuses with the same numbers the engine would name.
//
// A pattern copies, for every place that is not suppressed, each point its sources use (once, however many sources use it) with its two
// coordinates, plus the values a source has besides its points (a circle its radius, an arc three, an ellipse three, an elliptical arc five). All patterns of one
// sketch count together against MAX_PATTERN_COPIED_VALUES (since the engine places copies nothing holds after the solve, the limit is a guard
// that the most places of a pattern and maxSketchConstraints reach first; the time of a solve is bounded by maxSolverGroupSize). The place of the sources copies
// nothing, so a pattern of n places has n - 1 present places.
import {
  COPIED_VALUES_ARC,
  COPIED_VALUES_CIRCLE,
  COPIED_VALUES_CONIC,
  COPIED_VALUES_ELLIPSE,
  COPIED_VALUES_ELLIPSE_ARC,
  COPIED_VALUES_LINE,
  COPIED_VALUES_POINT,
  COPIED_VALUES_SPLINE,
  COPIED_VALUES_TEXT,
  MAX_PATTERN_COPIED_VALUES,
  MAX_PATTERN_INSTANCES,
} from "../engine/generated/protocol.ts";
import type { CurveList } from "../document/sketch-elements.ts";
import type { SketchData } from "../document/types.ts";
import { curveOf, sourcePoints } from "./sketch-relations.ts";

/** What the sketch is read for: the elements the sources are looked up in and the patterns that are there already (a SketchData or a SketchView). */
type Counted = Pick<SketchData, "points" | "lines" | "circles"> & Partial<Pick<SketchData, "arcs" | "ellipses" | "ellipseArcs" | "splines" | "conics" | "texts" | "patterns">>;

/** The values a curve copies besides its points, by the list it is in (the protocol's copiedValues* constants). */
const OWN_VALUES: Readonly<Record<CurveList, number>> = {
  lines: COPIED_VALUES_LINE,
  circles: COPIED_VALUES_CIRCLE,
  arcs: COPIED_VALUES_ARC,
  ellipses: COPIED_VALUES_ELLIPSE,
  ellipseArcs: COPIED_VALUES_ELLIPSE_ARC,
  splines: COPIED_VALUES_SPLINE,
  conics: COPIED_VALUES_CONIC,
  texts: COPIED_VALUES_TEXT,
};

/** What one place of a pattern of these sources copies into the solver. */
export function copiedValuesPerPlace(s: Counted, sources: readonly string[]): number {
  let own = 0;
  for (const id of sources) {
    const curve = curveOf(s, id);
    if (curve) own += OWN_VALUES[curve.list];
  }
  return COPIED_VALUES_POINT * sourcePoints(s, sources).size + own;
}

/** What all patterns of the sketch copy together: per pattern the values of one place times its places that are not suppressed. */
export function copiedValues(s: Counted): number {
  return (s.patterns ?? []).reduce((sum, p) => sum + copiedValuesPerPlace(s, p.sources) * p.instances.filter((i) => !i.suppressed).length, 0);
}

export interface PatternRoom {
  /** What one place of a pattern of these sources copies. */
  perPlace: number;
  /** The most places such a pattern may have next to the patterns the sketch has already: its place of the sources included, never above MAX_PATTERN_INSTANCES. */
  maxPlaces: number;
}

/**
 * The room a new pattern of these sources has in the sketch: 1 + the whole copies that fit in what the other patterns leave of
 * MAX_PATTERN_COPIED_VALUES (1 when not even one copy fits).
 */
export function patternRoom(s: Counted, sources: readonly string[]): PatternRoom {
  const perPlace = copiedValuesPerPlace(s, sources);
  const others = copiedValues(s);
  const room = others < MAX_PATTERN_COPIED_VALUES ? MAX_PATTERN_COPIED_VALUES - others : 0;
  const copies = perPlace > 0 ? Math.floor(room / perPlace) : room;
  return { perPlace, maxPlaces: Math.min(copies + 1, MAX_PATTERN_INSTANCES) };
}

export { MAX_PATTERN_COPIED_VALUES };
