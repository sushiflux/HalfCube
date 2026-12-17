// The fillet command in the main window: everything that wires it to the window. Its start from the toolbar (the edges that are selected are what its
// first set starts with), the choice of the edges with clicks in the 3D view (a whole tangent chain at a time, edge-chain.ts), the hover that shows the
// chain before the click, what the sets round marked in the view, Esc, the dialog, and the requests of "Drücken/Ziehen" to open a step with the set of
// a pressed fillet face (describe.ts). The window itself only knows "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { i18n } from "../../i18n/runtime.ts";
import type { BodyView } from "../../model/editors.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { edgesOfSelection, type ChainBody } from "../common/edge-chain.ts";
import { usePreviewPickable } from "../common/use-preview-pick.ts";
import { limitTolerance, type LimitFormat } from "../common/max-value-texts.ts";
import { useSetLimitUi } from "../common/use-limit-ui.tsx";
import { useMaxValues } from "../common/use-max-value.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { FilletCommand, type CommittedStep } from "./command.ts";
import { subscribeFilletEditRequests, takeFilletEditRequest } from "./describe.ts";
import { FilletPanel, type FilletLimit } from "./Dialog.tsx";
import { fieldPath, pointKey, pointOfKey, readRadius, type FieldKey } from "./form.ts";
import type { SetState } from "./command.ts";
import { pickRefusalKey } from "./messages.ts";
import { chainHover, setMarks } from "./pick-world.ts";
import { FILLET_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

/** The bodies the view shows as the base of new picks (preview bodies have no stored names yet). */
const chainBodies = (bodies: readonly BodyView[]): ChainBody[] => bodies.filter((b) => !b.preview).map((b) => ({ id: b.id, edges: b.edges, preview: false }));

function useFilletStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.fillet.stepName", { n }) });
    return new FilletCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback(
    (featureId: string | null, set: number, key: FieldKey) => {
      const path = fieldPath(set, key);
      return documentScope(model.document.getSnapshot(), featureId === null || path === null ? undefined : fieldSlotId(featureId, path));
    },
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

  const hasBody = modelView.bodies.some((b) => !b.preview && b.edges.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.fillet.noBody") : null;

  // The bodies the view shows, read at the moment of a click or a hover (the shown model changes with each preview).
  const shownRef = useRef(modelView.bodies);
  useEffect(() => {
    shownRef.current = modelView.bodies;
  }, [modelView.bodies]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // The model as it is now is the body before the new step: the edges a click can choose, and the selected edges the first set starts with.
    const base = chainBodies(shownRef.current);
    command.begin({ edges: edgesOfSelection(viewSelectionRef.current, base), base });
  }, [editor, command, endModes, viewSelectionRef]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  const repick = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId, { repick: true });
    },
    [editor, command, endModes],
  );

  // "Drücken/Ziehen" on a fillet face asks for its step with the face's set (describe.ts). A request while a command runs is dropped: the window runs one.
  useEffect(
    () =>
      subscribeFilletEditRequests(() => {
        const request = takeFilletEditRequest();
        if (!request || editor || command.active) return;
        endModes();
        command.edit(request.featureId, { ...(request.set !== null ? { set: request.set } : {}), ...(request.edge !== null ? { edge: request.edge } : {}) });
      }),
    [command, editor, endModes],
  );

  // ---- the 3D view: a click chooses an edge (its chain) or takes it out, the hover shows the chain, the sets are marked --------------------

  useEffect(() => {
    if (!viewport || !running) return;
    // Edges, and faces for the fillet faces of the preview (a click on one takes its edge out again).
    viewport.setPickKinds(["edge", "face"]);
    viewport.setHoverExpander(chainHover(() => shownRef.current, () => command.pickWorld()));
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref: EntityRef = hit.ref;
      const pick = command.pickEdge(ref, shownRef.current);
      // A plain face of the body is no answer to "choose an edge": it is ignored without a word, every other refusal says why.
      if (pick === "notEdge" && ref.kind === "face") return;
      const key = pickRefusalKey(pick);
      if (key) showStatus({ text: t(key), tone: "warning" });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setHoverExpander(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t]);

  // What the sets round is marked in the view (the selection look): the edges while they are there, the fillet faces the preview made from them.
  const { sets, baseReady } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const world = command.pickWorld();
    view.setSelection(world ? setMarks(sets, modelView.bodies, world) : []);
  }, [viewportRef, running, sets, baseReady, modelView.bodies, command]);

  // The largest radius of every set for its edges: one search per number that is a radius, each along its own value with the other numbers
  // as they stand. The same radius everywhere: that radius. Linear: the larger of the two ends (the one that reaches the limit first), with the other end
  // as it is. Support points: the radius at the ends and the radius of every point, each by itself (the answer of one depends on the others, so it is
  // searched again when another changes).
  const format: LimitFormat = useMemo(() => ({ kind: "length", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const tolerance = limitTolerance(format);
  const radiusOf = (s: SetState, i: number, key: FieldKey) => {
    const point = pointOfKey(key);
    const form = point ? s.form.points[point.k]?.radius : key === "end" ? s.form.end : s.form.radius;
    if (!form) return null;
    const read = readRadius(form, { settings: doc.settings, decimalComma, scope: scope(state.featureId, i, key) });
    return read.ok ? read.value.value : null;
  };
  const items = state.sets.flatMap((s, i): { set: number; key: FieldKey }[] => {
    if (s.edges.length === 0) return [];
    if (s.mode === "constant") return [{ set: i, key: "radius" }];
    if (s.mode === "linear") return [{ set: i, key: (radiusOf(s, i, "end") ?? 0) > (radiusOf(s, i, "radius") ?? 0) ? "end" : "radius" }];
    return [{ set: i, key: "radius" }, ...s.form.points.map((_, k) => ({ set: i, key: pointKey(k, "radius") }))];
  });
  const pathOf = (set: number, key: FieldKey) => {
    const point = pointOfKey(key);
    if (point) return `sets[${set}].variable.points[${point.k}].radius`;
    return key === "end" ? `sets[${set}].variable.end` : `sets[${set}].radius`;
  };
  const answers = useMaxValues(
    model.maxValues,
    modelView,
    running ? state.featureId : null,
    items.map((it) => (running ? { field: pathOf(it.set, it.key), isolate: `sets[${it.set}].edges`, direction: "up" as const, tolerance } : null)),
  );
  const limits = {
    answers: items.map((_, k) => ({ up: answers[k] ?? null })),
    values: items.map((it) => radiusOf(state.sets[it.set]!, it.set, it.key)),
  };
  const limitUi = useSetLimitUi({ viewport, t, limits, format, testId: "fillet-limit-mark" });
  const setLimits = state.sets.map((_, i): readonly FilletLimit[] => {
    const out: FilletLimit[] = [];
    items.forEach((it, k) => {
      if (it.set === i) out.push({ key: it.key, answers: limits.answers[k]!, value: limits.values[k] ?? null, hot: limitUi.hot(k), onHover: (on: boolean) => limitUi.onHover(k, on) });
    });
    return out;
  });

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const noEdge = state.sets.every((s) => s.edges.length === 0);
  const overlay = running ? (
    <>
      {noEdge ? <PickHint testId="fillet-pick-hint" glyph={FILLET_GLYPH} text={t("steps.fillet.pickHint")} keyLabel={t("steps.fillet.pickHintKey")} /> : null}
      <FilletPanel
        command={command}
        state={state}
        doc={doc}
        limits={setLimits}
      />
      {limitUi.mark}
    </>
  ) : null;

  return {
    type: "fillet",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "fillet" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "fillet", useCommand: useFilletStep });
