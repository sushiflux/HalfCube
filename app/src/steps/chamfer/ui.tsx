// The chamfer command in the main window: everything that wires it to the window. Its start from the toolbar (the edges that are selected are what it
// starts with), the choice of edges by clicks in the 3D view (a click chooses an edge with its whole chain or takes it out again), the chosen edges
// marked in the view, the hover that marks the whole chain, Esc, and the dialog. The window itself only knows "a function command is running"
// (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { chainSize, type ChainBody } from "../common/edge-chain.ts";
import { usePreviewPickable } from "../common/use-preview-pick.ts";
import { limitTolerance, type LimitFormat } from "../common/max-value-texts.ts";
import { useSetLimitUi } from "../common/use-limit-ui.tsx";
import { useMaxValues } from "../common/use-max-value.ts";
import { readField } from "./form.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { ChamferCommand, type CommittedStep, type EdgePick } from "./command.ts";
import { ChamferPanel, type ChamferSetLimits } from "./Dialog.tsx";
import { baseEdgeOf, chainHover, edgeRefsOfSelection, setMarks } from "./pick-world.ts";
import { CHAMFER_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

/** What each refusal of a click says in the status line. */
const REFUSAL_KEY = {
  notEdge: "steps.chamfer.notEdge",
  madeByStep: "steps.chamfer.madeByStep",
  otherBody: "steps.chamfer.otherBody",
  notReady: "steps.chamfer.notReady",
} as const;

function useChamferStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.chamfer.stepName", { n }) });
    return new ChamferCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, null), [selectStep]);
  const scope = useCallback(
    (featureId: string | null, set: number, field: string) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, ["sets", String(set), field])),
    [model],
  );
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  // Further edges and faces are chosen on the previewed body; what a click on it means is translated (pick-world.ts, pick.ts).
  usePreviewPickable(viewport, running);

  // The model the view shows, read at every click and hover (it changes with each preview).
  const shown = useRef(modelView.bodies);
  useEffect(() => {
    shown.current = modelView.bodies;
  }, [modelView.bodies]);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.edges.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.chamfer.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // The body as it is now is what the edges are picked against; the edges that are selected in the view are what the dialog opens with.
    const base: ChainBody[] = shown.current.filter((b) => !b.preview);
    const edges = edgeRefsOfSelection(viewSelectionRef.current, shown.current, { featureId: "", base });
    command.begin({ edges, base });
  }, [editor, command, endModes, viewSelectionRef]);

  /** Opens an existing step; with `repick` its edges are cleared at once (the menu entry of a step whose edges are lost). */
  const open = useCallback(
    (featureId: string, repick: boolean) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId, { repick });
    },
    [editor, command, endModes],
  );
  const edit = useCallback((featureId: string) => open(featureId, false), [open]);
  const repick = useCallback((featureId: string) => open(featureId, true), [open]);

  // The edges are chosen with clicks: a click on a chosen edge (or on the face the chamfer made from it) takes it out, another edge joins the active set.
  // The hover marks the whole chain the click would chamfer.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(["edge", "face"]);
    viewport.setHoverExpander((ref) => {
      const world = command.pickWorld();
      return world ? chainHover(() => shown.current, () => world)(ref) : [];
    });
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const result: EdgePick = command.pickEdge(hit.ref, shown.current);
      if (result in REFUSAL_KEY) {
        showStatus({ text: t(REFUSAL_KEY[result as keyof typeof REFUSAL_KEY]), tone: "warning" });
        return;
      }
      if (result !== "added") return;
      // A chain of several edges is chosen as a whole: say so, so the extra edges do not come as a surprise.
      const world = command.pickWorld();
      const found = world ? baseEdgeOf(hit.ref, shown.current, world) : null;
      if (!world || !found || "refusal" in found || found.ref.kind !== "edge") return;
      const { bodyId, edgeId } = found.ref;
      const body = world.base.find((b) => b.id === bodyId);
      const count = body ? chainSize(body, edgeId) : 1;
      if (count > 1) showStatus({ text: t("steps.chamfer.chainNote", { count }), tone: "info" });
    });
    return () => {
      off();
      viewport.setHoverExpander(null);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it: the edge, or the chamfer face made from it.
  const { sets, baseReady } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const world = command.pickWorld();
    view.setSelection(world ? setMarks(sets, modelView.bodies, world) : []);
  }, [viewportRef, running, command, sets, baseReady, modelView.bodies]);

  // The largest value of every number of every set for its edges, each searched along its own value with the others as they stand: the
  // first distance (every kind has it), the second distance of two distances and the angle of a distance and an angle. The answer of one depends on the
  // other number (the second distance that fits a first of 8 mm is another than the one that fits 2 mm), so it is searched again when that one changes.
  const length: LimitFormat = useMemo(() => ({ kind: "length", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const angle: LimitFormat = useMemo(() => ({ kind: "angle", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const items = state.sets.flatMap((s, i) => (["distance", ...(s.kind === "twoDistances" ? (["distance2"] as const) : s.kind === "distanceAngle" ? (["angle"] as const) : [])] as const).map((field) => ({ set: i, field })));
  const formats = items.map((it) => (it.field === "angle" ? angle : length));
  const answers = useMaxValues(
    model.maxValues,
    modelView,
    running ? state.featureId : null,
    items.map((it, k) => (running && state.sets[it.set]!.edges.length > 0 ? { field: `sets[${it.set}].${it.field}`, isolate: `sets[${it.set}].edges`, direction: "up" as const, tolerance: limitTolerance(formats[k]!) } : null)),
  );
  const limits = {
    answers: items.map((_, k) => ({ up: answers[k] ?? null })),
    values: items.map((it) => {
      const read = readField(state.sets[it.set]!.form[it.field], it.field === "angle" ? "angle" : "length", { settings: doc.settings, decimalComma, scope: () => scope(state.featureId, it.set, it.field) });
      return read.ok ? read.quantity.value : null;
    }),
  };
  const limitUi = useSetLimitUi({ viewport, t, limits, format: formats, testId: "chamfer-limit-mark" });
  // The limits of a set by field, for its dialog.
  const setLimits = state.sets.map((_, i): ChamferSetLimits => {
    const out: ChamferSetLimits = {};
    items.forEach((it, k) => {
      if (it.set === i) out[it.field] = { answers: limits.answers[k]!, value: limits.values[k] ?? null, hot: limitUi.hot(k), onHover: (on: boolean) => limitUi.onHover(k, on) };
    });
    return out;
  });

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const nothingChosen = state.sets.every((s) => s.edges.length === 0);
  const overlay = running ? (
    <>
      {nothingChosen ? <PickHint testId="chamfer-pick-hint" glyph={CHAMFER_GLYPH} text={t("steps.chamfer.pickHint")} keyLabel={t("steps.chamfer.pickHintKey")} /> : null}
      <ChamferPanel
        command={command}
        state={state}
        doc={doc}
        limits={setLimits}
      />
      {limitUi.mark}
    </>
  ) : null;

  return {
    type: "chamfer",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "chamfer" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "chamfer", useCommand: useChamferStep });
