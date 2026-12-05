// The move command in the main window: everything that wires it to the window. Its start from the toolbar (the bodies that are selected are what it
// starts with), the choice of the bodies and of the references in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window itself
// only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the dialog (pick.ts): the field that is lit takes it (the first one still missing, or the one the user clicked); a face
// stands for the body it belongs to wherever the field takes no face; Shift always chooses a body.
//
// THE SEAM FOR THE HANDLES: the step's UI also hands out its command (`MoveStepUi.command`). The arrows and rings of the view call
// setTranslation / setFree on it while a drag runs and when it ends; they own no values (see command.ts). `isMoveStepUi` finds it in the
// window's list of commands. The handles are wired here: the overlay below holds HandleLayer (HandleLayer.tsx), which hands the view its data
// (viewport.setMoveHandles) and listens to the `moveHandles` event.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { bodyNameOf } from "../common/geom-words.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { MoveCommand, type CommittedStep } from "./command.ts";
import { MovePanel } from "./Dialog.tsx";
import { HandleLayer } from "./HandleLayer.tsx";
import type { MoveField } from "./form.ts";
import { missingTarget, moveClick, moveViewKinds, pickTargetOf, sameGeom, type PickRefusal } from "./pick.ts";
import { MOVE_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

const REFUSAL_KEY = {
  objectNeeded: "steps.move.pickObjectNeeded",
  axisWrongKind: "steps.move.pickAxisWrong",
  pointWrongKind: "steps.move.pickPointWrong",
  kindMismatch: "steps.move.pickPointWrong",
  unknown: "steps.move.pickUnknown",
} as const satisfies Readonly<Record<PickRefusal, string>>;

const HINT_KEY = { objects: "pickHintObjects", axis: "pickHintAxis", from: "pickHintFrom", to: "pickHintTo" } as const;

/** What the window's list of commands holds for the move step: the usual command UI and the command itself, for the handles in the view. */
export type MoveStepUi = StepCommandUi & { readonly command: MoveCommand };

export const isMoveStepUi = (ui: StepCommandUi | undefined): ui is MoveStepUi => ui?.type === "move" && (ui as Partial<MoveStepUi>).command instanceof MoveCommand;

function useMoveStep(ctx: StepUiContext): MoveStepUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  // The names of new steps and bodies follow the language at the moment they are made. The unit and the names a formula may use are read from the
  // store at the moment a field is read, so the command always sees the document as it is then.
  const host = useMemo(() => hostOf(model, { step: (n) => i18n.getState().t("steps.move.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) }), [model]);
  const command = useMemo(
    // The language and the formula names follow in the effect below, before anything can be typed.
    () => new MoveCommand(host, { decimalComma: false, settings: () => host.store.getSnapshot().settings }, workspace),
    [host, workspace],
  );

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({
      decimalComma,
      settings: () => host.store.getSnapshot().settings,
      scope: (featureId, field: MoveField) =>
        documentScope(host.store.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, field === "angle" ? ["transform", "angle"] : ["transform", "vector", field])),
      onCommitted,
    });
  }, [command, host, decimalComma, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = doc.components.some((c) => c.bodies.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.move.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // Bodies (or faces of them) selected in the view are what the dialog opens with.
    const bodies = viewSelectionRef.current.flatMap((e: EntityRef) => (e.kind === "body" || e.kind === "face" ? [e.bodyId] : []));
    command.begin({ objects: [...new Set(bodies)] });
  }, [editor, command, endModes, viewSelectionRef]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: what is offered, what a click is, what is chosen ---------------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);

  const target = pickTargetOf(state);
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(moveViewKinds(target));
    return () => viewport.setPickKinds(null);
  }, [viewport, running, target]);

  useEffect(() => {
    if (!viewport || !running) return;
    const off = viewport.on("pick", (pick, modifiers) => {
      if (!pick) return;
      const now = command.getState();
      const result = moveClick(pick.ref, pickTargetOf(now), modifiers.shift, world.current);
      switch (result.kind) {
        case "object":
          command.toggleObject(result.body);
          break;
        case "geom":
          // A second click on the chosen reference takes it out again.
          if (result.target === "axis") command.setAxis(sameGeom(result.geom, now.axis) ? null : result.geom);
          else if (result.target === "from") command.setFrom(sameGeom(result.geom, now.from) ? null : result.geom);
          else command.setTo(sameGeom(result.geom, now.to) ? null : result.geom);
          break;
        case "refused":
          showStatus({ text: t(REFUSAL_KEY[result.why]), tone: "warning" });
          break;
      }
    });
    return () => {
      off();
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { objects, axis, from, to, kind } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = objects.map((id) => ({ kind: "body", bodyId: id }));
    const chosen = kind === "rotate" ? [axis] : kind === "pointToPoint" ? [from, to] : [];
    for (const geom of chosen) {
      const entity = geom ? entityOfGeom(geom, modelView.bodies) : null;
      if (entity) marked.push(entity);
    }
    view.setSelection(marked);
  }, [viewportRef, running, objects, axis, from, to, kind, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- what the dialog shows -------------------------------------------------------------------------------------------------

  const objectTexts = useMemo(() => objects.map((id) => bodyNameOf(i18n.getState().t, doc, id)), [objects, doc]);

  const isActive = useCallback(() => command.active, [command]);
  const missing = running ? missingTarget(state) : null;
  const overlay = running ? (
    <>
      {missing !== null ? <PickHint testId="move-pick-hint" glyph={MOVE_GLYPH} text={t(`steps.move.${HINT_KEY[missing]}`)} keyLabel={t("steps.move.pickHintKey")} /> : null}
      {/* The arrows and rings in the view: they read and write the dialog's numbers through the command. */}
      {viewport ? <HandleLayer viewport={viewport} command={command} state={state} bodies={modelView.bodies} doc={doc} /> : null}
      <MovePanel command={command} state={state} doc={doc} objectTexts={objectTexts} />
    </>
  ) : null;

  return {
    type: "move",
    command,
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "move" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "move", useCommand: useMoveStep });
