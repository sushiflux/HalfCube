// The coil dialog of the gallery: the four types (which numbers it reads) and a wrong value.
import { usesDecimalComma } from "../../i18n/registry.ts";
import { readForm, startForm, type CoilForm, type CoilType } from "../../steps/coil/coil-form.ts";
import type { CoilCommand, CoilState } from "../../steps/coil/coil-command.ts";
import { CoilPanel } from "../../steps/coil/CoilDialog.tsx";
import { noopCommand, type GalleryContext, type GalleryVariants } from "./registry.tsx";

const XY = { kind: "originPlane", plane: "xy" } as const;

function panel(ctx: GalleryContext, over: Partial<CoilForm>, extra: Partial<CoilState> = {}) {
  const comma = usesDecimalComma(ctx.language);
  const form = { ...startForm(XY, ctx.doc.settings, comma), ...over };
  const reading = readForm(form, { settings: ctx.doc.settings, decimalComma: comma });
  const state: CoilState = { phase: "dialog", mode: "create", featureId: null, name: null, bodyId: null, form, reading, touched: [], invalid: null, pending: false, confirming: false, failure: null, ...extra };
  return <CoilPanel command={noopCommand<CoilCommand>()} state={state} doc={ctx.doc} />;
}

const type = (coilType: CoilType) => (ctx: GalleryContext) => panel(ctx, { coilType });

export const coilVariants: GalleryVariants = {
  revolutionsHeight: type("revolutionsHeight"),
  revolutionsPitch: type("revolutionsPitch"),
  heightPitch: type("heightPitch"),
  spiral: type("spiral"),
  wrong: (ctx) => panel(ctx, { diameter: "x" }, { touched: ["diameter"] }),
  failed: (ctx) =>
    panel(ctx, {}, { failure: { kind: "preview", problem: { code: "reference_unsuitable", message: "plane.face: not a plane", refs: ["b1", "f3:flank+"], reference: { step: "f4", field: "plane.face", kind: "face", body: "b1", name: "f3:flank+" } } } }),
  join: (ctx) => panel(ctx, { operation: "join", targets: ["b1"] }),
};
