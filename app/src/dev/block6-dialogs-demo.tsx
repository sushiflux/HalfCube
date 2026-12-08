// Dev-only demo scene (?demo=block6&scene=<name>, dev channel only): the real parts of the extended construction dialogs over a view-coloured area, in
// the states a person can reach, so they can be looked at in every theme and language and measured (nothing may move when the crossing changes or a
// remark appears). The scenes: `crossing` (the browse bar of the crossing, state=n3|n10|one|none|lost), `warning` (the card of a step built with a
// remark), `tree` (the tree row and the timeline step of such a step), `glyphs` (the twelve symbols on the surfaces they sit on). A release build never
// contains it.
import { useMemo, useState } from "react";
import { createEmptyDocument } from "../document/create.ts";
import type { ConstructionPlaneFeature, ConstructionPointFeature, Feature, GeomRef, HalfCubeDocument } from "../document/types.ts";
import type { Problem, StepStatus } from "../engine/generated/protocol.ts";
import { useI18n } from "../i18n/runtime.ts";
import { BrowserTree } from "../screens/main/BrowserTree.tsx";
import { Timeline } from "../screens/main/Timeline.tsx";
import type { TimelineStep } from "../screens/main/timeline-model.ts";
import type { TreeRow } from "../screens/main/tree-model.ts";
import { START_EXTRAS } from "../steps/construction-common/methods.ts";
import type { DatumState } from "../steps/construction-common/datum-command.ts";
import {
  canConfirm,
  datumFailureReserve,
  datumFields,
  datumMessage,
  datumWarningNotice,
  datumWords,
  failureText,
  messageReserve,
  methodTitle,
} from "../steps/construction-common/datum-dialog.ts";
import { DATUM_GLYPH, glyphOfDatumKind } from "../steps/construction-common/glyphs.ts";
import { COORDINATE_SYSTEM_GLYPH } from "../steps/coordinateSystem/glyph.ts";
import { Glyph } from "../ui/Glyph.tsx";
import type { GlyphName } from "../ui/glyph-data.ts";
import { FeatureDialog, FeatureDialogPanel } from "../ui/feature-dialog/index.ts";

const noop = () => undefined;

const curve1: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } };
const curve2: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l2" };

function demoDocument(): HalfCubeDocument {
  const empty = createEmptyDocument({ rootName: "Teil", documentId: "block6-demo" });
  return {
    ...empty,
    nextId: 100,
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Gehäuse unten", createdBy: "f2", visible: true }] }],
    timeline: [
      { id: "f1", type: "sketch", name: "Skizze 2", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] } },
      { id: "f2", type: "extrude", name: "Extrusion 1", component: "root", profile: { sketch: "f1", region: "l1,l2,l3,l4" }, extent: "oneSide", distance: { value: 10, unit: "mm" }, operation: "newBody", body: "b1" },
    ],
  };
}

const problem = (code: Problem["code"], message: string, extra: Partial<Problem> = {}): Problem => ({ code, message, ...extra });

/** The crossing scenes: how many crossings the engine reports, which number is chosen, and the refusal when there is one. */
const CROSSING: Readonly<Record<string, { n: number; k: number; problem?: Problem }>> = {
  n3: { n: 3, k: 2 },
  n10: { n: 10, k: 7 },
  one: { n: 1, k: 1 },
  none: { n: 0, k: 1, problem: problem("datum_degenerate", "Construction point f9 cannot be made: its two curves do not meet: they come as close as 0.42 mm.", { reason: "curves_miss", values: { distance: 0.42 }, refs: ["f9"] }) },
  lost: { n: 4, k: 7, problem: problem("datum_degenerate", "Construction point f9 cannot be made: it asks for crossing 7, but its two curves cross in only 4 places.", { reason: "crossing_number_too_large", values: { count: 4 }, refs: ["f9"] }) },
};

function stepOf(scene: { n: number; problem?: Problem }): StepStatus {
  if (scene.problem) return { featureId: "f9", state: "error", cached: false, ms: 0, problem: scene.problem };
  return { featureId: "f9", state: "ok", cached: false, ms: 0, datum: { kind: "point", origin: { x: 52.5, y: 25, z: 0 }, crossings: scene.n } };
}

function baseState(over: Partial<DatumState>): DatumState {
  return {
    phase: "dialog",
    mode: "create",
    featureId: "f9",
    name: "Punkt 1",
    method: "twoCurves",
    refs: { curve1, curve2 },
    text: "",
    value: null,
    extras: START_EXTRAS,
    whichText: "1",
    whichOk: true,
    touched: false,
    view: { step: null, pending: false, error: null, invalid: null },
    confirming: false,
    failure: null,
    ...over,
  };
}

/** The dialog of the point through two curves with the real fields, message and notice, and a browse bar that pages (the engine's answer is made up). */
function CrossingScene({ doc, which }: { doc: HalfCubeDocument; which: string }) {
  const { t, language } = useI18n();
  const scene = CROSSING[which] ?? CROSSING.n3!;
  const [text, setText] = useState(String(scene.k));
  const k = /^\d+$/.test(text) ? Number(text) : 0;
  // The made-up engine: a number above the count is refused, the others are built.
  const step: StepStatus = scene.n > 0 && k > scene.n ? stepOf({ n: scene.n, problem: CROSSING.lost!.problem! }) : stepOf(scene.problem ? scene : { n: scene.n });
  const state = baseState({ whichText: text, whichOk: k >= 1, view: { step, pending: false, error: null, invalid: null } });
  const decimalComma = language === "de";
  const fields = datumFields(t, state, datumWords(t, doc), {
    clear: noop,
    clearPath: noop,
    originPoint: noop,
    setPosition: noop,
    setFlip: noop,
    setWhichText: setText,
    number: { unit: "mm", unitName: "Millimeter", decimalComma, onText: noop, names: null },
  });
  const method = "twoCurves" as const;
  return (
    <FeatureDialogPanel id="construction" failure={failureText(t, state, doc, decimalComma)} warning={datumWarningNotice(t, state, doc, decimalComma)} failureReserve={datumFailureReserve(t, method)}>
      <FeatureDialog
        id="construction"
        title={methodTitle(t, method)}
        glyph={DATUM_GLYPH[method]}
        ariaLabel={methodTitle(t, method)}
        closeLabel={t("steps.constructionPoint.close", { title: methodTitle(t, method) })}
        fields={fields}
        message={datumMessage(t, state, decimalComma)}
        messageReserve={messageReserve(t, method, decimalComma)}
        focusKey="demo"
        canConfirm={canConfirm(state)}
        confirming={false}
        onConfirm={noop}
        onCancel={noop}
        pending={false}
        mode="create"
      />
    </FeatureDialogPanel>
  );
}

const BEYOND = problem("datum_point_beyond_curve", "Construction plane f9: its point lies beyond the end of the curve (36 mm from it), where the curve has no perpendicular through the point; the plane stands at the end of the curve and does not pass through the point.", {
  refs: ["f9"],
  values: { distance: 36 },
});

/** The dialog of the plane normal to a curve with the card of a step built with a remark. */
function WarningScene({ doc }: { doc: HalfCubeDocument }) {
  const { t, language } = useI18n();
  const decimalComma = language === "de";
  const method = "normalToCurve" as const;
  const state = baseState({
    method,
    name: "Ebene 1",
    refs: { curve: curve1, point: { kind: "originPoint" } },
    view: { step: { featureId: "f9", state: "warning", cached: false, ms: 0, problem: BEYOND }, pending: false, error: null, invalid: null },
  });
  const fields = datumFields(t, state, datumWords(t, doc), {
    clear: noop,
    clearPath: noop,
    originPoint: noop,
    setPosition: noop,
    setFlip: noop,
    setWhichText: noop,
    number: { unit: "mm", unitName: "Millimeter", decimalComma, onText: noop, names: null },
  });
  return (
    <FeatureDialogPanel id="construction" failure={failureText(t, state, doc, decimalComma)} warning={datumWarningNotice(t, state, doc, decimalComma)} failureReserve={datumFailureReserve(t, method)}>
      <FeatureDialog
        id="construction"
        title={methodTitle(t, method)}
        glyph={DATUM_GLYPH[method]}
        ariaLabel={methodTitle(t, method)}
        closeLabel={t("steps.constructionPlane.close", { title: methodTitle(t, method) })}
        fields={fields}
        message={datumMessage(t, state, decimalComma)}
        messageReserve={messageReserve(t, method, decimalComma)}
        focusKey="demo"
        canConfirm={canConfirm(state)}
        confirming={false}
        onConfirm={noop}
        onCancel={noop}
        pending={false}
        mode="create"
      />
    </FeatureDialogPanel>
  );
}

const planeStep = (id: string, name: string, definition: ConstructionPlaneFeature["definition"]): ConstructionPlaneFeature => ({ id, type: "constructionPlane", name, component: "root", visible: true, definition });
const pointStep = (id: string, name: string, definition: ConstructionPointFeature["definition"]): ConstructionPointFeature => ({ id, type: "constructionPoint", name, component: "root", visible: true, definition });

/** The tree and the timeline with a step built with a remark, and the steps whose symbol depends on the step type (alongPath of a plane and of a point). */
function TreeScene() {
  const { t } = useI18n();
  const reason = t("model.problem.datum_point_beyond_curve", { distance: "36 mm" });
  const row = (id: string, label: string, over: Partial<TreeRow>): TreeRow => ({ id, kind: "datum", label, depth: 2, hasChildren: false, expanded: false, datum: "point", eye: { shown: true, covered: false }, ...over });
  const rows: TreeRow[] = [
    { id: "component:root", kind: "component", label: "Sensorgehäuse", depth: 0, hasChildren: true, expanded: true },
    { id: "folder:construction", kind: "folder", label: t("main.tree.construction"), depth: 1, hasChildren: true, expanded: true, eye: { shown: true, covered: false } },
    row("datum:f5", "Ebene 1", { datum: "plane" }),
    row("datum:f9", "Punkt 1", { datum: "point", state: "warning", reason, featureId: "f9" }),
    row("datum:f10", "Punkt 2", { datum: "point", state: "error", reason: "Die Kurven treffen sich nicht.", featureId: "f10" }),
    row("datum:f11", "Koordinatensystem 1", { datum: COORDINATE_SYSTEM_GLYPH }),
  ];
  const feature = (f: Feature): TimelineStep => ({ featureId: f.id, kind: f.type, glyph: f.type === "constructionPlane" || f.type === "constructionPoint" ? (glyphOfDatumKind(f.type, f.definition.kind) ?? "toolPoint") : COORDINATE_SYSTEM_GLYPH, label: f.name, state: "ok", subSteps: [] });
  const steps: TimelineStep[] = [
    feature(planeStep("f5", "Ebene 1", { kind: "alongPath", path: [], position: { mode: "fraction", fraction: { value: 0.5 } } })),
    feature(pointStep("f6", "Punkt 1", { kind: "alongPath", path: [], position: { mode: "fraction", fraction: { value: 0.5 } } })),
    { ...feature(planeStep("f9", "Ebene 2", { kind: "normalToCurve", curve: curve1, point: { kind: "originPoint" } })), state: "warning", reason },
    { featureId: "f11", kind: "coordinateSystem", glyph: COORDINATE_SYSTEM_GLYPH, label: "Koordinatensystem 1", state: "ok", subSteps: [] },
  ];
  return (
    <div className="absolute inset-0 flex flex-col" data-testid="demo-tree-scene">
      <div className="min-h-0 w-[300px] flex-1">
        <BrowserTree rows={rows} selectedId={null} pickingPlane={false} editingFeatureId={null} onToggle={noop} onSelect={noop} onPickPlane={noop} onOpenSketch={noop} onOpenBody={noop} onHoverPlane={noop} />
      </div>
      <div className="h-10 flex-none border-t border-line bg-surface px-3">
        <Timeline steps={steps} labels="icons" componentName="Sensorgehäuse" expanded={new Set()} selectedStepId={null} selectedSubId={null} editingId={null} onToggle={noop} onSelectStep={noop} onSelectSub={noop} onOpenSketch={noop} onOpenExtrude={noop} />
      </div>
    </div>
  );
}

const OWN: readonly GlyphName[] = [
  "fnPlaneTangent",
  "fnPlaneNormal",
  "fnPlane2Lines",
  "fnPlanePath",
  "fnAxisNormal",
  "fnAxis2Planes",
  "fnPoint2Curves",
  "fnPoint3Planes",
  "fnPointCentre",
  "fnPointCurvePlane",
  "fnPointPath",
  "fnCoordSystem",
];

/** The twelve symbols at the toolbar size (22 px) and large, on the four surfaces they sit on. */
function GlyphScene() {
  const grounds = ["bg-surface", "bg-bg", "bg-surface-2", "bg-primary-soft"] as const;
  return (
    <div className="absolute inset-0 overflow-auto p-4 text-fg" data-testid="demo-glyph-scene">
      {grounds.map((ground) => (
        <div key={ground} className={`mb-3 flex items-center gap-3 rounded-card border border-line px-3 py-2 ${ground}`} data-ground={ground}>
          {OWN.map((name) => (
            <span key={name} className="text-[22px] text-fg" title={name}>
              <Glyph name={name} size={22} />
            </span>
          ))}
        </div>
      ))}
      <div className="flex flex-wrap gap-3 rounded-card border border-line bg-surface p-3">
        {OWN.map((name) => (
          <span key={name} className="text-fg">
            <Glyph name={name} size={96} />
          </span>
        ))}
      </div>
    </div>
  );
}

export function DemoBlock6Dialogs() {
  const doc = useMemo(() => demoDocument(), []);
  const query = new URLSearchParams(location.search);
  const scene = query.get("scene") ?? "crossing";
  const state = query.get("state") ?? "n3";
  return (
    <div className="flex h-full flex-col bg-bg text-fg" data-testid="demo-block6" data-scene={scene}>
      <div className="relative min-h-0 flex-1 bg-viewport" data-testid="demo-view">
        {scene === "crossing" ? <CrossingScene key={state} doc={doc} which={state} /> : null}
        {scene === "warning" ? <WarningScene doc={doc} /> : null}
        {scene === "tree" ? <TreeScene /> : null}
        {scene === "glyphs" ? <GlyphScene /> : null}
      </div>
    </div>
  );
}
