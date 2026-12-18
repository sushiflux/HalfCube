// The pattern dialog of the gallery: the three layouts, the kinds of distance, the progression table, the prefilled radius and places left out.
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { Quantity } from "../../document/types.ts";
import type { PatternCommand, PatternState } from "../../steps/pattern/pattern-command.ts";
import { formOf, type FormValues } from "../../steps/pattern/pattern-form.ts";
import { PatternPanel } from "../../steps/pattern/PatternPanel.tsx";
import { noopCommand, type GalleryContext, type GalleryVariants } from "./registry.tsx";

const mm = (value: number): Quantity => ({ value, unit: "mm" });
const deg = (value: number): Quantity => ({ value, unit: "deg" });
const values: FormValues = { count1: { value: 6 }, count2: { value: 2 }, spacing1: mm(26), spacing2: mm(40), sizeStart: { value: 100 }, sizeEnd: { value: 40 }, spacingEnd: null, radiusStart: null, radiusEnd: null };

function state(ctx: GalleryContext, over: Partial<PatternState>, formValues: Partial<FormValues> = {}): PatternState {
  return {
    phase: "dialog",
    mode: "create",
    featureId: null,
    name: null,
    source: "bodies",
    objects: ["b1"],
    layout: "rectangular",
    direction1: { kind: "originAxis", axis: "x" },
    direction2: null,
    axis: null,
    path: [],
    orientation: "identical",
    distribution: "spacing",
    form: formOf({ ...values, ...formValues }, { settings: ctx.doc.settings, decimalComma: usesDecimalComma(ctx.language) }),
    skipped: [],
    operation: "newBody",
    targets: [],
    errors: [],
    touched: false,
    sourceRadius: null,
    ghostId: null,
    ghostBodies: [],
    invalid: null,
    pending: false,
    confirming: false,
    failure: null,
    ...over,
  };
}

const panel = (s: PatternState, ctx: GalleryContext) => <PatternPanel command={noopCommand<PatternCommand>()} state={s} doc={ctx.doc} objectTexts={["Körper1"]} />;
const circular = { layout: "circular" as const, axis: { kind: "originAxis" as const, axis: "z" as const }, direction1: null };

export const patternVariants: GalleryVariants = {
  rows: (ctx) => panel(state(ctx, {}), ctx),
  rows2: (ctx) => panel(state(ctx, { direction2: { kind: "originAxis", axis: "y" } }), ctx),
  rowsTotal: (ctx) => panel(state(ctx, { distribution: "extent" }), ctx),
  circular: (ctx) => panel(state(ctx, circular, { spacing1: deg(36) }), ctx),
  // The distance of the original from the axis shown in the empty start field (a prefilled value, not a typed one).
  circularPrefilled: (ctx) => panel(state(ctx, { ...circular, sourceRadius: 24.5 }, { spacing1: deg(36) }), ctx),
  circularTyped: (ctx) => panel(state(ctx, { ...circular, sourceRadius: 24.5 }, { spacing1: deg(36), radiusStart: mm(30) }), ctx),
  path: (ctx) => panel(state(ctx, { layout: "path", direction1: null }), ctx),
  // Copies left out by a click in the view: the row says how many and offers to copy them all again.
  skipped: (ctx) => panel(state(ctx, { skipped: [{ index1: 2 }, { index1: 4 }] }), ctx),
  join: (ctx) => panel(state(ctx, { operation: "join", targets: ["b2"] }), ctx),
};
