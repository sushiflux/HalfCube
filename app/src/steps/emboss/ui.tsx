// The emboss command in the main window: everything that wires it to the window. Its start from the toolbar (the areas and faces that are selected
// are what it starts with), the picks in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window itself only knows "a
// function command is running" (steps/ui-types.ts).
//
// One click serves the field its kind belongs to: an area of a sketch is a region, a face of a body is a target face, and a line of a sketch, a
// straight edge or a construction axis is the direction (the pick rules of the construction dialogs, steps/construction-common/pick.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { BodyFaceRef, ProfileRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { entityOf, faceByName, offeredProfiles, profileRefOf } from "../../screens/main/profile-bridge.ts";
import { profileNumber } from "../../screens/main/profile-catalogue.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { datumPick } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { EmbossCommand, type CommittedStep, type ToggleResult } from "./command.ts";
import { EmbossPanel } from "./Dialog.tsx";
import { EMBOSS_GLYPH } from "./spec.ts";
import { hostOf } from "./start.ts";

const REFUSAL_KEY: Readonly<Partial<Record<ToggleResult, string>>> = { otherSketch: "steps.emboss.otherSketch", otherBody: "steps.emboss.otherBody" };

function useEmbossStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, catalogue, editor, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const command = useMemo(() => {
    // The names of new steps follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.emboss.stepName", { n }) });
    return new EmbossCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, null), [selectStep]);
  const scope = useCallback((featureId: string | null) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, ["depth"])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const hasBody = modelView.bodies.some((b) => !b.preview && b.faces.length > 0);
  const unavailable = !engineReady
    ? t("main.toolbar.engineNotReady")
    : running
      ? null
      : !hasBody
        ? t("steps.emboss.noBody")
        : catalogue.length === 0
          ? t("main.toolbar.noProfile")
          : null;

  /** What a selection stands for at the start: areas of one sketch (the regions) and faces of one body (the target faces). */
  const startChoice = useCallback((): { profiles: ProfileRef[]; faces: BodyFaceRef[] } => {
    const profiles: ProfileRef[] = [];
    const faces: BodyFaceRef[] = [];
    for (const e of viewSelectionRef.current) {
      const area = profileRefOf(e);
      if (area) {
        if (profiles.length === 0 || profiles[0]!.sketch === area.sketchId) profiles.push({ sketch: area.sketchId, region: area.regionId });
        continue;
      }
      if (e.kind !== "face") continue;
      const found = faceLookup(e.bodyId, e.faceId);
      if (found && (faces.length === 0 || faces[0]!.body === e.bodyId)) faces.push({ body: e.bodyId, face: found.name });
    }
    return { profiles, faces };
  }, [viewSelectionRef, faceLookup]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    const chosen = startChoice();
    command.begin(chosen.profiles, chosen.faces);
  }, [editor, command, endModes, startChoice]);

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

  // ---- the 3D view: areas, faces and the direction to pick, what is chosen ---------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setProfiles(offeredProfiles(catalogue, null));
    // Areas for the regions, faces for the target faces; lines of sketches, edges and construction axes for the direction.
    viewport.setPickKinds(["profile", "sketch", "edge", "face", "construction"]);
    const warn = (result: ToggleResult | null) => {
      const key = result ? REFUSAL_KEY[result] : undefined;
      if (key) showStatus({ text: t(key as "steps.emboss.otherSketch"), tone: "warning" });
    };
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const area = profileRefOf(pick.ref);
      if (area) {
        warn(command.toggleProfile({ sketch: area.sketchId, region: area.regionId }));
        return;
      }
      if (pick.ref.kind === "face") {
        const face = faceLookup(pick.ref.bodyId, pick.ref.faceId);
        if (!face) {
          // A face of a body that is shown as a preview cannot be named yet.
          showStatus({ text: t("steps.emboss.faceNotNamed"), tone: "warning" });
          return;
        }
        warn(command.toggleFace({ body: pick.ref.bodyId, face: face.name }));
        return;
      }
      const found = datumPick(pick.ref, world.current);
      if ("refusal" in found || !found.asAxis) {
        showStatus({ text: t("steps.emboss.directionWrongKind"), tone: "warning" });
        return;
      }
      command.setDirection(found.asAxis);
    });
    return () => {
      off();
      viewport.setProfiles(null);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, catalogue, command, faceLookup, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { profiles, faces, direction } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked: EntityRef[] = profiles.map((p) => entityOf({ sketchId: p.sketch, regionId: p.region }));
    for (const f of faces) {
      const found = faceByName(modelView.bodies, f);
      if (found) marked.push({ kind: "face", bodyId: f.body, faceId: found.faceId });
    }
    const axis = direction ? entityOfGeom(direction, modelView.bodies) : null;
    view.setSelection(axis ? [...marked, axis] : marked);
  }, [viewportRef, running, profiles, faces, direction, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- what the dialog shows ------------------------------------------------------------------------------------------------

  const profileTexts = useMemo(
    () =>
      profiles.map((p) => {
        const found = profileNumber(catalogue, { sketchId: p.sketch, regionId: p.region });
        const sketchName = found?.sketch ?? doc.timeline.find((f) => f.id === p.sketch)?.name ?? p.sketch;
        return t("steps.emboss.profileChosen", { n: found?.n ?? "–", sketch: sketchName });
      }),
    [profiles, catalogue, doc, t],
  );

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.profiles.length === 0 || state.faces.length === 0 ? (
        <PickHint testId="emboss-pick-hint" glyph={EMBOSS_GLYPH} text={t("steps.emboss.pickHint")} keyLabel={t("steps.emboss.pickHintKey")} />
      ) : null}
      <EmbossPanel command={command} state={state} doc={doc} profileTexts={profileTexts} />
    </>
  ) : null;

  return {
    type: "emboss",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    repick,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "emboss" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "emboss", useCommand: useEmbossStep });
