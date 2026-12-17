// The shell command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are the open
// ones, a selected body is hollowed out closed), the choice of open faces by clicks in the 3D view, the open faces marked in the view, Esc, and the
// dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// While the dialog is open the view shows the preview, a body that is already hollow: its faces are translated back to the faces of the body before
// the step (pick.ts), so a click on an inner wall opens that wall and a click on the ring an opening left closes it again.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { BodyFaceRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { usePreviewPickable } from "../common/use-preview-pick.ts";
import { limitTolerance, type LimitFormat } from "../common/max-value-texts.ts";
import { useLimitUi } from "../common/use-limit-ui.tsx";
import { useMaxValues } from "../common/use-max-value.ts";
import { readForm } from "./form.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { ShellCommand, type CommittedStep } from "./command.ts";
import { ShellPanel } from "./Dialog.tsx";
import { openFaceOf, shownOfOpenFaces } from "./pick.ts";
import { SHELL_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

function useShellStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.shell.stepName", { n }) });
    return new ShellCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, ["thickness"])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  // Further edges and faces are chosen on the previewed body; what a click on it means is translated (pick-world.ts, pick.ts).
  usePreviewPickable(viewport, running);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.shell.noBody") : null;

  /** What is selected in the view: its faces (of the first one's body) are the open ones; else a selected body is hollowed out closed. */
  const selection = useCallback((): { body: string | null; openFaces: BodyFaceRef[] } => {
    const chosen = viewSelectionRef.current;
    const faces = chosen.flatMap((e: EntityRef) => {
      if (e.kind !== "face") return [];
      const found = faceLookup(e.bodyId, e.faceId);
      return found ? [{ body: e.bodyId, face: found.name }] : [];
    });
    const first = faces[0]?.body;
    if (first) return { body: first, openFaces: faces.filter((f) => f.body === first) };
    const body = chosen.find((e): e is Extract<EntityRef, { kind: "body" }> => e.kind === "body");
    return { body: body?.bodyId ?? null, openFaces: [] };
  }, [viewSelectionRef, faceLookup]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(selection());
  }, [editor, command, endModes, selection]);

  /** Opens an existing step; with `repick` its open faces are cleared at once (the menu entry of a step whose faces are lost). */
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

  // The bodies the view shows (the preview included) and the timeline, read when a click comes, not when the hook renders.
  const shown = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    shown.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);

  // The open faces are chosen with clicks: a click on an open face (or the ring it left) closes it, a click on another face of the body (or on an
  // inner wall) opens it.
  const featureId = state.featureId;
  useEffect(() => {
    if (!viewport || !running || featureId === null) return;
    viewport.setPickKinds(["face"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit || hit.ref.kind !== "face") return;
      const found = openFaceOf(hit.ref, shown.current.bodies, { featureId, timeline: shown.current.timeline });
      if ("refusal" in found) {
        if (found.refusal === "madeByStep") showStatus({ text: t("steps.shell.rimNotFace"), tone: "warning" });
        else if (found.refusal === "madeLater") showStatus({ text: t("steps.shell.faceLater"), tone: "warning" });
        return;
      }
      if (command.toggleFace(found.face) === "otherBody") showStatus({ text: t("steps.shell.otherBody"), tone: "warning" });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, featureId, command, showStatus, t]);

  // What is open is marked in the view (the selection look), as far as the shown model has it: an open face the walls cut into a ring keeps its
  // name, an opening that is gone entirely has nothing left to mark.
  const { openFaces } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    view.setSelection(shownOfOpenFaces(openFaces, modelView.bodies));
  }, [viewportRef, running, openFaces, modelView.bodies]);

  // The largest wall thickness for the chosen body and faces: searched once the preview of the step has been answered.
  const format: LimitFormat = useMemo(() => ({ kind: "length", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const [answer = null] = useMaxValues(model.maxValues, modelView, running ? featureId : null, [running && state.body !== null ? { field: "thickness", direction: "up", tolerance: limitTolerance(format) } : null]);
  const read = running ? readForm(state.form, { settings: doc.settings, decimalComma, scope: () => scope(featureId) }) : null;
  const value = read?.ok ? read.thickness.value : null;
  const limit = useLimitUi({ viewport, t, answers: { up: answer }, value, format, testId: "shell-limit-mark" });

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.body === null ? <PickHint testId="shell-pick-hint" glyph={SHELL_GLYPH} text={t("steps.shell.pickHint")} keyLabel={t("steps.shell.pickHintKey")} /> : null}
      <ShellPanel command={command} state={state} doc={doc} limit={{ answers: { up: answer }, value, hot: limit.hot, onHover: limit.onHover }} />
      {limit.mark}
    </>
  ) : null;

  return {
    type: "shell",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "shell" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "shell", useCommand: useShellStep });
