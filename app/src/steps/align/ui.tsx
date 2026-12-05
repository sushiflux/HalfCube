// The align command in the main window: everything that wires it to the window. Its start from the toolbar (the bodies that are selected are what it
// starts with), the choice of the bodies and of the two references in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window
// itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the dialog (steps/move/pick.ts alignClick): the field that is lit takes it (the first one still missing, or the one the
// user clicked); "to" takes the kind of geometry "from" is; Shift always chooses a body.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { bodyNameOf } from "../common/geom-words.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { alignClick, alignViewKinds, sameGeom, type PickRefusal } from "../move/pick.ts";
import { ALIGN_GLYPH } from "../move/spec.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { AlignCommand, type CommittedStep } from "./command.ts";
import { AlignPanel } from "./Dialog.tsx";
import { alignWantOf } from "./feature.ts";
import { alignMissing, alignTargetOf } from "./pick.ts";
import { hostOf } from "./start.ts";

const REFUSAL_KEY = {
  objectNeeded: "steps.align.pickObjectNeeded",
  axisWrongKind: "steps.align.pickGeometryWrong",
  pointWrongKind: "steps.align.pickGeometryWrong",
  kindMismatch: "steps.align.pickKindMismatch",
  unknown: "steps.align.pickGeometryWrong",
} as const satisfies Readonly<Record<PickRefusal, string>>;

const HINT_KEY = { objects: "pickHintObjects", from: "pickHintFrom", to: "pickHintTo" } as const;

function useAlignStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.align.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) }, "an align step");
    return new AlignCommand(host, {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = doc.components.some((c) => c.bodies.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.align.noBody") : null;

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
  const docRef = useRef(doc);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);

  const target = alignTargetOf(state);
  const want = state.from ? alignWantOf(doc, state.from) : null;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds(alignViewKinds(target, want));
    return () => viewport.setPickKinds(null);
  }, [viewport, running, target, want]);

  useEffect(() => {
    if (!viewport || !running) return;
    const off = viewport.on("pick", (pick, modifiers) => {
      if (!pick) return;
      const now = command.getState();
      const aimed = alignTargetOf(now);
      const wanted = now.from ? alignWantOf(docRef.current, now.from) : null;
      const result = alignClick(pick.ref, aimed, wanted, modifiers.shift, world.current);
      switch (result.kind) {
        case "object":
          command.toggleObject(result.body);
          break;
        case "geom":
          // A second click on the chosen reference takes it out again.
          if (result.target === "from") command.setFrom(sameGeom(result.geom, now.from) ? null : result.geom);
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
  const { objects, from, to } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = objects.map((id) => ({ kind: "body", bodyId: id }));
    for (const geom of [from, to]) {
      const entity = geom ? entityOfGeom(geom, modelView.bodies) : null;
      if (entity) marked.push(entity);
    }
    view.setSelection(marked);
  }, [viewportRef, running, objects, from, to, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- what the dialog shows -------------------------------------------------------------------------------------------------

  const objectTexts = useMemo(() => objects.map((id) => bodyNameOf(i18n.getState().t, doc, id)), [objects, doc]);

  const isActive = useCallback(() => command.active, [command]);
  const missing = running ? alignMissing(state) : null;
  const overlay = running ? (
    <>
      {missing !== null ? <PickHint testId="align-pick-hint" glyph={ALIGN_GLYPH} text={t(`steps.align.${HINT_KEY[missing]}`)} keyLabel={t("steps.align.pickHintKey")} /> : null}
      <AlignPanel command={command} state={state} doc={doc} objectTexts={objectTexts} />
    </>
  ) : null;

  return {
    type: "align",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "align" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "align", useCommand: useAlignStep });
