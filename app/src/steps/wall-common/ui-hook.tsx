// The wall commands in the main window: everything that wires one of them (rib, web) to the window. Its start from the toolbar, the choice of the
// curves by clicks on sketch curves in the 3D view, Esc, and the dialog. The window itself only knows "a function command is running"
// (steps/ui-types.ts). The two kinds differ only in their table row (spec.ts), so one hook serves both.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { WallCommand } from "./command.ts";
import { CHAIN_PICK_KINDS } from "../common/chain-pick.ts";
import { curvePick, entityOfCurve, type CurveRefusal } from "./curves.ts";
import { WallPanel } from "./Dialog.tsx";
import type { WallField } from "./form.ts";
import { WALLS, type WallType } from "./spec.ts";
import { hostOf } from "./start.ts";

const REFUSAL_KEY = { closed: "steps.wall.curveClosed", notUsable: "steps.wall.curveNotUsable", otherSketch: "steps.wall.curveOtherSketch" } as const satisfies Record<CurveRefusal, string>;

function useWallStep(type: WallType, ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const host = hostOf(model, { step: (kind, n) => i18n.getState().t(`steps.${kind}.stepName`, { n }) });
    return new WallCommand(type, host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace, type]);

  const onCommitted = useCallback((step: { featureId: string }) => selectStep(step.featureId, null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: WallField) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  // What the picks read: the bodies the view shows and the steps of the document (a body edge is named by its persistent name at once).
  // A wall may run along a curve a sketch projects from a body: the view draws those while the command runs (MainWindow), and a click on one names it by
  // its id (model/projected-curves.ts numbers them for the view).
  const projectedOf = useCallback((sketchId: string) => modelView.steps.find((s) => s.featureId === sketchId)?.projected, [modelView.steps]);
  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline, projected: projectedOf });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline, projected: projectedOf };
  }, [modelView.bodies, doc.timeline, projectedOf]);

  const hasBody = bodiesBefore(doc, null, model.document.activeComponent).length > 0;
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.wall.noBody") : null;

  /** What a selection stands for at the start: sketch curves of one sketch (the curves), a body or a part of one (the body). */
  const startChoice = useCallback((): { curves: GeomRef[]; body: string | null } => {
    const snapshot = model.document.getSnapshot();
    const curves: GeomRef[] = [];
    let body: string | null = null;
    for (const entity of viewSelectionRef.current) {
      if (entity.kind === "sketch") {
        const found = curvePick(entity, { ...world.current, timeline: snapshot.timeline }, curves);
        if ("geom" in found) curves.push(found.geom);
      } else if (entity.kind === "body" || entity.kind === "face" || entity.kind === "edge") {
        body ??= entity.bodyId;
      }
    }
    const offered = bodiesBefore(snapshot, null, model.document.activeComponent);
    // One body to join to is the usual case and needs no choice; with several, the selected one, else the first.
    return { curves, body: body !== null && offered.includes(body) ? body : (offered[0] ?? null) };
  }, [model, viewSelectionRef]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    const chosen = startChoice();
    command.begin(chosen.curves, chosen.body);
  }, [editor, command, endModes, startChoice]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // The curves are chosen with clicks, in any order: a click on a curve of a sketch or an edge of a body chooses it, another click takes it out again.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds([...CHAIN_PICK_KINDS]);
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const found = curvePick(hit.ref, { ...world.current, timeline: model.document.getSnapshot().timeline }, command.getState().curves);
      if ("refusal" in found) {
        showStatus({ text: t(REFUSAL_KEY[found.refusal]), tone: "warning" });
        return;
      }
      command.toggleCurve(found.geom);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, model, showStatus, t]);

  // The chosen curves are marked in the view, so the user sees what the wall runs along (as far as the shown model has them).
  const curves = state.curves;
  const shownBodies = modelView.bodies;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setSelection(curves.flatMap((c) => entityOfCurve(c, shownBodies, projectedOf) ?? []));
  }, [viewport, running, curves, shownBodies, projectedOf]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.curves.length === 0 ? <PickHint testId={`${type}-pick-hint`} glyph={WALLS[type].glyph} text={t("steps.wall.pickHint")} keyLabel={t("steps.wall.pickHintKey")} /> : null}
      <WallPanel type={type} command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type,
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

/** The UI module of a wall kind (steps/<kind>/ui.tsx default-exports it). */
export const defineWallUi = (type: WallType) => defineStepUi({ type, useCommand: (ctx) => useWallStep(type, ctx) });
