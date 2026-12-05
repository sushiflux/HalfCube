// A step descriptor whose body questions are answered by the rules of its kind (document/kinds/<type>.ts): which bodies the step makes and
// works on, which earlier steps it needs. The rules are the one statement; the descriptor only asks them, so a kind fills in its
// rules and its look (icon, label, toolbar entry, commands) and never decides these questions a second time.
import { changedBodies, makesBody, stepNeeds, usedBodies } from "../document/kinds/derive.ts";
import type { Feature } from "../document/types.ts";
import type { GlyphName } from "../ui/glyph-data.ts";
import { defineStep, type StepDescriptor } from "./registry.ts";

/**
 * The descriptor of a kind from its rules. `extra` adds what the kind has beyond that (toolbar, commands, defaults, a label other than the
 * step's name) and may replace one of the answers where the kind deliberately differs from its rules.
 */
export function defineStepFromRules<F extends Feature>(type: F["type"], glyph: GlyphName, extra: Partial<Omit<StepDescriptor<F>, "type" | "glyph">> = {}): StepDescriptor {
  return defineStep<F>({
    type,
    is: (feature): feature is F => feature.type === type,
    glyph,
    label: (feature) => feature.name,
    makesBody: (feature) => makesBody(feature),
    affectedBodies: (feature) => usedBodies(feature),
    needs: (feature, doc) => stepNeeds(feature, doc),
    changesBodies: (feature) => changedBodies(feature),
    ...extra,
  });
}
