// The thicken command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are what it
// starts with), the choice of faces by clicks in the 3D view, the chosen faces marked in the view, Esc, and the dialog. The window itself only knows
// "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { BodyFaceRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { ThickenCommand, type CommittedStep } from "./command.ts";
import { ThickenPanel } from "./Dialog.tsx";
import { THICKEN_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

function useThickenStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.thicken.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new ThickenCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, ["thickness"])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  // A preview that becomes a body of its own lies over the body the faces are chosen on and lets the clicks through; any other stands in its place.
  const { bodies: shownBodies, face: faceOn, refuses } = usePreviewPicks(ctx, running && state.operation !== "newBody", state.featureId, state.faces);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.thicken.noBody") : null;

  /** The faces that are selected in the view (of the first one's body), so the dialog opens with them chosen. */
  const selectedFaces = useCallback((): BodyFaceRef[] => {
    const faces = viewSelectionRef.current.flatMap((e: EntityRef) => {
      if (e.kind !== "face") return [];
      const found = faceLookup(e.bodyId, e.faceId);
      return found ? [{ body: e.bodyId, face: found.name }] : [];
    });
    return faces.filter((f) => f.body === faces[0]?.body);
  }, [viewSelectionRef, faceLookup]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin(selectedFaces());
  }, [editor, command, endModes, selectedFaces]);

  /** Opens an existing step; with `repick` its faces are cleared at once (the menu entry of a step whose faces are lost). */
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

  // The faces are chosen with clicks: a click on a chosen face takes it out, another face of the same body joins it.
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(["face"]);
    const off = viewport.on("pick", (hit) => {
      if (!hit || hit.ref.kind !== "face") return;
      const bodyId = hit.ref.bodyId;
      // The new surface over a chosen face stands for that face: a click on it takes the face out again.
      const own = `${command.getState().featureId}:offset:`;
      const clicked = faceOn(bodyId, hit.ref.faceId)?.name;
      const covered = clicked?.startsWith(own) ? command.getState().faces.find((f) => f.body === bodyId && clicked.slice(own.length).replace(/#\d+$/, "") === f.face) : undefined;
      if (covered) {
        command.toggleFace(covered);
        return;
      }
      if (refuses(hit.ref)) return;
      const face = faceOn(bodyId, hit.ref.faceId);
      if (!face) {
        // The shown model has just changed and has no such face any more.
        showStatus({ text: t("steps.thicken.faceNotNamed"), tone: "warning" });
        return;
      }
      if (command.toggleFace({ body: bodyId, face: face.name }) === "otherBody") showStatus({ text: t("steps.thicken.otherBody"), tone: "warning" });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, command, faceOn, refuses, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { faces } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked = faces.flatMap((f) => {
      const found = faceByName(shownBodies, f);
      return found ? [{ kind: "face" as const, bodyId: f.body, faceId: found.faceId }] : [];
    });
    view.setSelection(marked);
  }, [viewportRef, running, faces, shownBodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.faces.length === 0 ? <PickHint testId="thicken-pick-hint" glyph={THICKEN_GLYPH} text={t("steps.thicken.pickHint")} keyLabel={t("steps.thicken.pickHintKey")} /> : null}
      <ThickenPanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "thicken",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "thicken" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "thicken", useCommand: useThickenStep });
