// The draft command in the main window: everything that wires it to the window. Its start from the toolbar (the faces that are selected are what it
// starts with), the choice of the faces, the neutral plane and the pull direction with clicks in the 3D view, what is chosen marked in the view, Esc,
// and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
//
// What a click means depends on the row of the dialog that is aimed at (state.target): for the faces a face of the view joins the choice or leaves
// it; for the neutral plane a flat face, an origin plane or a construction plane becomes the plane; for the pull direction a plane (its normal), an
// axis, a straight edge or a sketch line becomes the direction (a second click on the chosen one puts the direction back to the neutral plane's).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { BodyFaceRef, GeomRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { faceByName } from "../../screens/main/profile-bridge.ts";
import { DIRECTION_PICK_KINDS, entityKindsOf, PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { usePreviewPicks } from "../common/use-preview-pick.ts";
import type { LimitFormat } from "../common/max-value-texts.ts";
import { useFieldLimits } from "../common/use-limit-ui.tsx";
import { datumPick } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { DraftCommand, type CommittedStep } from "./command.ts";
import { DraftPanel } from "./Dialog.tsx";
import { fieldPath, readForm, type AngleKey } from "./form.ts";
import { DRAFT_GLYPH, type DraftTarget } from "./spec.ts";
import { hostOf } from "./start.ts";

/** The kinds of thing the view offers for the click of each row. */
const NEUTRAL_KINDS = entityKindsOf(["plane", "face"]);
const PULL_KINDS = entityKindsOf(DIRECTION_PICK_KINDS);
const PICK_KINDS: Readonly<Record<DraftTarget, readonly EntityRef["kind"][]>> = { faces: ["face"], neutral: NEUTRAL_KINDS, pull: PULL_KINDS };

const sameRef = (a: GeomRef | null, b: GeomRef | null): boolean => a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b));

function useDraftStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The name of a new step follows the language at the moment it is made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.draft.stepName", { n }) });
    return new DraftCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback(
    (featureId: string | null, key: AngleKey) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, fieldPath(key))),
    [model],
  );
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";
  const { bodies: shownBodies, face: faceOn, refuses } = usePreviewPicks(ctx, running, state.featureId, state.faces);

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !hasBody && !running ? t("steps.draft.noBody") : null;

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

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: what a click means for the row that is aimed at, what is chosen ------------------------------------------------

  const world = useRef({ bodies: shownBodies, doc });
  useEffect(() => {
    world.current = { bodies: shownBodies, doc };
  }, [shownBodies, doc]);
  const target = state.target;
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setPickKinds([...PICK_KINDS[target]]);
    const warn = (key: Parameters<typeof t>[0]) => showStatus({ text: t(key), tone: "warning" });
    const off = viewport.on("pick", (hit) => {
      if (!hit) return;
      const ref: EntityRef = hit.ref;
      if (refuses(ref)) return;
      const now = command.getState();
      if (now.target === "faces") {
        if (ref.kind !== "face") return;
        const face = faceOn(ref.bodyId, ref.faceId);
        if (!face) {
          // The shown model has just changed and has no such face any more.
          warn("steps.draft.faceNotNamed");
          return;
        }
        if (command.toggleFace({ body: ref.bodyId, face: face.name }) === "otherBody") warn("steps.draft.otherBody");
        return;
      }
      // The neutral plane and the pull direction are references of the same kinds a construction step takes; the pick is turned into the stored
      // reference at once, from the model the view shows now (datumPick).
      const picked = datumPick(ref, { bodies: world.current.bodies, timeline: world.current.doc.timeline });
      if (now.target === "neutral") {
        if ("refusal" in picked || !picked.asPlane) {
          warn("steps.draft.neutralWrongKind");
          return;
        }
        command.setNeutral(picked.asPlane);
        return;
      }
      // A body face is always read as a plane for a direction (document/kinds/geom-ref.ts directionWant), so a round face (which datumPick offers
      // as an axis) is no direction here: the engine would refuse it as "not planar" after the click.
      const direction = "refusal" in picked ? undefined : (picked.asPlane ?? (ref.kind === "face" ? undefined : picked.asAxis));
      if (!direction) {
        warn("steps.draft.pullWrongKind");
        return;
      }
      // A second click on the chosen direction puts it back to the neutral plane's normal.
      command.setPull(sameRef(direction, now.pull) ? null : direction);
    });
    return () => {
      off();
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, target, command, faceOn, refuses, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { faces, neutral, pull } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = faces.flatMap((f) => {
      const found = faceByName(shownBodies, f);
      return found ? [{ kind: "face" as const, bodyId: f.body, faceId: found.faceId }] : [];
    });
    for (const geom of [neutral, pull]) {
      const entity = geom ? entityOfGeom(geom, shownBodies) : null;
      if (entity) marked.push(entity);
    }
    view.setSelection(marked);
  }, [viewportRef, running, faces, neutral, pull, shownBodies]);

  // The largest angle for the chosen faces, of the first angle; below zero also the largest tilt outward. With both sides the second angle
  // has its own search, along its own value with the first angle as it stands (so each one's answer follows the other).
  const format: LimitFormat = useMemo(() => ({ kind: "angle", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const readCtx = { settings: doc.settings, decimalComma, scope: (key: AngleKey) => scope(state.featureId, key) };
  const first = running ? readForm(state.form, false, readCtx) : null;
  const second = running && state.twoSided ? readForm(state.form, true, readCtx) : null;
  const ready = running && state.faces.length > 0 && state.neutral !== null;
  const { limits, mark } = useFieldLimits({
    service: model.maxValues,
    view: modelView,
    featureId: state.featureId,
    fields: [
      { active: ready, field: "angle", isolate: "faces", down: "whenNegative", value: first?.ok ? first.angle.value : null },
      { active: ready && state.twoSided, field: "twoSided.angle2", isolate: "faces", down: "whenNegative", value: second?.ok ? (second.angle2?.value ?? null) : null },
    ],
    format,
    viewport,
    t,
    testId: "draft-limit-mark",
  });

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const hint = state.target === "faces" && state.faces.length === 0 ? "steps.draft.pickHintFaces" : state.target === "neutral" && state.neutral === null ? "steps.draft.pickHintNeutral" : null;
  const overlay = running ? (
    <>
      {hint ? <PickHint testId="draft-pick-hint" glyph={DRAFT_GLYPH} text={t(hint)} keyLabel={t("steps.draft.pickHintKey")} /> : null}
      <DraftPanel command={command} state={state} doc={doc} limits={{ angle: limits[0]!, angle2: limits[1]! }} />
      {mark}
    </>
  ) : null;

  return {
    type: "draft",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "draft" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "draft", useCommand: useDraftStep });
