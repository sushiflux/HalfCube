// A body an earlier step ended (the engine's body_ended: refs are the body, then the step) takes away everything that stands on it. Every function
// dialog says so at the field that holds it, the way the combine dialog does: that field is lost, and the message line says once which step took the
// body out ("entfernt durch", "verbraucht von"). A body that is not chosen anywhere leaves the dialog as it was. Static markup of the real panels over
// made-up states; the engine's side is covered by its own tests.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { ChamferCommand, ChamferState, SetState as ChamferSet } from "../../../app/src/steps/chamfer/command.ts";
import { ChamferPanel } from "../../../app/src/steps/chamfer/Dialog.tsx";
import { defaultSetForm as chamferForm } from "../../../app/src/steps/chamfer/form.ts";
import { endedBodyReserve, endedBodyWords } from "../../../app/src/steps/common/ended-body.ts";
import type { ChainRef } from "../../../app/src/steps/common/chain-pick.ts";
import { endedBodyOf, namesEndedBody, namesObjectSteps, namesReferenceSteps, referenceProblemOf } from "../../../app/src/steps/common/reference-problem.ts";
import type { DraftCommand, DraftState } from "../../../app/src/steps/draft/command.ts";
import { DraftPanel } from "../../../app/src/steps/draft/Dialog.tsx";
import { defaultForm as draftForm } from "../../../app/src/steps/draft/form.ts";
import type { FilletCommand, FilletState, SetState as FilletSet } from "../../../app/src/steps/fillet/command.ts";
import { FilletPanel } from "../../../app/src/steps/fillet/Dialog.tsx";
import { defaultSetForm as filletForm } from "../../../app/src/steps/fillet/form.ts";
import type { MirrorCommand, MirrorState } from "../../../app/src/steps/mirror/mirror-command.ts";
import { MirrorPanel } from "../../../app/src/steps/mirror/MirrorPanel.tsx";
import type { AlignCommand, AlignState } from "../../../app/src/steps/align/command.ts";
import { AlignPanel } from "../../../app/src/steps/align/Dialog.tsx";
import type { MoveCommand, MoveState } from "../../../app/src/steps/move/command.ts";
import { MovePanel } from "../../../app/src/steps/move/Dialog.tsx";
import { defaultForm as moveForm } from "../../../app/src/steps/move/form.ts";
import type { OffsetFaceCommand, OffsetFaceState } from "../../../app/src/steps/offsetFace/command.ts";
import { OffsetFacePanel } from "../../../app/src/steps/offsetFace/Dialog.tsx";
import { defaultForm as offsetForm } from "../../../app/src/steps/offsetFace/form.ts";
import { PatternPanel } from "../../../app/src/steps/pattern/PatternPanel.tsx";
import type { PatternCommand, PatternState } from "../../../app/src/steps/pattern/pattern-command.ts";
import { formOf as patternFormOf } from "../../../app/src/steps/pattern/pattern-form.ts";
import type { ReplaceFaceCommand, ReplaceFaceState } from "../../../app/src/steps/replaceFace/command.ts";
import { ReplaceFacePanel } from "../../../app/src/steps/replaceFace/Dialog.tsx";
import type { RevolveCommand, RevolveState } from "../../../app/src/steps/revolve/revolve-command.ts";
import { defaultForm as revolveForm } from "../../../app/src/steps/revolve/revolve-form.ts";
import { RevolvePanel } from "../../../app/src/steps/revolve/RevolvePanel.tsx";
import type { SweepCommand, SweepState } from "../../../app/src/steps/sweep/sweep-command.ts";
import { defaultForm as sweepForm } from "../../../app/src/steps/sweep/sweep-form.ts";
import { SweepPanel } from "../../../app/src/steps/sweep/SweepPanel.tsx";
import type { ScaleCommand, ScaleState } from "../../../app/src/steps/scale/command.ts";
import { ScalePanel } from "../../../app/src/steps/scale/Dialog.tsx";
import { defaultForm as scaleForm } from "../../../app/src/steps/scale/form.ts";
import type { ShellCommand, ShellState } from "../../../app/src/steps/shell/command.ts";
import { ShellPanel } from "../../../app/src/steps/shell/Dialog.tsx";
import { defaultForm as shellForm } from "../../../app/src/steps/shell/form.ts";
import type { SplitBodyCommand, SplitBodyState } from "../../../app/src/steps/splitBody/Dialog.tsx";
import { SplitBodyPanel } from "../../../app/src/steps/splitBody/Dialog.tsx";
import { SplitFacePanel, type SplitFaceCommand, type SplitFaceState } from "../../../app/src/steps/splitFace/Dialog.tsx";
import { SplitSilhouettePanel, type SplitSilhouetteCommand, type SplitSilhouetteState } from "../../../app/src/steps/splitSilhouette/Dialog.tsx";
import type { WallCommand, WallState } from "../../../app/src/steps/wall-common/command.ts";
import { WallPanel } from "../../../app/src/steps/wall-common/Dialog.tsx";
import { defaultForm as wallForm } from "../../../app/src/steps/wall-common/form.ts";
import type { ThickenCommand, ThickenState } from "../../../app/src/steps/thicken/command.ts";
import { ThickenPanel } from "../../../app/src/steps/thicken/Dialog.tsx";
import { defaultForm as thickenForm } from "../../../app/src/steps/thicken/form.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";

const { t } = makeState("de");
const noop = <T,>(): T => new Proxy({}, { get: (_t, name) => (name === "hasErrors" ? () => false : () => undefined) }) as unknown as T;

/** The box sample: b1 (f2) and b2 (f10), plus a remove f20 and a combine f21 that could have ended either. */
const sample = KIND_SAMPLES.box();
const doc: HalfCubeDocument = {
  ...sample,
  timeline: [
    ...sample.timeline,
    { id: "f20", type: "remove", name: "Entfernen1", component: "root", bodies: ["b2"] },
    { id: "f21", type: "combine", name: "Kombinieren1", component: "root", target: "b1", tools: ["b2"], operation: "join", keepTools: false },
  ],
};
const ctx = { settings: doc.settings, decimalComma: true };

const ended = (body: string, step = "f20"): Problem => ({ code: "body_ended", message: "engine text", refs: [body, step] });
const preview = (problem: Problem) => ({ kind: "preview" as const, problem });
const BODY = "Körper2";
const removedText = t("featureDialog.bodyRemoved", { body: BODY, step: "Entfernen1" });
const usedUpText = t("featureDialog.bodyUsedUp", { body: BODY, step: "Kombinieren1" });

const faceOf = (body: string) => ({ body, face: "f2:end" });
const edgeOf = (body: string) => ({ body, edge: "f2:end:l1" });
const bodyFace = (body: string): GeomRef => ({ kind: "bodyFace", face: faceOf(body) });
const unescape = (text: string): string => text.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").replaceAll("&lt;", "<").replaceAll("&gt;", ">");
/** The markup without the invisible copies of the message texts that only hold the room of the message line. */
const visible = (markup: string): string => markup.replace(/<span[^>]*data-reserve="[^"]*"[^>]*><\/span>/g, "");
const count = (markup: string, text: string): number => unescape(visible(markup)).split(text).length - 1;
const lostFields = (markup: string): number => markup.split('data-lost-kind="lost"').length - 1;
const lineOf = (markup: string): { tag: string; text: string } => {
  const m = /<p ([^>]*data-testid="[\w-]+-hint"[^>]*)>([^<]*)<\/p>/.exec(markup);
  return { tag: m?.[1] ?? "", text: unescape(m?.[2] ?? "") };
};
const reserved = (markup: string): string[] => [...markup.matchAll(/data-reserve="([^"]*)"/g)].map((m) => unescape(m[1]!));

/** The three marks of "the field is lost, once": the field, the sentence in the message line as a lost one, and nowhere else in the dialog. */
function lostOnce(markup: string, sentence: string, fields = 1): true {
  expect(lostFields(markup)).toBe(fields);
  const line = lineOf(markup);
  expect(line.tag).toContain('data-source="lost"');
  expect(line.text).toBe(sentence);
  expect(count(markup, sentence)).toBe(1);
  // The room of the line holds both sentences with names as long as real ones, so nothing moves when one comes.
  for (const text of endedBodyReserve(t)) expect(reserved(markup)).toContain(text);
  return true;
}
/** Nothing of the dialog says anything about the ended body. */
function untouched(markup: string): true {
  expect(lostFields(markup)).toBe(0);
  expect(lineOf(markup).tag).not.toContain('data-source="lost"');
  expect(count(markup, removedText)).toBe(0);
  expect(count(markup, usedUpText)).toBe(0);
  return true;
}

describe("the shared reading of body_ended", () => {
  beforeAll(() => i18n.setLanguage("de"));

  it("reads the body and the step, and nothing of any other problem or of a problem without both", () => {
    expect(endedBodyOf(ended("b2", "f20"))).toEqual({ body: "b2", step: "f20" });
    expect(endedBodyOf({ code: "body_ended", message: "m", refs: ["b2"] } as Problem)).toBeNull();
    expect(endedBodyOf({ code: "upstream_failed", message: "m", refs: ["f2"] } as Problem)).toBeNull();
    expect(endedBodyOf(null)).toBeNull();
    expect(namesEndedBody(ended("b2"), ["b1", "b2"])).toBe(true);
    expect(namesEndedBody(ended("b2"), ["b1"])).toBe(false);
  });

  it("is a lost object when the body is chosen, and a lost reference when the reference stands on it", () => {
    expect(namesObjectSteps(ended("b2"), ["b2"], doc)).toBe(true);
    expect(namesObjectSteps(ended("b2"), ["b1"], doc)).toBe(false);
    const edge: GeomRef = { kind: "bodyEdge", edge: edgeOf("b2") };
    expect(namesReferenceSteps(ended("b2"), [null, edge], doc)).toBe(true);
    expect(namesReferenceSteps(ended("b1"), [edge], doc)).toBe(false);
    // A reference to a sketch or the origin stands on no body.
    expect(namesReferenceSteps(ended("b2"), [{ kind: "originPlane", plane: "xy" }, { kind: "sketchCurve", sketch: "f1", curve: "l1" }], doc)).toBe(false);
  });

  it("is lost for a field on the body, and never taken for one that does not fit", () => {
    expect(referenceProblemOf(ended("b2"), undefined, ["b2"])).toBe("lost");
    expect(referenceProblemOf(ended("b2"), undefined, ["b1"])).toBeNull();
    expect(referenceProblemOf(ended("b2"))).toBeNull();
    expect(referenceProblemOf({ code: "reference_unsuitable", refs: ["b2"] }, undefined, ["b2"])).toBe("unsuitable");
  });

  it("says removed by a remove step and used up by any other, in the names of the dialog, never by an id", () => {
    expect(endedBodyWords(t, doc, ended("b2", "f20"))).toBe(removedText);
    expect(endedBodyWords(t, doc, ended("b2", "f21"))).toBe(usedUpText);
    expect(removedText).toContain("entfernt");
    expect(usedUpText).toContain("verbraucht");
    expect(endedBodyWords(t, doc, ended("b2", "f20"))).not.toMatch(/\bb2\b|\bf20\b/);
    expect(endedBodyWords(t, doc, { code: "upstream_failed", message: "m", refs: ["f2"] } as Problem)).toBeNull();
    expect(endedBodyWords(t, doc, null)).toBeNull();
    for (const language of ["de", "en"] as const) {
      const say = makeState(language).t;
      expect(endedBodyReserve(say)).toHaveLength(2);
      for (const text of endedBodyReserve(say)) expect(text).not.toMatch(/\{\w+\}/);
    }
  });
});

describe("each dialog says an ended body at the field that holds it, once", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  const render = <P,>(component: (props: P) => unknown, props: P): string => renderToStaticMarkup(createElement(component as never, props as never));

  describe("scale", () => {
    const base: ScaleState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Skalieren1",
      bodies: ["b2"],
      point: { kind: "originPoint" },
      scaleMode: "uniform",
      form: scaleForm(ctx),
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
    const html = (state: ScaleState) => render(ScalePanel, { command: noop<ScaleCommand>(), state, doc });

    it("the chosen bodies", () => {
      expect(lostOnce(html({ ...base, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(html({ ...base, failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(untouched(html({ ...base, bodies: ["b1"], failure: preview(ended("b2")) }))).toBe(true);
    });

    it("the reference point on the ended body, when the bodies are others", () => {
      const point: GeomRef = { kind: "bodyVertex", vertex: { body: "b2", vertex: "f2:end:p1" } };
      expect(lostOnce(html({ ...base, bodies: ["b1"], point, failure: preview(ended("b2")) }), removedText)).toBe(true);
    });
  });

  describe("draft", () => {
    const base: DraftState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Formschräge1",
      faces: [faceOf("b2")],
      neutral: { kind: "originPlane", plane: "xy" },
      pull: null,
      twoSided: false,
      flip: false,
      form: draftForm(ctx),
      target: "faces",
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
    const html = (state: DraftState) => render(DraftPanel, { command: noop<DraftCommand>(), state, doc });

    it("the faces, the neutral plane and the pull direction each by the body they stand on", () => {
      expect(lostOnce(html({ ...base, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(html({ ...base, faces: [faceOf("b1")], neutral: bodyFace("b2"), failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(lostOnce(html({ ...base, faces: [faceOf("b1")], pull: bodyFace("b2"), failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(untouched(html({ ...base, faces: [faceOf("b1")], failure: preview(ended("b2")) }))).toBe(true);
    });
  });

  describe("fillet and chamfer", () => {
    const fillet = (key: number, body: string): FilletSet => ({ key, edges: [edgeOf(body)], mode: "constant", form: filletForm(ctx), errors: {} });
    const filletBase: FilletState = { phase: "dialog", mode: "create", featureId: "f30", name: "Abrunden1", sets: [fillet(1, "b2")], active: 0, touched: false, baseReady: true, invalid: null, pending: false, confirming: false, failure: null };
    const filletHtml = (state: FilletState) => render(FilletPanel, { command: noop<FilletCommand>(), state, doc });
    const chamfer = (key: number, body: string): ChamferSet => ({ key, edges: [edgeOf(body)], kind: "equal", flip: false, form: chamferForm(ctx), errors: {} });
    const chamferBase: ChamferState = { phase: "dialog", mode: "create", featureId: "f30", name: "Fase1", sets: [chamfer(1, "b2")], active: 0, touched: false, baseReady: true, invalid: null, pending: false, confirming: false, failure: null };
    const chamferHtml = (state: ChamferState) => render(ChamferPanel, { command: noop<ChamferCommand>(), state, doc });

    it("the edges of the ended body", () => {
      expect(lostOnce(filletHtml({ ...filletBase, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(chamferHtml({ ...chamferBase, failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(untouched(filletHtml({ ...filletBase, sets: [fillet(1, "b1")], failure: preview(ended("b2")) }))).toBe(true);
      expect(untouched(chamferHtml({ ...chamferBase, sets: [chamfer(1, "b1")], failure: preview(ended("b2")) }))).toBe(true);
    });

    it("only the set whose edges stand on it, when there are several sets", () => {
      expect(lostOnce(filletHtml({ ...filletBase, sets: [fillet(1, "b1"), fillet(2, "b2")], failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(chamferHtml({ ...chamferBase, sets: [chamfer(1, "b2"), chamfer(2, "b1")], failure: preview(ended("b2")) }), removedText)).toBe(true);
    });
  });

  describe("shell", () => {
    const base: ShellState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Wandstärke1",
      body: "b2",
      openFaces: [faceOf("b2")],
      form: shellForm(ctx),
      side: "inside",
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
    const html = (state: ShellState) => render(ShellPanel, { command: noop<ShellCommand>(), state, doc });

    it("the open faces of the ended body", () => {
      expect(lostOnce(html({ ...base, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(untouched(html({ ...base, body: "b1", openFaces: [faceOf("b1")], failure: preview(ended("b2")) }))).toBe(true);
    });

    it("the body itself when no face is chosen: the line says it as a problem, and the body field is marked instead of showing only its placeholder", () => {
      const markup = html({ ...base, openFaces: [], failure: preview(ended("b2")) });
      expect(lostFields(markup)).toBe(0);
      const line = lineOf(markup);
      expect(line.text).toBe(removedText);
      expect(line.tag).toContain('data-invalid="true"');
      expect(count(markup, removedText)).toBe(1);
      expect(markup).toMatch(/data-testid="shell-body"[^>]*aria-invalid="true"|aria-invalid="true"[^>]*data-testid="shell-body"/);
      for (const text of endedBodyReserve(t)) expect(reserved(markup)).toContain(text);
    });
  });

  describe("thicken and offset face", () => {
    const thickenBase: ThickenState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Verdicken1",
      faces: [faceOf("b2")],
      form: thickenForm(ctx),
      side: "outside",
      operation: "newBody",
      targets: [],
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
    const offsetBase: OffsetFaceState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Versatz1",
      tool: "offsetFace",
      faces: [faceOf("b2")],
      form: offsetForm(ctx),
      error: null,
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
      distanceMm: null,
    };

    it("the faces of the ended body", () => {
      expect(lostOnce(render(ThickenPanel, { command: noop<ThickenCommand>(), state: { ...thickenBase, failure: preview(ended("b2")) }, doc }), removedText)).toBe(true);
      expect(lostOnce(render(OffsetFacePanel, { command: noop<OffsetFaceCommand>(), state: { ...offsetBase, failure: preview(ended("b2", "f21")) }, doc }), usedUpText)).toBe(true);
      expect(untouched(render(ThickenPanel, { command: noop<ThickenCommand>(), state: { ...thickenBase, faces: [faceOf("b1")], failure: preview(ended("b2")) }, doc }))).toBe(true);
      expect(untouched(render(OffsetFacePanel, { command: noop<OffsetFaceCommand>(), state: { ...offsetBase, faces: [faceOf("b1")], failure: preview(ended("b2")) }, doc }))).toBe(true);
    });
  });

  describe("replace face", () => {
    const base: ReplaceFaceState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Fläche ersetzen1",
      faces: [faceOf("b2")],
      target: bodyFace("b1"),
      aim: "faces",
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
    const html = (state: ReplaceFaceState) => render(ReplaceFacePanel, { command: noop<ReplaceFaceCommand>(), state, doc });

    it("the faces, and the target face by the body it stands on", () => {
      expect(lostOnce(html({ ...base, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(html({ ...base, faces: [faceOf("b1")], target: bodyFace("b2"), failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(untouched(html({ ...base, faces: [faceOf("b1")], failure: preview(ended("b2")) }))).toBe(true);
    });
  });

  describe("split body, split face and split silhouette", () => {
    const common = { phase: "dialog" as const, mode: "create" as const, featureId: "f30", name: "Teilen1", pieces: 2, invalid: null, pending: false, confirming: false, failure: null };
    const body = (draft: Partial<NonNullable<SplitBodyState["draft"]>>, problem: Problem): SplitBodyState => ({
      ...common,
      draft: { body: "b1", tools: [{ kind: "plane", plane: { kind: "originPlane", plane: "xy" } }], extendTool: false, toolKind: "surface", ...draft },
      active: "body",
      failure: preview(problem),
    });
    const face = (draft: Partial<NonNullable<SplitFaceState["draft"]>>, problem: Problem): SplitFaceState => ({
      ...common,
      draft: { faces: [faceOf("b1")], toolKind: "surface", surface: { kind: "plane", plane: { kind: "originPlane", plane: "xy" } }, curves: null, project: "normal", direction: null, ...draft },
      active: "faces",
      failure: preview(problem),
    });
    const silhouette = (draft: Partial<NonNullable<SplitSilhouetteState["draft"]>>, problem: Problem): SplitSilhouetteState => ({
      ...common,
      draft: { scope: "faces", faces: [faceOf("b1")], body: null, direction: { kind: "originPlane", plane: "xy" }, ...draft },
      active: "target",
      failure: preview(problem),
    });
    const bodyHtml = (state: SplitBodyState) => render(SplitBodyPanel, { command: noop<SplitBodyCommand>(), state, doc });
    const faceHtml = (state: SplitFaceState) => render(SplitFacePanel, { command: noop<SplitFaceCommand>(), state, doc });
    const silhouetteHtml = (state: SplitSilhouetteState) => render(SplitSilhouettePanel, { command: noop<SplitSilhouetteCommand>(), state, doc });

    it("split body: the body, and a body used as the tool", () => {
      expect(lostOnce(bodyHtml(body({ body: "b2" }, ended("b2"))), removedText)).toBe(true);
      expect(lostOnce(bodyHtml(body({ tools: [{ kind: "body", body: "b2" }], toolKind: "body" }, ended("b2", "f21"))), usedUpText)).toBe(true);
      expect(untouched(bodyHtml(body({}, ended("b2"))))).toBe(true);
    });

    it("split face: the faces, and a face used as the tool", () => {
      expect(lostOnce(faceHtml(face({ faces: [faceOf("b2")] }, ended("b2"))), removedText)).toBe(true);
      expect(lostOnce(faceHtml(face({ surface: { kind: "face", face: faceOf("b2") } }, ended("b2"))), removedText)).toBe(true);
      expect(untouched(faceHtml(face({}, ended("b2"))))).toBe(true);
    });

    it("split silhouette: the faces, the body, and a direction on the body", () => {
      expect(lostOnce(silhouetteHtml(silhouette({ faces: [faceOf("b2")] }, ended("b2"))), removedText)).toBe(true);
      expect(lostOnce(silhouetteHtml(silhouette({ scope: "body", faces: [], body: "b2" }, ended("b2"))), removedText)).toBe(true);
      expect(lostOnce(silhouetteHtml(silhouette({ direction: bodyFace("b2") }, ended("b2"))), removedText)).toBe(true);
      expect(untouched(silhouetteHtml(silhouette({}, ended("b2"))))).toBe(true);
    });
  });

  describe("mirror and pattern", () => {
    const mirrorIdle = { phase: "dialog" as const, mode: "create" as const, featureId: null, name: null, pending: false, confirming: false, invalid: null };
    const mirror = (over: Partial<MirrorState>): MirrorState =>
      ({ ...mirrorIdle, source: "bodies", objects: ["b2"], plane: { kind: "originPlane", plane: "yz" }, operation: "newBody", targets: [], failure: null, ...over });
    const mirrorHtml = (state: MirrorState) => render(MirrorPanel, { command: noop<MirrorCommand>(), state, doc, objectTexts: [BODY] });
    const patternBase: PatternState = {
      phase: "dialog",
      mode: "create",
      featureId: null,
      name: null,
      source: "bodies",
      objects: ["b2"],
      layout: "rectangular",
      direction1: { kind: "originAxis", axis: "x" },
      direction2: null,
      axis: null,
      path: [],
      orientation: "identical",
      distribution: "spacing",
      form: patternFormOf({ count1: { value: 3 }, count2: { value: 2 }, spacing1: { value: 20, unit: "mm" }, spacing2: { value: 20, unit: "mm" }, sizeStart: { value: 100 }, sizeEnd: { value: 100 }, spacingEnd: null, radiusStart: null, radiusEnd: null }, ctx),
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
    };
    const patternHtml = (state: PatternState) => render(PatternPanel, { command: noop<PatternCommand>(), state, doc, objectTexts: [BODY] });

    it("mirror: the objects, and a plane on the ended body", () => {
      expect(lostOnce(mirrorHtml(mirror({ failure: preview(ended("b2")) })), removedText)).toBe(true);
      expect(lostOnce(mirrorHtml(mirror({ objects: ["b1"], plane: bodyFace("b2"), failure: preview(ended("b2", "f21")) })), usedUpText)).toBe(true);
      expect(untouched(mirrorHtml(mirror({ objects: ["b1"], failure: preview(ended("b2")) })))).toBe(true);
    });

    it("pattern: the objects, and a direction on the ended body", () => {
      expect(lostOnce(patternHtml({ ...patternBase, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(patternHtml({ ...patternBase, objects: ["b1"], direction1: { kind: "bodyEdge", edge: edgeOf("b2") }, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(untouched(patternHtml({ ...patternBase, objects: ["b1"], failure: preview(ended("b2")) }))).toBe(true);
    });
  });

  describe("rib and web", () => {
    const wall = (over: Partial<WallState>): WallState => ({
      phase: "dialog",
      mode: "create",
      featureId: null,
      name: null,
      pending: false,
      confirming: false,
      invalid: null,
      curves: [{ kind: "sketchCurve", sketch: "f1", curve: "l1" }],
      body: "b1",
      side: "symmetric",
      direction: "normal",
      form: wallForm(ctx),
      errors: [],
      touched: false,
      failure: null,
      ...over,
    });
    const wallHtml = (state: WallState) => render(WallPanel, { type: "rib", command: noop<WallCommand>(), state, doc });

    it("the curves that are edges of the ended body are lost", () => {
      expect(lostOnce(wallHtml(wall({ curves: [{ kind: "bodyEdge", edge: edgeOf("b2") }], failure: preview(ended("b2")) })), removedText)).toBe(true);
      expect(untouched(wallHtml(wall({ failure: preview(ended("b2")) })))).toBe(true);
    });

    it("the body to join is said in the message line as a problem, once", () => {
      const markup = wallHtml(wall({ body: "b2", failure: preview(ended("b2", "f21")) }));
      expect(count(markup, usedUpText)).toBe(1);
      expect(lineOf(markup).text).toBe(usedUpText);
      expect(lostFields(markup)).toBe(0);
    });
  });

  describe("move and align", () => {
    const point = (body: string): GeomRef => ({ kind: "bodyVertex", vertex: { body, vertex: "f2:end:p1" } });
    const moveBase: MoveState = {
      phase: "dialog",
      mode: "create",
      featureId: "f30",
      name: "Verschieben1",
      objects: ["b2"],
      copy: false,
      kind: "translate",
      form: moveForm(ctx),
      axis: null,
      from: null,
      to: null,
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0],
      active: null,
      errors: [],
      touched: false,
      invalid: null,
      pending: false,
      confirming: false,
      failure: null,
    };
    const moveHtml = (state: MoveState) => render(MovePanel, { command: noop<MoveCommand>(), state, doc, objectTexts: [BODY] });
    const alignBase: AlignState = { phase: "dialog", mode: "create", featureId: "f30", name: "Ausrichten1", objects: ["b2"], copy: false, from: bodyFace("b1"), to: bodyFace("b1"), flip: false, active: null, invalid: null, pending: false, confirming: false, failure: null };
    const alignHtml = (state: AlignState) => render(AlignPanel, { command: noop<AlignCommand>(), state, doc, objectTexts: [BODY] });

    it("move: the chosen bodies", () => {
      expect(lostOnce(moveHtml({ ...moveBase, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(moveHtml({ ...moveBase, failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(untouched(moveHtml({ ...moveBase, objects: ["b1"], failure: preview(ended("b2")) }))).toBe(true);
    });

    it("move: the axis of a turn and the points of a point-to-point move, each by the body they stand on", () => {
      const turn: MoveState = { ...moveBase, objects: ["b1"], kind: "rotate", axis: { kind: "bodyEdge", edge: edgeOf("b2") } };
      expect(lostOnce(moveHtml({ ...turn, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(untouched(moveHtml({ ...turn, axis: { kind: "bodyEdge", edge: edgeOf("b1") }, failure: preview(ended("b2")) }))).toBe(true);
      const between: MoveState = { ...moveBase, objects: ["b1"], kind: "pointToPoint", from: point("b1"), to: point("b2") };
      expect(lostOnce(moveHtml({ ...between, failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(lostOnce(moveHtml({ ...between, from: point("b2"), to: point("b2"), failure: preview(ended("b2")) }), removedText, 2)).toBe(true);
    });

    it("align: the chosen bodies, and the references by the body they stand on", () => {
      expect(lostOnce(alignHtml({ ...alignBase, failure: preview(ended("b2")) }), removedText)).toBe(true);
      expect(lostOnce(alignHtml({ ...alignBase, objects: ["b1"], to: bodyFace("b2"), failure: preview(ended("b2", "f21")) }), usedUpText)).toBe(true);
      expect(lostOnce(alignHtml({ ...alignBase, objects: ["b1"], from: bodyFace("b2"), to: bodyFace("b2"), failure: preview(ended("b2")) }), removedText, 2)).toBe(true);
      expect(untouched(alignHtml({ ...alignBase, objects: ["b1"], failure: preview(ended("b2")) }))).toBe(true);
    });
  });

  describe("revolve and sweep", () => {
    const idle = { phase: "dialog" as const, mode: "create" as const, featureId: null, name: null, pending: false, confirming: false, invalid: null };
    const region = { sketch: "f1", region: "l1,l2,l3,l4" };
    const texts = ["Fläche 1 · Skizze1"];

    it("revolve: an axis that is an edge of the ended body", () => {
      const state = (axis: GeomRef): RevolveState => ({ ...idle, failure: preview(ended("b2")), profiles: [region], axis, form: revolveForm(ctx), operation: "newBody", targets: [], errors: [], touched: false });
      const html = (axis: GeomRef) => render(RevolvePanel, { command: noop<RevolveCommand>(), state: state(axis), doc, profileTexts: texts });
      expect(lostOnce(html({ kind: "bodyEdge", edge: edgeOf("b2") }), removedText)).toBe(true);
      expect(untouched(html({ kind: "originAxis", axis: "x" }))).toBe(true);
    });

    it("sweep: a path that is an edge of the ended body", () => {
      const state = (path: ChainRef): SweepState => ({ ...idle, failure: preview(ended("b2", "f21")), profiles: [region], path: [path], orientation: "frenet", form: sweepForm(ctx), operation: "newBody", targets: [], errors: [], touched: false });
      const html = (path: ChainRef) => render(SweepPanel, { command: noop<SweepCommand>(), state: state(path), doc, profileTexts: texts });
      expect(lostOnce(html({ kind: "bodyEdge", edge: edgeOf("b2") }), usedUpText)).toBe(true);
      expect(untouched(html({ kind: "sketchCurve", sketch: "f1", curve: "l1" }))).toBe(true);
    });
  });
});
