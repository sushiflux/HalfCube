// The silhouette split command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are
// what it starts with), the choice of the faces or the body and of the view direction with clicks in the 3D view, what is chosen marked in the view,
// Esc, and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the row that is lit: for the faces a face joins the choice or leaves it (also a piece of a chosen face in the preview,
// split-common/faces.ts); for the body a face or a body chooses the body; for the direction a plane or a flat face (its normal), an axis, a round face
// (its axis), a straight edge or a sketch line becomes the direction. A second click on the chosen direction takes it out again.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { bodiesBefore } from "../../document/extrude-input.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import type { BodyFaceRef, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { DIRECTION_PICK_KINDS, entityKindsOf, PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { SplitCommand, type CommittedStep } from "../split-common/command.ts";
import { shownFaceName, shownFacesOf, toggledFaces } from "../split-common/faces.ts";
import { viewDirectionOf } from "../split-common/tools.ts";
import { SplitSilhouettePanel } from "./Dialog.tsx";
import { SPLIT_SILHOUETTE_GLYPH } from "./spec.ts";
import { commandKind, defaultDraft, hostOf } from "./start.ts";

const DIRECTION_KINDS = entityKindsOf(DIRECTION_PICK_KINDS);

const sameRef = (a: GeomRef | null, b: GeomRef | null): boolean => a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

/** The chosen faces are read by their own names here (shownFaceName). */
const NO_FACES: readonly BodyFaceRef[] = [];

function useSplitSilhouetteStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.splitSilhouette.stepName", { n }) });
    return new SplitCommand(commandKind(host), "target", {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  // Further faces are chosen on the previewed body, where a chosen face shows as its pieces.
  const { shown, refuses } = usePreviewPicks(ctx, running, state.featureId, NO_FACES);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.splitSilhouette.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // The faces that are selected in the view (of the first one's body) are what the dialog opens with.
    const offered = bodiesBefore(doc, null, model.document.activeComponent);
    const faces = viewSelectionRef.current.flatMap((e: EntityRef) => {
      if (e.kind !== "face" || !offered.includes(e.bodyId)) return [];
      const name = shownFaceName(modelView.bodies, e.bodyId, e.faceId, doc.timeline);
      return name === null ? [] : [{ body: e.bodyId, face: name }];
    });
    command.begin(defaultDraft(faces.filter((f) => f.body === faces[0]?.body)));
  }, [editor, command, endModes, viewSelectionRef, doc, modelView.bodies, model]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: what a click means for the row that is lit, what is chosen ----------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, doc });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, doc };
  }, [modelView.bodies, doc]);
  const target = state.active;
  const scope = state.draft?.scope ?? "faces";
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(target === "direction" ? [...DIRECTION_KINDS] : scope === "body" ? ["face", "body"] : ["face"]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref: EntityRef = hit.ref;
      const now = command.getState();
      const draft = now.draft;
      if (!draft) return;
      const { bodies, doc: current } = world.current;
      if (now.active === "direction") {
        if (refuses(ref)) return;
        const direction = viewDirectionOf(ref, { bodies: shown(), timeline: current.timeline });
        if (!direction) {
          warn("steps.splitSilhouette.directionWrongKind");
          return;
        }
        // A second click on the chosen direction takes it out again.
        command.update({ direction: sameRef(direction, draft.direction) ? null : direction });
        return;
      }
      if (ref.kind !== "face" && ref.kind !== "body") {
        warn("steps.splitSilhouette.bodyWrongKind");
        return;
      }
      if (!bodiesBefore(current, now.mode === "edit" ? now.featureId : null, model.document.activeComponent).includes(ref.bodyId)) {
        warn("steps.splitSilhouette.bodyNotBefore");
        return;
      }
      if (draft.scope === "body") {
        command.update({ body: ref.bodyId }, draft.direction === null ? "direction" : undefined);
        return;
      }
      if (ref.kind !== "face") return;
      const name = shownFaceName(bodies, ref.bodyId, ref.faceId, current.timeline);
      if (name === null) {
        warn("steps.splitSilhouette.faceUnknown");
        return;
      }
      const toggle = toggledFaces(draft.faces, { body: ref.bodyId, face: name }, { bodies, faceId: ref.faceId });
      if ("refusal" in toggle) {
        warn("steps.splitSilhouette.faceOtherBody");
        return;
      }
      command.update({ faces: toggle.faces });
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, target, scope, command, shown, refuses, showStatus, t, model]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const draft = state.draft;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running || !draft) return;
    const marked: EntityRef[] = draft.scope === "body" ? (draft.body === null ? [] : [{ kind: "body", bodyId: draft.body }]) : [...shownFacesOf(modelView.bodies, draft.faces)];
    const direction = draft.direction ? entityOfGeom(draft.direction, modelView.bodies) : null;
    if (direction) marked.push(direction);
    view.setSelection(marked);
  }, [viewportRef, running, draft, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const hint = !draft
    ? null
    : state.active === "target" && draft.scope === "faces" && draft.faces.length === 0
      ? "steps.splitSilhouette.pickHintFaces"
      : state.active === "target" && draft.scope === "body" && draft.body === null
        ? "steps.splitSilhouette.pickHintBody"
        : state.active === "direction" && draft.direction === null
          ? "steps.splitSilhouette.pickHintDirection"
          : null;
  const overlay = running ? (
    <>
      {hint !== null ? <PickHint testId="splitSilhouette-pick-hint" glyph={SPLIT_SILHOUETTE_GLYPH} text={t(hint)} keyLabel={t("steps.splitSilhouette.pickHintKey")} /> : null}
      <SplitSilhouettePanel command={command} state={state} doc={doc} />
    </>
  ) : null;

  return {
    type: "splitSilhouette",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "splitSilhouette" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "splitSilhouette", useCommand: useSplitSilhouetteStep });
