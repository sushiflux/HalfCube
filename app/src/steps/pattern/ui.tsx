// The pattern command in the main window: everything that wires it to the window. Its start from the toolbar (selected bodies are where it
// starts), the pick of objects, directions, the axis and the path in the 3D view, what is chosen marked in the view, Esc, and the dialog. The
// window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means follows the dialog: with "Körper" a click on a body chooses it, with "Schritte" a click on a face chooses the step that
// made it (the step its persistent name starts with, so a face of an earlier copy names the step that was copied). A line of a sketch, an edge
// or a construction axis is a direction or the axis (the pick rules of the construction dialogs, steps/construction-common/pick.ts), or, with
// the layout "Pfad", the next curve of the path.
//
// The copies of the preview can be clicked as well: a click on a face of a copy leaves its place out of the pattern (the copy goes), a click on the
// outline that stands in its place copies it again. The view lets the preview be picked for as long as the dialog is open and marks every face of
// the copy under the pointer (the copy is told by the place in the names of its faces, pattern-skip.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import { i18n } from "../../i18n/runtime.ts";
import { bodyNameOf, stepNameOf } from "../common/geom-words.ts";
import { featureNames } from "../../model/index.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { datumPick, type DatumPickRefusal } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { PATTERN_GLYPH } from "./glyphs.ts";
import { PatternPanel } from "./PatternPanel.tsx";
import { PatternCommand, type CommittedStep } from "./pattern-command.ts";
import type { FieldKey } from "./pattern-form.ts";
import { directionSlot, pathCurveOf, sameRef, stepOfFace } from "./pattern-pick.ts";
import { copyOfFace, facesOfCopy } from "./pattern-skip.ts";
import { hostOf } from "./pattern-start.ts";

const REFUSAL_KEY = {
  faceUnsuitable: "steps.pattern.faceUnsuitable",
  edgeNotStraight: "steps.pattern.edgeNotStraight",
  unknown: "steps.pattern.referenceWrongKind",
  wrongKind: "steps.pattern.referenceWrongKind",
} as const satisfies Readonly<Record<DatumPickRefusal, string>>;

function usePatternStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.pattern.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new PatternCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: FieldKey) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = doc.components.some((c) => c.bodies.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.pattern.noBody") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    // Bodies selected in the view are what the dialog opens with.
    const bodies = viewSelectionRef.current.flatMap((e) => (e.kind === "body" ? [e.bodyId] : []));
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

  // ---- the 3D view: objects, directions, axis and path to pick, what is chosen ---------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline, committed: doc.components });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline, committed: doc.components };
  }, [modelView.bodies, doc.timeline, doc.components]);
  const { source, layout } = state;
  useEffect(() => {
    if (!viewport || !running) return;
    // A face in both cases: for a pattern of bodies it stands for its body, for a pattern of steps for the step that made it. (A host that
    // restricts the kinds gets plain face refs from the view, never body refs, so "body" alone would make no body clickable.) Lines, edges and
    // construction axes are the directions, the axis or the path.
    viewport.setPickKinds(["face", "edge", "sketch", "construction"]);
    // The copies are made by the preview: they can be hovered and clicked, and a hover marks the whole copy.
    viewport.setPreviewPickable(true);
    viewport.setHoverExpander((ref) => {
      const now = command.getState();
      if ((ref.kind !== "face" && ref.kind !== "edge") || now.featureId === null) return [];
      const copy = copyOfFace(ref, world.current.bodies, now.featureId, now.ghostId);
      return copy ? facesOfCopy(copy.place, copy.ghost && now.ghostId !== null ? now.ghostId : now.featureId, world.current.bodies) : [];
    });
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const ref = pick.ref;
      if (ref.kind === "face" || ref.kind === "edge") {
        const now = command.getState();
        const copy = now.featureId === null ? null : copyOfFace(ref, world.current.bodies, now.featureId, now.ghostId);
        if (copy) {
          if (command.toggleSkipped(copy.place) === "last") warn("steps.pattern.skippedLast");
          return;
        }
        // A body only the preview has (a copy of this step) is no object to copy and has no edge to take as a direction.
        const known = world.current.committed.some((c) => c.bodies.some((b) => b.id === ref.bodyId));
        if (!known) return;
      }
      if (ref.kind === "body") {
        command.toggleObject(ref.bodyId);
        return;
      }
      if (ref.kind === "face" && source === "bodies") {
        command.toggleObject(ref.bodyId);
        return;
      }
      if (ref.kind === "face") {
        const step = stepOfFace(ref, world.current.bodies, world.current.timeline);
        if (step) command.toggleObject(step);
        else warn("steps.pattern.objectNoStep");
        return;
      }
      if (layout === "path") {
        const curve = pathCurveOf(ref, world.current.bodies, world.current.timeline);
        if (curve) command.togglePathCurve(curve);
        else warn("steps.pattern.pathWrongKind");
        return;
      }
      const found = datumPick(ref, world.current);
      if ("refusal" in found) {
        warn(REFUSAL_KEY[found.refusal]);
        return;
      }
      if (!found.asAxis) {
        warn("steps.pattern.referenceWrongKind");
        return;
      }
      if (layout === "circular") {
        command.setReference("axis", sameRef(found.asAxis, command.getState().axis) ? null : found.asAxis);
        return;
      }
      const to = directionSlot(command.getState(), found.asAxis);
      command.setReference(to.slot, to.ref);
    });
    return () => {
      off();
      viewport.setPreviewPickable(false);
      viewport.setHoverExpander(null);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, source, layout, command, showStatus, t]);

  // The copies that are left out stand in the view as outlines of the copies they would be (the ghost step of the preview).
  const { ghostBodies } = state;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPreviewOutline(ghostBodies);
  }, [viewport, running, ghostBodies]);
  useEffect(() => {
    if (!viewport || !running) return;
    return () => viewport.setPreviewOutline([]);
  }, [viewport, running]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it. Steps have nothing of their own to mark.
  const { objects, direction1, direction2, axis, path } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = source === "bodies" ? objects.map((id) => ({ kind: "body", bodyId: id })) : [];
    const refs = layout === "rectangular" ? [direction1, direction2] : layout === "circular" ? [axis] : path;
    for (const r of refs) {
      const e = r ? entityOfGeom(r, modelView.bodies) : null;
      if (e) marked.push(e);
    }
    view.setSelection(marked);
  }, [viewportRef, running, source, layout, objects, direction1, direction2, axis, path, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- what the dialog shows ------------------------------------------------------------------------------------------------

  const objectTexts = useMemo(
    () =>
      objects.map((id) =>
        source === "bodies" ? bodyNameOf(i18n.getState().t, doc, id) : stepNameOf(i18n.getState().t, doc, id),
      ),
    [objects, source, doc],
  );

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.objects.length === 0 ? <PickHint testId="pattern-pick-hint" glyph={PATTERN_GLYPH[state.layout]} text={t("steps.pattern.pickHint")} keyLabel={t("steps.pattern.pickHintKey")} /> : null}
      <PatternPanel command={command} state={state} doc={doc} objectTexts={objectTexts} />
    </>
  ) : null;

  return {
    type: "pattern",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "pattern", glyph: PATTERN_GLYPH[state.layout] } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "pattern", useCommand: usePatternStep });
