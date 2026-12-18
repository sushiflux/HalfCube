// The other function dialogs of the gallery: emboss, loft, mirror, revolve, sweep, thicken, rib, web, the four primitives and the pipe.
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { PlaneRef } from "../../document/types.ts";
import { defaultForm as embossForm } from "../../steps/emboss/form.ts";
import type { EmbossCommand, EmbossState } from "../../steps/emboss/command.ts";
import { EmbossPanel } from "../../steps/emboss/Dialog.tsx";
import type { LoftCommand, LoftState } from "../../steps/loft/loft-command.ts";
import { LoftPanel } from "../../steps/loft/LoftPanel.tsx";
import type { MirrorCommand, MirrorState } from "../../steps/mirror/mirror-command.ts";
import { MirrorPanel } from "../../steps/mirror/MirrorPanel.tsx";
import type { PipeCommand, PipeState } from "../../steps/pipe/pipe-command.ts";
import { PipePanel } from "../../steps/pipe/PipeDialog.tsx";
import { readForm as pipeRead, startForm as pipeStart, type PipeForm } from "../../steps/pipe/pipe-form.ts";
import type { PrimitiveCommand, PrimitiveState } from "../../steps/primitive-common/command.ts";
import { PrimitivePanel } from "../../steps/primitive-common/Dialog.tsx";
import { defaultForm as primitiveForm } from "../../steps/primitive-common/form.ts";
import { PRIMITIVES, type PrimitiveType } from "../../steps/primitive-common/spec.ts";
import { defaultForm as revolveForm } from "../../steps/revolve/revolve-form.ts";
import type { RevolveCommand, RevolveState } from "../../steps/revolve/revolve-command.ts";
import { RevolvePanel } from "../../steps/revolve/RevolvePanel.tsx";
import { defaultForm as sweepForm } from "../../steps/sweep/sweep-form.ts";
import type { SweepCommand, SweepState } from "../../steps/sweep/sweep-command.ts";
import { SweepPanel } from "../../steps/sweep/SweepPanel.tsx";
import { defaultForm as thickenForm } from "../../steps/thicken/form.ts";
import type { ThickenCommand, ThickenState } from "../../steps/thicken/command.ts";
import { ThickenPanel } from "../../steps/thicken/Dialog.tsx";
import type { WallCommand, WallState } from "../../steps/wall-common/command.ts";
import { WallPanel } from "../../steps/wall-common/Dialog.tsx";
import { defaultForm as wallForm } from "../../steps/wall-common/form.ts";
import type { WallType } from "../../steps/wall-common/spec.ts";
import { noopCommand, type GalleryContext, type GalleryVariants } from "./registry.tsx";

const XY: PlaneRef = { kind: "originPlane", plane: "xy" };
const profile = { sketch: "f3", region: "l1,l2,l3,l4" };
const curve = { kind: "sketchCurve" as const, sketch: "f1", curve: "l1" };
const comma = (ctx: GalleryContext) => usesDecimalComma(ctx.language);
const fmt = (ctx: GalleryContext) => ({ settings: ctx.doc.settings, decimalComma: comma(ctx) });
/** A refused preview whose problem is the reference of one field (the states "reference lost" and "ambiguous" of the pick fields). */
const refused = (code: string, extra: { refs?: string[]; field?: string } = {}) => ({
  kind: "preview" as const,
  problem: { code, message: code, ...(extra.refs ? { refs: extra.refs } : {}), ...(extra.field ? { reference: { step: "f4", field: extra.field, kind: "face", body: "b1", name: "f2:end" } } : {}) },
});
const idle = { phase: "dialog" as const, mode: "create" as const, featureId: null, name: null, pending: false, confirming: false, failure: null, invalid: null };

export const embossVariants: GalleryVariants = {
  emboss: (ctx) => {
    const state: EmbossState = { ...idle, profiles: [profile], faces: [{ body: "b1", face: "f2:end" }], form: embossForm(fmt(ctx)), embossMode: "emboss", direction: null, error: null, touched: false };
    return <EmbossPanel command={noopCommand<EmbossCommand>()} state={state} doc={ctx.doc} profileTexts={["Fläche 1 · Skizze2"]} />;
  },
  lostFaces: (ctx) => {
    const state: EmbossState = { ...idle, failure: refused("reference_ambiguous", { field: "faces[0]" }) as never, profiles: [profile], faces: [{ body: "b1", face: "f2:end" }], form: embossForm(fmt(ctx)), embossMode: "emboss", direction: null, error: null, touched: false };
    return <EmbossPanel command={noopCommand<EmbossCommand>()} state={state} doc={ctx.doc} profileTexts={["Fläche 1 · Skizze2"]} />;
  },
};

export const loftVariants: GalleryVariants = {
  none: (ctx) => {
    const state: LoftState = {
      ...idle,
      sections: [{ profile }, { profile: { sketch: "f1", region: "l1,l2,l3,l4" } }],
      ruled: false,
      closed: false,
      guide: "none",
      rails: [[]],
      activeRail: 0,
      centreLine: [],
      operation: "newBody",
      targets: [],
    };
    return <LoftPanel command={noopCommand<LoftCommand>()} state={state} doc={ctx.doc} sectionTexts={["1 · Fläche 1 · Skizze2", "2 · Fläche 1 · Skizze1"]} startTexts={[]} />;
  },
  rails: (ctx) => {
    const state: LoftState = {
      ...idle,
      sections: [{ profile }, { profile: { sketch: "f1", region: "l1,l2,l3,l4" } }],
      ruled: false,
      closed: false,
      guide: "rails",
      rails: [[curve], []],
      activeRail: 1,
      centreLine: [],
      operation: "newBody",
      targets: [],
    };
    return <LoftPanel command={noopCommand<LoftCommand>()} state={state} doc={ctx.doc} sectionTexts={["1 · Fläche 1 · Skizze2", "2 · Fläche 1 · Skizze1"]} startTexts={[]} />;
  },
};

export const mirrorVariants: GalleryVariants = {
  lostObjects: (ctx) => {
    const state: MirrorState = { ...idle, failure: refused("upstream_failed", { refs: ["b1"] }) as never, source: "bodies", objects: ["b1"], plane: { kind: "originPlane", plane: "yz" }, operation: "newBody", targets: [] };
    return <MirrorPanel command={noopCommand<MirrorCommand>()} state={state} doc={ctx.doc} objectTexts={["Körper1"]} />;
  },
  bodies: (ctx) => {
    const state: MirrorState = { ...idle, source: "bodies", objects: ["b1"], plane: { kind: "originPlane", plane: "yz" }, operation: "newBody", targets: [] };
    return <MirrorPanel command={noopCommand<MirrorCommand>()} state={state} doc={ctx.doc} objectTexts={["Körper1"]} />;
  },
  join: (ctx) => {
    const state: MirrorState = { ...idle, source: "bodies", objects: ["b1"], plane: null, operation: "join", targets: ["b2"] };
    return <MirrorPanel command={noopCommand<MirrorCommand>()} state={state} doc={ctx.doc} objectTexts={["Körper1"]} />;
  },
};

const revolve = (extent: RevolveState["form"]["extent"]) => (ctx: GalleryContext) => {
  const state: RevolveState = { ...idle, profiles: [profile], axis: { kind: "originAxis", axis: "z" }, form: { ...revolveForm(fmt(ctx)), extent }, operation: "newBody", targets: [], errors: [], touched: false };
  return <RevolvePanel command={noopCommand<RevolveCommand>()} state={state} doc={ctx.doc} profileTexts={["Fläche 1 · Skizze2"]} />;
};
const revolveLost = (code: string) => (ctx: GalleryContext) => {
  const state: RevolveState = { ...idle, failure: refused(code) as never, profiles: [profile], axis: { kind: "originAxis", axis: "z" }, form: { ...revolveForm(fmt(ctx)), extent: "angle" }, operation: "newBody", targets: [], errors: [], touched: false };
  return <RevolvePanel command={noopCommand<RevolveCommand>()} state={state} doc={ctx.doc} profileTexts={["Fläche 1 · Skizze2"]} />;
};
export const revolveVariants: GalleryVariants = { angle: revolve("angle"), fullTurn: revolve("full"), twoSides: revolve("twoSides"), lostProfile: revolveLost("profile_not_found"), lostAxis: revolveLost("reference_lost"), ambiguousAxis: revolveLost("reference_ambiguous") };

const sweep = (orientation: SweepState["orientation"]) => (ctx: GalleryContext) => {
  const state: SweepState = { ...idle, profiles: [profile], path: [curve], orientation, form: sweepForm(fmt(ctx)), operation: "newBody", targets: [], errors: [], touched: false };
  return <SweepPanel command={noopCommand<SweepCommand>()} state={state} doc={ctx.doc} profileTexts={["Fläche 1 · Skizze2"]} />;
};
const sweepLost = (code: string) => (ctx: GalleryContext) => {
  const state: SweepState = { ...idle, failure: refused(code) as never, profiles: [profile], path: [curve], orientation: "frenet", form: sweepForm(fmt(ctx)), operation: "newBody", targets: [], errors: [], touched: false };
  return <SweepPanel command={noopCommand<SweepCommand>()} state={state} doc={ctx.doc} profileTexts={["Fläche 1 · Skizze2"]} />;
};
export const sweepVariants: GalleryVariants = { path: sweep("frenet"), fixed: sweep("fixed"), lostPath: sweepLost("reference_lost"), lostProfile: sweepLost("profile_not_found") };

export const thickenVariants: GalleryVariants = {
  lostFaces: (ctx) => {
    const state: ThickenState = { ...idle, failure: refused("reference_ambiguous") as never, faces: [{ body: "b1", face: "f2:end" }], form: thickenForm(fmt(ctx)), side: "outside", operation: "newBody", targets: [], error: null, touched: false };
    return <ThickenPanel command={noopCommand<ThickenCommand>()} state={state} doc={ctx.doc} />;
  },
  outside: (ctx) => {
    const state: ThickenState = { ...idle, faces: [{ body: "b1", face: "f2:end" }], form: thickenForm(fmt(ctx)), side: "outside", operation: "newBody", targets: [], error: null, touched: false };
    return <ThickenPanel command={noopCommand<ThickenCommand>()} state={state} doc={ctx.doc} />;
  },
};

const wall = (type: WallType, depthOn: boolean) => (ctx: GalleryContext) => {
  const state: WallState = { ...idle, curves: [curve], body: "b1", side: "symmetric", direction: "normal", form: { ...wallForm(fmt(ctx)), depthOn }, errors: [], touched: false };
  return <WallPanel type={type} command={noopCommand<WallCommand>()} state={state} doc={ctx.doc} />;
};
export const ribVariants: GalleryVariants = { rib: wall("rib", false), depth: wall("rib", true) };
export const webVariants: GalleryVariants = { web: wall("web", false), depth: wall("web", true) };

const primitive = (type: PrimitiveType) => (ctx: GalleryContext) => {
  const state: PrimitiveState = { ...idle, plane: XY, form: primitiveForm(PRIMITIVES[type], fmt(ctx)), operation: "newBody", targets: [], errors: [], tubeTooWide: false, touched: false };
  return <PrimitivePanel type={type} command={noopCommand<PrimitiveCommand>()} state={state} doc={ctx.doc} />;
};
const primitiveLost = (type: PrimitiveType) => (ctx: GalleryContext) => {
  const state: PrimitiveState = { ...idle, failure: refused("reference_lost") as never, plane: XY, form: primitiveForm(PRIMITIVES[type], fmt(ctx)), operation: "newBody", targets: [], errors: [], tubeTooWide: false, touched: false };
  return <PrimitivePanel type={type} command={noopCommand<PrimitiveCommand>()} state={state} doc={ctx.doc} />;
};
export const boxVariants: GalleryVariants = { box: primitive("box"), lost: primitiveLost("box") };
export const cylinderVariants: GalleryVariants = { cylinder: primitive("cylinder") };
export const sphereVariants: GalleryVariants = { sphere: primitive("sphere") };
export const torusVariants: GalleryVariants = { torus: primitive("torus") };

const pipe = (hollow: boolean) => (ctx: GalleryContext) => {
  const form: PipeForm = { ...pipeStart(ctx.doc.settings, comma(ctx), [curve]), hollow };
  const state: PipeState = { ...idle, bodyId: null, form, reading: pipeRead(form, { settings: ctx.doc.settings, decimalComma: comma(ctx) }), touched: [] };
  return <PipePanel command={noopCommand<PipeCommand>()} state={state} doc={ctx.doc} />;
};
const pipeLost = (ctx: GalleryContext) => {
  const form: PipeForm = { ...pipeStart(ctx.doc.settings, comma(ctx), [curve]), hollow: false };
  const state: PipeState = { ...idle, failure: refused("reference_lost") as never, bodyId: null, form, reading: pipeRead(form, { settings: ctx.doc.settings, decimalComma: comma(ctx) }), touched: [] };
  return <PipePanel command={noopCommand<PipeCommand>()} state={state} doc={ctx.doc} />;
};
export const pipeVariants: GalleryVariants = { circular: pipe(false), hollow: pipe(true), lost: pipeLost };
