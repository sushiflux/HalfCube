// Findings of the QA run, held here: (1) a dialog says each message once (a lost reference at its field, not again in the message
// line) and the revolve dialog tells a lost axis from one that does not lie in the plane of the areas; (2) the texts of reference fields never
// show an internal id ("l25", "c24"), only the names the user sees in the sketch and the browser tree; (3) the pattern dialog counts what a
/// pattern of a pattern copies (all the copies of the first one) before the engine does; (4) a reference that is there but does not fit
// (reference_unsuitable, a face that is not flat where a plane is wanted) is never called lost: the message line says it once, the field
/// stays as it is, in the sweep, pipe, thicken, emboss, mirror, pattern, hole, coil and primitive dialogs alike; (5) a mirror or pattern of
// bodies whose making step failed says so at its objects, not as a lost plane or direction (checked against the real engine, skipped with
// the reason in its name when the build is missing).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { solidsAtLeast } from "../../../app/src/document/kinds/pattern.ts";
import type { CoilCommand, CoilState } from "../../../app/src/steps/coil/coil-command.ts";
import { readForm as coilRead, startForm as coilStart } from "../../../app/src/steps/coil/coil-form.ts";
import { CoilPanel } from "../../../app/src/steps/coil/CoilDialog.tsx";
import { failedProblem, namesObjectSteps, namesReferenceSteps, referenceProblemOf } from "../../../app/src/steps/common/reference-problem.ts";
import type { EmbossCommand, EmbossState } from "../../../app/src/steps/emboss/command.ts";
import { EmbossPanel } from "../../../app/src/steps/emboss/Dialog.tsx";
import { defaultForm as embossForm } from "../../../app/src/steps/emboss/form.ts";
import type { HoleCommand, HoleState } from "../../../app/src/steps/hole/hole-command.ts";
import { readForm as holeRead, startForm as holeStart } from "../../../app/src/steps/hole/hole-form.ts";
import { HolePanel } from "../../../app/src/steps/hole/HoleDialog.tsx";
import type { MirrorCommand, MirrorState } from "../../../app/src/steps/mirror/mirror-command.ts";
import { MirrorPanel } from "../../../app/src/steps/mirror/MirrorPanel.tsx";
import { formOf as patternFormOf } from "../../../app/src/steps/pattern/pattern-form.ts";
import { PatternPanel } from "../../../app/src/steps/pattern/PatternPanel.tsx";
import type { PipeCommand, PipeState } from "../../../app/src/steps/pipe/pipe-command.ts";
import { readForm as pipeRead, startForm as pipeStart } from "../../../app/src/steps/pipe/pipe-form.ts";
import { PipePanel } from "../../../app/src/steps/pipe/PipeDialog.tsx";
import type { PrimitiveCommand, PrimitiveState } from "../../../app/src/steps/primitive-common/command.ts";
import { PrimitivePanel } from "../../../app/src/steps/primitive-common/Dialog.tsx";
import { defaultForm as primitiveForm } from "../../../app/src/steps/primitive-common/form.ts";
import { PRIMITIVES } from "../../../app/src/steps/primitive-common/spec.ts";
import type { ThickenCommand, ThickenState } from "../../../app/src/steps/thicken/command.ts";
import { ThickenPanel } from "../../../app/src/steps/thicken/Dialog.tsx";
import { defaultForm as thickenForm } from "../../../app/src/steps/thicken/form.ts";
import type { Feature, GeomRef, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import { sketchElementName, stepGeomWords } from "../../../app/src/steps/common/geom-words.ts";
import { holePointTexts } from "../../../app/src/steps/hole/HoleDialog.tsx";
import { PatternCommand, type PatternState } from "../../../app/src/steps/pattern/pattern-command.ts";
import { hostOf as patternHost } from "../../../app/src/steps/pattern/pattern-start.ts";
import type { RevolveCommand, RevolveState } from "../../../app/src/steps/revolve/revolve-command.ts";
import { defaultForm as revolveForm } from "../../../app/src/steps/revolve/revolve-form.ts";
import { axisProblemOf } from "../../../app/src/steps/revolve/revolve-messages.ts";
import { RevolvePanel } from "../../../app/src/steps/revolve/RevolvePanel.tsx";
import type { SweepCommand, SweepState } from "../../../app/src/steps/sweep/sweep-command.ts";
import { defaultForm as sweepForm } from "../../../app/src/steps/sweep/sweep-form.ts";
import { SweepPanel } from "../../../app/src/steps/sweep/SweepPanel.tsx";
import type { WallCommand, WallState } from "../../../app/src/steps/wall-common/command.ts";
import { curveText, WallPanel } from "../../../app/src/steps/wall-common/Dialog.tsx";
import { defaultForm as wallForm } from "../../../app/src/steps/wall-common/form.ts";
import { geomRefText } from "../../../app/src/ui/feature-dialog/index.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { okResult, setup } from "../commands/helpers.ts";

const noop = <T,>(): T => new Proxy({}, { get: () => () => undefined }) as unknown as T;
const idle = { phase: "dialog" as const, mode: "create" as const, featureId: null, name: null, pending: false, confirming: false, invalid: null };
const region = { sketch: "f1", region: "l1,l2,l3,l4" };
const ctx = (doc: HalfCubeDocument) => ({ settings: doc.settings, decimalComma: true });
/** The markup without the invisible copies of the message texts that only hold the room of the message line. */
const visible = (markup: string): string => markup.replace(/<span[^>]*data-reserve="[^"]*"[^>]*><\/span>/g, "");
const escape = (text: string): string => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("'", "&#x27;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const count = (markup: string, text: string): number => visible(markup).split(escape(text)).length - 1;
const problem = (code: string, refs: string[]): Problem => ({ code, message: "engine text", refs }) as Problem;

describe("each message once", () => {
  const { t } = makeState("de");
  beforeAll(() => i18n.setLanguage("de"));
  const doc = faceJoinDocument();
  const revolve = (failure: RevolveState["failure"], axis: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } }) => {
    const state: RevolveState = { ...idle, failure, profiles: [region], axis, form: revolveForm(ctx(doc)), operation: "newBody", targets: [], errors: [], touched: false };
    return renderToStaticMarkup(createElement(RevolvePanel, { command: noop<RevolveCommand>(), state, doc, profileTexts: ["Fläche 1 · Skizze1"] }));
  };

  it("revolve: a lost axis is said at its field only; an axis beside or across the plane of the areas gets its own words, once", () => {
    const lost = revolve({ kind: "preview", problem: problem("reference_lost", ["b1", "f2:lateral:p1"]) });
    expect(count(lost, t("steps.revolve.axisLost"))).toBe(1);
    expect(lost).toContain('data-lost-kind="lost"');

    const ambiguous = revolve({ kind: "preview", problem: problem("reference_ambiguous", ["b1", "f2:lateral:p1"]) });
    expect(count(ambiguous, t("steps.revolve.axisAmbiguous"))).toBe(1);
    expect(count(ambiguous, t("steps.revolve.axisLost"))).toBe(0);

    // The engine names the areas' regions when the axis does not lie in their plane (revolve_ops.cpp): the axis is there, nothing is lost.
    const across = revolve({ kind: "preview", problem: problem("reference_unsuitable", [region.region]) }, { kind: "originAxis", axis: "x" });
    expect(count(across, t("steps.revolve.axisNotInPlane"))).toBe(1);
    expect(count(across, t("steps.revolve.axisLost"))).toBe(0);
    expect(across).not.toContain("data-lost-kind");

    // With the reason the engine names (revolve_axis_tilted) the words say how far the axis is turned out of the plane, and the cause needs no refs.
    const turned = revolve({ kind: "preview", problem: { ...problem("reference_unsuitable", []), reason: "revolve_axis_tilted", values: { angle: 12.5 } } }, { kind: "originAxis", axis: "z" });
    expect(count(turned, t("model.problem.reference_unsuitable_revolve_axis_tilted", { angle: "12,5" }))).toBe(1);
    expect(count(turned, t("steps.revolve.axisNotInPlane"))).toBe(0);
    expect(turned).not.toContain("data-lost-kind");

    const crooked = revolve({ kind: "preview", problem: problem("reference_unsuitable", ["b1", "f2:lateral:p1"]) });
    expect(count(crooked, t("steps.revolve.axisUnsuitable"))).toBe(1);
    expect(count(crooked, t("steps.revolve.axisLost"))).toBe(0);
  });

  it("revolve: the cases are told apart by code and by what the engine names", () => {
    const at = (code: string, refs: string[]) => axisProblemOf({ kind: "preview", problem: problem(code, refs) }, [region]);
    expect(at("reference_lost", ["b1", "e"])).toBe("lost");
    expect(at("reference_ambiguous", ["b1", "e"])).toBe("ambiguous");
    expect(at("reference_unsuitable", [region.region])).toBe("notInPlane");
    expect(at("reference_unsuitable", ["b1", "e"])).toBe("unsuitable");
    expect(axisProblemOf({ kind: "preview", problem: { ...problem("reference_unsuitable", []), reason: "revolve_axis_tilted" } }, [region])).toBe("notInPlane");
    expect(at("reference_unsuitable", [])).toBe("unsuitable");
    expect(at("revolve_axis_crosses", [region.region])).toBeNull();
    expect(axisProblemOf(null, [region])).toBeNull();
    expect(axisProblemOf({ kind: "rejected", problem: problem("reference_lost", []) }, [region])).toBe("lost");
  });

  it("sweep and walls: a lost path or lost curves are said at the field only", () => {
    const path: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
    const sweep: SweepState = { ...idle, failure: { kind: "preview", problem: problem("reference_lost", ["l1"]) }, profiles: [region], path: [path], orientation: "frenet", form: sweepForm(ctx(doc)), operation: "newBody", targets: [], errors: [], touched: false };
    const sweepHtml = renderToStaticMarkup(createElement(SweepPanel, { command: noop<SweepCommand>(), state: sweep, doc, profileTexts: ["Fläche 1 · Skizze1"] }));
    expect(count(sweepHtml, t("steps.sweep.pathLost"))).toBe(1);

    const wall: WallState = { ...idle, failure: { kind: "preview", problem: problem("reference_lost", ["l1"]) }, curves: [path], body: "b1", side: "symmetric", direction: "normal", form: wallForm(ctx(doc)), errors: [], touched: false };
    const wallHtml = renderToStaticMarkup(createElement(WallPanel, { type: "rib", command: noop<WallCommand>(), state: wall, doc }));
    expect(count(wallHtml, t("steps.wall.curvesLost"))).toBe(1);
  });
});

/** A sketch whose shapes carry their numbers: line 5 (l25), rectangle 1 (l1 ... l4), circle 3 (c24). */
function namedSketch(base: SketchData): SketchData {
  return {
    ...base,
    points: [...base.points, { id: "p50", x: 0, y: 70 }, { id: "p51", x: 50, y: 70 }, { id: "p52", x: 100, y: 100 }],
    lines: [...base.lines, { id: "l25", p1: "p50", p2: "p51", construction: false }],
    circles: [...base.circles, { id: "c24", center: "p52", radius: 5, construction: false }],
    steps: [
      { id: "s1", kind: "rectangle", members: ["p1", "p2", "p3", "p4", "l1", "l2", "l3", "l4"], number: 1 },
      { id: "s2", kind: "line", members: ["p50", "p51", "l25"], number: 5 },
      { id: "s3", kind: "circle", members: ["p52", "c24"], number: 3 },
    ],
  };
}

/** The fixture document with the numbered shapes in its sketch f1. */
function namedDocument(): HalfCubeDocument {
  const base = faceJoinDocument();
  return { ...base, timeline: base.timeline.map((f): Feature => (f.type === "sketch" ? { ...f, sketch: namedSketch(f.sketch) } : f)) };
}

describe("no internal ids in the texts of reference fields", () => {
  const ID = /\b[a-z]\d+\b/;
  for (const language of ["de", "en"] as const) {
    it(`names every kind of reference by what the user sees (${language})`, () => {
      const { t } = makeState(language);
      const doc = namedDocument();
      const words = stepGeomWords(t, doc);
      const refs: GeomRef[] = [
        { kind: "originPlane", plane: "xy" },
        { kind: "originAxis", axis: "z" },
        { kind: "originPoint" },
        { kind: "bodyFace", face: { body: "b1", face: "f2:end" } },
        { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } },
        { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p1" } },
        { kind: "sketchCurve", sketch: "f1", curve: "l25" },
        { kind: "sketchCurve", sketch: "f1", curve: "l2" },
        { kind: "sketchCurve", sketch: "f1", curve: "c24" },
        { kind: "sketchPoint", sketch: "f1", point: "p50" },
        { kind: "sketchCurve", sketch: "f1", curve: "@edge:b1/f2:end:l1" },
      ];
      const texts = [
        ...refs.map((r) => geomRefText(r, words)),
        ...holePointTexts(t, doc, [{ kind: "sketchCurve", sketch: "f1", curve: "c24" }, { kind: "sketchPoint", sketch: "f1", point: "p52" }, { kind: "originPoint" }]),
        curveText(t, { kind: "sketchCurve", sketch: "f1", curve: "l25" }, doc),
        curveText(t, { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } }, doc),
      ];
      expect(texts.filter((text) => ID.test(text))).toEqual([]);
      expect(texts.every((text) => text !== "")).toBe(true);
    });
  }

  it("says in German what QA asked for: the shape's name, or the kind in its shape", () => {
    const { t } = makeState("de");
    const doc = namedDocument();
    const sketchName = doc.timeline.find((f) => f.type === "sketch")!.name;
    const words = stepGeomWords(t, doc);
    expect(geomRefText({ kind: "sketchCurve", sketch: "f1", curve: "l25" }, words)).toBe(`${sketchName} · Linie 5`);
    expect(geomRefText({ kind: "sketchCurve", sketch: "f1", curve: "l2" }, words)).toBe(`${sketchName} · Linie in Rechteck 1`);
    expect(geomRefText({ kind: "originPlane", plane: "xy" }, words)).toBe(t("main.tree.planeXy"));
    expect(holePointTexts(t, doc, [{ kind: "sketchCurve", sketch: "f1", curve: "c24" }])).toEqual([`Mitte von Kreis 3 · ${sketchName}`]);
    expect(curveText(t, { kind: "sketchCurve", sketch: "f1", curve: "l25" }, doc)).toBe(`${sketchName} · Linie 5`);
  });

  it("a sketch without numbered shapes names an element by its kind, never by its id", () => {
    const { t } = makeState("de");
    const doc = faceJoinDocument();
    expect(sketchElementName(t, doc, "f1", "l1")).toBe("Linie");
    expect(sketchElementName(t, doc, "f9", "c3")).toBe("Kreis");
  });
});

describe("a pattern of a pattern", () => {
  it("counts all the copies of the first pattern before the engine does: 39 places times 29 copies is 1131", async () => {
    const { model, store, commands } = setup();
    store.commit(faceJoinDocument());
    const inner = okResult<{ feature: string }>(await commands.run("pattern.create", { objects: ["b1"], direction1: { kind: "originAxis", axis: "x" }, count1: 30, spacing1: "70" }));
    expect(solidsAtLeast(store.getSnapshot(), "steps", [inner.feature])).toBe(29);
    expect(solidsAtLeast(store.getSnapshot(), "bodies", ["b1", "b2"])).toBe(2);
    const command = new PatternCommand(patternHost(model, { step: (n) => `Muster${n}`, body: (n) => `Körper${n}` }), { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.begin({ source: "steps", objects: [inner.feature] });
    command.setReference("direction1", { kind: "originAxis", axis: "y" });
    command.setText("count1", "40");
    expect(command.getState().invalid).toEqual({ kind: "tooMany", copies: 1131, allowed: 1000 });
    command.setText("count1", "35");
    expect(command.getState().invalid).toBeNull();
    command.cancel();
  });
});

describe("a reference that is there but does not fit is said once, in the message line, and never as lost", () => {
  const { t } = makeState("de");
  beforeAll(() => i18n.setLanguage("de"));
  const doc = faceJoinDocument();
  const path: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
  const face = { body: "b1", face: "f2:end" };
  const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } };
  /** A refused preview; with a field, about a stored reference of the step (as the engine sends it for a face or an edge). */
  const preview = (code: string, refs: string[] = [], field?: string) => ({
    kind: "preview" as const,
    problem: { ...problem(code, refs), ...(field ? { reference: { step: "f9", field, kind: "face" as const, body: "b1", name: "f2:end" } } : {}) },
  });
  /** How often the dialog says a text (outside the reserve), how often it says the lost text, and whether a field shows the lost state. */
  const said = (markup: string, text: string, lost: string) => ({ text: count(markup, text), lost: count(markup, lost), marked: markup.includes("data-lost-kind") });
  const once = { text: 1, lost: 0, marked: false };

  const sweep = (failure: SweepState["failure"]) =>
    renderToStaticMarkup(
      createElement(SweepPanel, {
        command: noop<SweepCommand>(),
        state: { ...idle, failure, profiles: [region], path: [path], orientation: "frenet", form: sweepForm(ctx(doc)), operation: "newBody", targets: [], errors: [], touched: false },
        doc,
        profileTexts: ["Fläche 1 · Skizze1"],
      }),
    );
  const pipe = (failure: PipeState["failure"]) => {
    const form = pipeStart(doc.settings, true, [path]);
    const state: PipeState = { ...idle, failure, bodyId: null, form, reading: pipeRead(form, ctx(doc)), touched: [] };
    return renderToStaticMarkup(createElement(PipePanel, { command: noop<PipeCommand>(), state, doc }));
  };
  const emboss = (failure: EmbossState["failure"]) => {
    const state: EmbossState = { ...idle, failure, profiles: [region], faces: [face], form: embossForm(ctx(doc)), embossMode: "emboss", direction: edge, error: null, touched: false };
    return renderToStaticMarkup(createElement(EmbossPanel, { command: noop<EmbossCommand>(), state, doc, profileTexts: ["Fläche 1 · Skizze1"] }));
  };
  const mirror = (failure: MirrorState["failure"], over: Partial<MirrorState> = {}) => {
    const state: MirrorState = { ...idle, failure, source: "bodies", objects: ["b1"], plane: { kind: "bodyFace", face }, operation: "newBody", targets: [], ...over };
    return renderToStaticMarkup(createElement(MirrorPanel, { command: noop<MirrorCommand>(), state, doc, objectTexts: ["Körper1"] }));
  };

  it("sweep and pipe: a path that makes no chain is said in the line; a path cut into pieces at its field", () => {
    expect(said(sweep(preview("reference_unsuitable", ["l1", "l2"])), t("steps.sweep.pathUnsuitable"), t("steps.sweep.pathLost"))).toEqual(once);
    expect(said(pipe(preview("reference_unsuitable", [])), t("steps.pipe.pathUnsuitable"), t("steps.pipe.pathLost"))).toEqual(once);

    const cut = sweep(preview("reference_ambiguous", ["b1", "f2:lateral:p1"], "path[0]"));
    expect(count(cut, t("steps.sweep.pathAmbiguous"))).toBe(1);
    expect(cut).toContain('data-lost-kind="ambiguous"');
    expect(count(pipe(preview("reference_lost", ["b1", "f2:lateral:p1"], "path[0]")), t("steps.pipe.pathLost"))).toBe(1);
  });

  it("thicken: faces that do not fit are not lost faces", () => {
    const state: ThickenState = { ...idle, failure: preview("reference_unsuitable", ["b1", "f2:end"], "faces"), faces: [face], form: thickenForm(ctx(doc)), side: "outside", operation: "newBody", targets: [], error: null, touched: false };
    const html = renderToStaticMarkup(createElement(ThickenPanel, { command: noop<ThickenCommand>(), state, doc }));
    expect(said(html, t("steps.thicken.facesUnsuitable"), t("steps.thicken.facesLost"))).toEqual(once);
  });

  it("emboss: a direction in the plane of the sketch, a reference that is no direction, and a lost one each get their own words", () => {
    // The engine names "direction" in its refs when the direction lies in the sketch plane (features/emboss_ops.cpp).
    expect(said(emboss(preview("reference_unsuitable", ["direction"])), t("steps.emboss.directionInPlane"), t("steps.emboss.directionLost"))).toEqual(once);
    expect(said(emboss(preview("reference_unsuitable", ["b1", "f2:lateral:p1"], "direction")), t("steps.emboss.directionUnsuitable"), t("steps.emboss.directionLost"))).toEqual(once);
    expect(said(emboss(preview("reference_unsuitable", ["b1", "f2:end"], "faces[0]")), t("steps.emboss.facesUnsuitable"), t("steps.emboss.facesLost"))).toEqual(once);
    const lost = emboss(preview("reference_lost", ["b1", "f2:lateral:p1"], "direction"));
    expect(count(lost, t("steps.emboss.directionLost"))).toBe(1);
    expect(lost).toContain('data-lost-kind="lost"');
  });

  it("mirror: a plane that is not flat, a face that does not fit and a step without a body of its own are no lost references", () => {
    expect(said(mirror(preview("face_not_planar", ["b1", "f2:end"], "plane")), t("steps.mirror.planeNotPlanar"), t("steps.mirror.planeLost"))).toEqual(once);
    // The face names its body b1, which is also the mirrored object: the stored reference says the problem is the plane's.
    expect(said(mirror(preview("reference_unsuitable", ["b1", "f2:end"], "plane")), t("steps.mirror.planeUnsuitable"), t("steps.mirror.objectsLost"))).toEqual(once);
    expect(said(mirror(preview("reference_unsuitable", ["f1"]), { source: "steps", objects: ["f1"] }), t("steps.mirror.objectsUnsuitable"), t("steps.mirror.objectsLost"))).toEqual(once);
    expect(count(mirror(preview("reference_lost", ["b1", "f2:end"], "plane")), t("steps.mirror.planeLost"))).toBe(1);
  });

  it("pattern: a direction that is no direction and a step without a body of its own are said in the line", () => {
    const pattern = (failure: PatternState["failure"], over: Partial<PatternState> = {}) => {
      const values = { count1: { value: 3 }, count2: { value: 2 }, spacing1: { value: 20, unit: "mm" as const }, spacing2: { value: 20, unit: "mm" as const }, sizeStart: { value: 100 }, sizeEnd: { value: 100 }, spacingEnd: null, radiusStart: null, radiusEnd: null };
      const state: PatternState = {
        ...idle,
        failure,
        source: "bodies",
        objects: ["b1"],
        layout: "rectangular",
        direction1: edge,
        direction2: null,
        axis: null,
        path: [],
        orientation: "identical",
        distribution: "spacing",
        form: patternFormOf(values, ctx(doc)),
        skipped: [],
        operation: "newBody",
        targets: [],
        errors: [],
        touched: false,
        sourceRadius: null,
        ghostId: null,
        ghostBodies: [],
        ...over,
      };
      return renderToStaticMarkup(createElement(PatternPanel, { command: noop<PatternCommand>(), state, doc, objectTexts: ["Körper1"] }));
    };
    expect(said(pattern(preview("reference_unsuitable", ["b1", "f2:lateral:p1"], "direction1")), t("steps.pattern.directionUnsuitable"), t("steps.pattern.directionLost"))).toEqual(once);
    expect(said(pattern(preview("reference_unsuitable", ["f1"]), { source: "steps", objects: ["f1"] }), t("steps.pattern.objectsUnsuitable"), t("steps.pattern.objectsLost"))).toEqual(once);
    expect(count(pattern(preview("reference_lost", ["b1", "f2:lateral:p1"], "direction1")), t("steps.pattern.directionLost"))).toBe(1);
  });

  it("hole: edges and distances that do not place the hole on its face are no lost place", () => {
    const form = { ...holeStart({ mode: "face", face, body: "b1" }, doc.settings, true), edge1: { body: "b1", edge: "e1" }, edge2: { body: "b1", edge: "e2" } };
    // Parallel edges, or distances that put the hole off the face (features/hole_ops.cpp): no stored reference is named.
    const state: HoleState = { ...idle, failure: preview("reference_unsuitable", ["b1", "e1", "e2"]), form, reading: holeRead(form, ctx(doc)), touched: [] };
    const html = renderToStaticMarkup(createElement(HolePanel, { command: noop<HoleCommand>(), state, doc }));
    expect(said(html, t("steps.hole.placeUnsuitableFace"), t("steps.hole.placeLost"))).toEqual(once);
  });

  it("coil and primitives: a face that is no longer flat is said in the line, not as a lost plane", () => {
    const plane = { kind: "bodyFace" as const, face, up: { x: 0, y: 1, z: 0 } };
    const notFlat = preview("face_not_planar", ["b1", "f2:end"], "plane.face");
    const coilForm = coilStart(plane, doc.settings, true);
    const coil: CoilState = { ...idle, failure: notFlat, bodyId: null, form: coilForm, reading: coilRead(coilForm, ctx(doc)), touched: [] };
    const coilHtml = renderToStaticMarkup(createElement(CoilPanel, { command: noop<CoilCommand>(), state: coil, doc }));
    expect(said(coilHtml, t("steps.coil.planeNotPlanar"), t("steps.coil.planeLost"))).toEqual(once);

    const box: PrimitiveState = { ...idle, failure: notFlat, plane, form: primitiveForm(PRIMITIVES.box, ctx(doc)), operation: "newBody", targets: [], errors: [], tubeTooWide: false, touched: false };
    const boxHtml = renderToStaticMarkup(createElement(PrimitivePanel, { type: "box", command: noop<PrimitiveCommand>(), state: box, doc }));
    expect(said(boxHtml, t("steps.primitive.planeNotPlanar"), t("steps.primitive.planeLost"))).toEqual(once);
  });

  it("the cases are told apart by the code only, never by the engine's English text", () => {
    const of = (code: string) => referenceProblemOf(failedProblem(preview(code)));
    expect([of("reference_lost"), of("reference_ambiguous"), of("reference_unsuitable"), of("face_not_planar"), of("sweep_self_intersects")]).toEqual(["lost", "ambiguous", "unsuitable", null, null]);
    expect(referenceProblemOf(problem("face_not_planar", []), ["face_not_planar"])).toBe("unsuitable");
    expect(failedProblem({ kind: "engine" })).toBeNull();
    expect(failedProblem(null)).toBeNull();
  });
});

describeUnless(skipUnlessNativeRelease, "bodies whose making step failed, mirrored or patterned, against the real engine", () => {
  const { t } = makeState("de");
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    i18n.setLanguage("de");
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The sample document with its extrusion f2 (the step that makes body b1) bound to the parameter "Tiefe", which was just set to 0 mm. */
  const depthZero = (doc: HalfCubeDocument): HalfCubeDocument => ({
    ...doc,
    parameters: [{ id: "k1", name: "Tiefe", value: { value: 0, unit: "mm" } }],
    timeline: doc.timeline.map((f): Feature => (f.id === "f2" && f.type === "extrude" ? { ...f, distance: { value: 0, unit: "mm", expression: "Tiefe" } } : f)),
  });
  /** The engine's answer for step f10 of the document. */
  const problemOf = async (doc: HalfCubeDocument): Promise<Problem> => {
    const reply = await engine.client.request(forEngine({ type: "model.sync", revision: revision++, document: doc, purpose: "commit", noCache: true })).reply;
    if (reply.message.type !== "modelResult") throw new Error("the engine sent no model result");
    const step = reply.message.steps.find((s) => s.featureId === "f10");
    if (!step?.problem) throw new Error("step f10 has no problem");
    return step.problem;
  };

  it("mirror: the failed extrusion is said at the objects, once, and the plane stays as it is", async () => {
    const doc = depthZero(KIND_SAMPLES.mirror());
    const failed = await problemOf(doc);
    // The engine names the step that did not build the body, not the body (features/replicate.cpp).
    expect({ code: failed.code, refs: failed.refs }).toEqual({ code: "upstream_failed", refs: ["f2"] });
    expect(namesObjectSteps(failed, ["b1"], doc)).toBe(true);
    const state: MirrorState = { ...idle, failure: { kind: "preview", problem: failed }, source: "bodies", objects: ["b1"], plane: { kind: "originPlane", plane: "yz" }, operation: "newBody", targets: [] };
    const html = renderToStaticMarkup(createElement(MirrorPanel, { command: noop<MirrorCommand>(), state, doc, objectTexts: ["Körper1"] }));
    expect({ objects: count(html, t("steps.mirror.objectsLost")), plane: count(html, t("steps.mirror.planeLost")), marked: html.split("data-lost-kind").length - 1 }).toEqual({ objects: 1, plane: 0, marked: 1 });
  });

  it("pattern: the failed extrusion is said at the objects, not at the direction", async () => {
    const doc = depthZero(KIND_SAMPLES.pattern());
    const failed = await problemOf(doc);
    expect({ code: failed.code, refs: failed.refs }).toEqual({ code: "upstream_failed", refs: ["f2"] });
    expect(namesObjectSteps(failed, ["b1"], doc)).toBe(true);
  });
});

describe("a failed step the engine names is matched to the field it stands behind", () => {
  const doc = faceJoinDocument();
  const withB2: HalfCubeDocument = { ...doc, components: doc.components.map((c) => ({ ...c, bodies: [...c.bodies, { id: "b2", name: "Körper2", createdBy: "f9", visible: true }] })) };
  const failedStep = (step: string) => problem("upstream_failed", [step]);

  it("a chosen step, or the step that makes a chosen body, is the objects'", () => {
    expect(namesObjectSteps(failedStep("f2"), ["b1"], withB2)).toBe(true);
    expect(namesObjectSteps(failedStep("f3"), ["f3"], withB2)).toBe(true);
    expect(namesObjectSteps(failedStep("f9"), ["b1"], withB2)).toBe(false);
    expect(namesObjectSteps(problem("reference_lost", ["f2"]), ["b1"], withB2)).toBe(false);
  });

  it("the step that makes the body of an edge chosen as direction is the direction's", () => {
    const edgeOfB2: GeomRef = { kind: "bodyEdge", edge: { body: "b2", edge: "f9:lateral:p1" } };
    expect(namesReferenceSteps(failedStep("f9"), [edgeOfB2, null], withB2)).toBe(true);
    expect(namesReferenceSteps(failedStep("f2"), [edgeOfB2, null], withB2)).toBe(false);
    expect(namesReferenceSteps(failedStep("f1"), [{ kind: "sketchCurve", sketch: "f1", curve: "l1" }], withB2)).toBe(true);
  });
});
