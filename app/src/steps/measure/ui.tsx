// "Messen" in the main window: everything that wires the command to the window. It is a temporary tool: it reads the model and writes nothing into the
// document, makes no undo step and leaves nothing behind when it ends. While it runs the view picks corners, edges, faces, sketch lines and points,
// construction geometry and the origin for it (Shift on a click takes the whole body); one pick is measured on its own, a second one adds the distance and
// angle between the two, and a third click starts anew. Esc clears the picks first and leaves the tool with the next press; a right-click clears the picks
// and does nothing when none is picked. The rules are in pick.ts (what a click stands for), session.ts (what is shown for it, never a stale number) and
// format.ts (the words); the drawing in the view is Layer.tsx.
//
// The command is an entry of the window's list of function commands under the name "measure" (tool.ts), though no step kind has that name.
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { placedBox, placedKey, placesOfBodies, type PlacedBody } from "../../assembly/placed-bodies.ts";
import { pathOfClick } from "../../assembly/scene-adapter.ts";
import { allBodies } from "../../document/body-transparency.ts";
import { expandPlaces, occurrencesOf } from "../../document/occurrences.ts";
import type { HalfCubeDocument, SketchFeature } from "../../document/types.ts";
import { bodyMassGrams } from "../../materials/physical.ts";
import type { ModelView } from "../../model/index.ts";
import { useSettings } from "../../prefs/settings-runtime.ts";
import { bodyNameOf } from "../../screens/main/view-bridge.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { inDocument } from "../../viewport/document-view.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { drawingOf } from "./draw.ts";
import { copyText, viewOf, type MeasureFormat } from "./format.ts";
import { MeasureLayer } from "./Layer.tsx";
import { MEASURE_PICK_KINDS, worldOf, type MeasureWorld } from "./pick.ts";
import { MeasureSession, type AskMeasure, type ModelFacts } from "./session.ts";
import { MEASURE } from "./tool.ts";

/** Whether the shown bodies are not (yet) those of the document: a rebuild runs or failed, or a command previews a step. */
const unsettled = (view: ModelView): boolean => view.pending || view.error !== undefined || view.purpose === "preview";

/** Where each place of the document lies, for the picks; nothing for a document where nothing is placed. */
function placesIn(doc: HalfCubeDocument): MeasureWorld["placeAt"] {
  if (occurrencesOf(doc).length === 0) return undefined;
  const places = new Map(expandPlaces(doc).map((p) => [p.path, p.at]));
  return (path) => places.get(path);
}

const isSketch = (f: { type: string }): f is SketchFeature => f.type === "sketch";

function useMeasure(ctx: StepUiContext): StepCommandUi {
  const { model, doc, modelView, engineReady, t, decimalComma, viewport, editor, endModes } = ctx;
  const { measureLook } = useSettings();

  // The question to the engine: inspect.measure on the bodies of its last model.sync. A model without an engine side cannot answer.
  const session = useMemo(() => {
    const ask: AskMeasure = async (a, b, places) => {
      const analysis = model.analysis;
      if (!analysis) throw new Error("This model has no engine side.");
      const reply = await analysis.request({ type: "inspect.measure", a, ...(b ? { b } : {}), ...places });
      return reply.message;
    };
    return new MeasureSession(ask);
  }, [model]);
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const running = state.active;
  useEffect(() => () => session.end(), [session]);

  // What the tool reads of the window: the shown bodies, the step states and the finished sketches. Only worked out while it runs (the sketches are
  // tessellated for it).
  const timeline = doc.timeline;
  const world = useMemo(() => (running ? worldOf(modelView, timeline.filter(isSketch), placesIn(doc)) : null), [running, modelView, timeline, doc]);
  const facts = useMemo<ModelFacts | null>(
    () => (world ? { world, unsettled: unsettled(modelView), engineReady } : null),
    [world, modelView, engineReady],
  );
  useEffect(() => {
    if (facts) session.update(facts);
  }, [session, facts]);

  const start = useCallback(() => {
    // A sketch is open: the toolbar does not offer the tool then, and a call from elsewhere is ignored the same way.
    if (editor) return;
    // Pressing it again while it runs leaves it.
    if (session.getState().active) {
      session.end();
      return;
    }
    endModes();
    const now = model.getModelView();
    const current = model.document.getSnapshot();
    session.begin({ world: worldOf(now, current.timeline.filter(isSketch), placesIn(current)), unsettled: unsettled(now), engineReady });
  }, [editor, session, endModes, model, engineReady]);

  const cancel = useCallback(() => session.end(), [session]);

  // Esc clears what is picked first; with nothing picked it leaves the tool.
  const escape = useCallback(() => {
    if (session.hasPicks) session.clear();
    else session.end();
  }, [session]);
  useEscapeToCancel(running, escape);

  // ---- the 3D view: the clicks, the marks, the right-click ------------------------------------------------------------------------------------
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(MEASURE_PICK_KINDS);
    const offPick = viewport.on("pick", (hit, modifiers) => session.click(hit?.ref ?? null, modifiers.shift, hit ? pathOfClick(viewport, hit.ref) : ""));
    const offMenu = viewport.on("contextMenu", () => {
      session.clear();
    });
    return () => {
      offPick();
      offMenu();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, session]);

  // What is picked is marked in the view with the selection look.
  const { subjects } = state;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setSelection(subjects.map((s) => s.mark));
  }, [viewport, running, subjects]);

  // ---- what is shown ----------------------------------------------------------------------------------------------------------------------------
  const format = useMemo<MeasureFormat>(
    () => ({
      t,
      decimalComma,
      settings: doc.settings,
      names: { body: (id) => bodyNameOf(doc, id) || id, step: (id) => doc.timeline.find((f) => f.id === id)?.name ?? id },
      // What a whole body weighs: its volume times the density of its material; none without a material.
      massOf: (id, volume) => (allBodies(doc).some((b) => b.id === id) ? bodyMassGrams(doc, id, volume) : null),
    }),
    [t, decimalComma, doc],
  );
  const view = useMemo(() => viewOf(format, state), [format, state]);
  const drawing = useMemo(() => drawingOf(format, state), [format, state]);
  const getCopy = useCallback(() => copyText(format, view), [format, view]);
  const onReset = useCallback(() => {
    session.clear();
  }, [session]);

  // The bounds of the bodies that are picked or measured, and of the others (the next pick may be one of them): the card of the leader look keeps off them on the screen.
  const { bodies, others } = useMemo(() => {
    const ids = new Set(subjects.flatMap((s) => (s.bodyId ? [placedKey({ body: s.bodyId, path: s.pick.path ?? "" })] : [])));
    const boxes = new Map(modelView.bodies.flatMap((b) => (b.preview ? [] : [[b.id, b.bbox] as const])));
    const shown = placesOfBodies(doc, [...boxes.keys()], { hidden: true });
    const boxesOf = (list: readonly PlacedBody[]) => list.map((p) => placedBox(boxes.get(p.body)!, p.at));
    // The others only for a view of a few bodies: the card's place is searched against every box.
    return { bodies: boxesOf(shown.filter((p) => ids.has(placedKey(p)))), others: boxesOf(shown.filter((p) => !ids.has(placedKey(p))).slice(0, 32)) };
  }, [subjects, modelView.bodies, doc]);

  const hint = state.phase === "first" ? t("steps.measure.hintFirst") : state.phase === "second" ? t("steps.measure.hintSecond") : t("steps.measure.hintDone");
  const overlay = running ? (
    <>
      <PickHint testId="measure-hint" glyph="fnMeasure" text={hint} keyLabel={t("steps.measure.hintKey")} />
      {viewport ? <MeasureLayer viewport={inDocument(viewport)} look={measureLook} drawing={drawing} bodies={bodies} others={others} panel={{ view, getCopy, onReset }} /> : null}
    </>
  ) : null;

  return {
    type: MEASURE,
    active: running,
    isActive: () => session.getState().active,
    readsOnly: true,
    picked: view.picked.length > 0 ? view.picked.map((p) => p.text).join(" · ") : null,
    unavailable: engineReady ? null : t("main.toolbar.engineNotReady"),
    start,
    // It has no step to open.
    edit: () => undefined,
    cancel,
    creating: running,
    draft: null,
    editingId: null,
    editingName: null,
    overlay,
  };
}

export default defineStepUi({ type: MEASURE, useCommand: useMeasure });
