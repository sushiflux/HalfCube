// The offset face command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are
// what it starts with), the choice of faces by clicks in the 3D view, the chosen faces marked in the view, Esc, and the dialog. The window itself only
// knows "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { BodyFaceRef } from "../../document/types.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import type { LimitFormat } from "../common/max-value-texts.ts";
import { useFieldLimit } from "../common/use-limit-ui.tsx";
import { readForm } from "./form.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { OffsetFaceCommand, type CommittedStep } from "./command.ts";
import { OffsetFacePanel } from "./Dialog.tsx";
import { offsetFaceNames } from "./names.ts";
import { glyphOfTool } from "./spec.ts";
import { hostOf } from "./start.ts";

function useOffsetFaceStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, offsetFaceNames);
    return new OffsetFaceCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, ["distance"])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  const { bodies: shownBodies, face: faceOn, refuses } = usePreviewPicks(ctx, running, state.featureId, state.faces);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.offsetFace.noBody") : null;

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
      if (refuses(hit.ref)) return;
      const face = faceOn(hit.ref.bodyId, hit.ref.faceId);
      if (!face) {
        // The shown model has just changed and has no such face any more.
        showStatus({ text: t("steps.offsetFace.faceNotNamed"), tone: "warning" });
        return;
      }
      if (command.toggleFace({ body: hit.ref.bodyId, face: face.name }) === "otherBody") showStatus({ text: t("steps.offsetFace.otherBody"), tone: "warning" });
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

  // How far the faces can go out and in: both searches, the slider runs from the smallest to the largest distance.
  const format: LimitFormat = useMemo(() => ({ kind: "length", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const read = running ? readForm(state.form, { settings: doc.settings, decimalComma, scope: () => scope(state.featureId) }) : null;
  const { limit, mark } = useFieldLimit({
    service: model.maxValues,
    view: modelView,
    featureId: state.featureId,
    active: running && state.faces.length > 0,
    field: "distance",
    isolate: "faces",
    down: "always",
    format,
    value: read?.ok ? read.distance.value : null,
    viewport,
    t,
    testId: "offset-face-limit-mark",
  });

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.faces.length === 0 ? (
        <PickHint testId="offset-face-pick-hint" glyph={glyphOfTool(state.tool)} text={t("steps.offsetFace.pickHint")} keyLabel={t("steps.offsetFace.pickHintKey")} />
      ) : null}
      <OffsetFacePanel command={command} state={state} doc={doc} limit={limit} />
      {mark}
    </>
  ) : null;

  return {
    type: "offsetFace",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "offsetFace" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "offsetFace", useCommand: useOffsetFaceStep });
