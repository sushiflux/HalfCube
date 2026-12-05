// The extrude dialog of the gallery: the states a person reaches by switching the extent, the result and by typing wrong values.
import type { QuantityParse } from "../../document/quantity.ts";
import type { ExtrudeCommand, ExtrudeState } from "../../steps/extrude/extrude-command.ts";
import type { ExtraForm } from "../../steps/extrude/extrude-extras.ts";
import { ExtrudePanel } from "../../steps/extrude/ExtrudePanel.tsx";
import { noopCommand, type GalleryContext, type GalleryVariants } from "./registry.tsx";

const ok = (value: number): QuantityParse => ({ ok: true, value: { value, unit: "mm" } });

const base: ExtrudeState = {
  phase: "dialog",
  mode: "create",
  featureId: null,
  name: null,
  bodyId: null,
  sketchId: "f3",
  profile: { sketchId: "f3", regionId: "l1,l2,l3,l4" },
  face: null,
  operation: "newBody",
  target: null,
  moreTargets: [],
  toObject: null,
  regions: [],
  extraErrors: [],
  facePlane: null,
  invalid: null,
  form: { text: "10", reversed: false, extent: "oneSide" },
  distance: ok(10),
  distanceTouched: false,
  pending: false,
  confirming: false,
  failure: null,
  profileGone: false,
  repicking: false,
};

const extras = (texts: ExtraForm["texts"]): ExtraForm => ({ texts, written: {} });

function panel(state: ExtrudeState, ctx: GalleryContext, more: { regionLabels?: readonly string[]; faceLabel?: string | null } = {}) {
  return <ExtrudePanel command={noopCommand<ExtrudeCommand>()} state={state} profileLabel={state.profile ? "Fläche 1 · Skizze2" : null} doc={ctx.doc} {...more} />;
}

export const extrudeVariants: GalleryVariants = {
  oneSide: (ctx) => panel(base, ctx),
  taper: (ctx) => panel({ ...base, form: { ...base.form, extras: extras({ taper: "5", startOffset: "2" }) } }, ctx),
  taperProblem: (ctx) => panel({ ...base, form: { ...base.form, extras: extras({ taper: "95" }) }, extraErrors: [{ key: "taper", parse: null, range: true }] }, ctx),
  twoSides: (ctx) => panel({ ...base, form: { ...base.form, extent: "twoSides", extras: extras({ distance2: "10", taper: "5", taper2: "3" }) } }, ctx),
  symmetric: (ctx) => panel({ ...base, form: { ...base.form, extent: "symmetric" } }, ctx),
  toObject: (ctx) => panel({ ...base, form: { ...base.form, extent: "toObject" } }, ctx),
  join: (ctx) => panel({ ...base, operation: "join", target: "b1" }, ctx),
  cut: (ctx) => panel({ ...base, operation: "cut", target: "b1", moreTargets: ["b2"] }, ctx),
  regions: (ctx) => panel(base, ctx, { regionLabels: ["Fläche 2 · Skizze2", "Fläche 3 · Skizze2"] }),
  face: (ctx) => panel({ ...base, profile: null, face: { body: "b1", face: "f2:end" } }, ctx, { faceLabel: "Fläche · Körper1" }),
  zero: (ctx) => panel({ ...base, form: { ...base.form, text: "0" }, distance: { ok: false, error: "zero", text: "0" }, distanceTouched: true }, ctx),
};
