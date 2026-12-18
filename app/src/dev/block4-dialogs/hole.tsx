// The hole dialog of the gallery: placement on circles or on a face, the three hole types, blind and through.
import { usesDecimalComma } from "../../i18n/registry.ts";
import { readForm, startForm, type HoleForm } from "../../steps/hole/hole-form.ts";
import type { HoleCommand, HoleState } from "../../steps/hole/hole-command.ts";
import { HolePanel } from "../../steps/hole/HoleDialog.tsx";
import { noopCommand, type GalleryContext, type GalleryVariants } from "./registry.tsx";

function panel(ctx: GalleryContext, seed: Parameters<typeof startForm>[0], over: Partial<HoleForm> = {}, extra: Partial<HoleState> = {}) {
  const comma = usesDecimalComma(ctx.language);
  const form = { ...startForm(seed, ctx.doc.settings, comma), ...over };
  const reading = readForm(form, { settings: ctx.doc.settings, decimalComma: comma });
  const state: HoleState = { phase: "dialog", mode: "create", featureId: null, name: null, form, reading, touched: [], invalid: null, pending: false, confirming: false, failure: null, ...extra };
  return <HolePanel command={noopCommand<HoleCommand>()} state={state} doc={ctx.doc} />;
}

const points = { mode: "points" as const, points: [{ kind: "sketchCurve" as const, sketch: "f3", curve: "c1" }], body: "b1" };
const face = { mode: "face" as const, face: { body: "b1", face: "f2:end" }, body: "b1" };

export const holeVariants: GalleryVariants = {
  points: (ctx) => panel(ctx, points),
  face: (ctx) => panel(ctx, { ...face }, { edge1: { body: "b1", edge: "e1" }, edge2: { body: "b1", edge: "e2" } }),
  counterbore: (ctx) => panel(ctx, points, { holeType: "counterbore" }),
  countersink: (ctx) => panel(ctx, points, { holeType: "countersink" }),
  through: (ctx) => panel(ctx, points, { end: "through" }),
  threaded: (ctx) => panel(ctx, points, { threaded: true, size: "M6" }),
};
