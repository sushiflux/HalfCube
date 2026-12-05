// The symbol of a pattern step by its layout: rows, around an axis or along a path. The step kind has one descriptor for all three layouts, so
// the timeline and the dialog headers ask for the symbol of the layout the step has (steps/registry.ts, glyphOfStep).
import type { GlyphName } from "../../ui/glyph-data.ts";
import type { PatternLayout } from "./pattern-feature.ts";

export const PATTERN_GLYPH = {
  rectangular: "fnPatternRect",
  circular: "fnPatternCirc",
  path: "fnPatternPath",
} as const satisfies Record<PatternLayout, GlyphName>;
