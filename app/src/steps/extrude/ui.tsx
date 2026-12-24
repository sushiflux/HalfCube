// The extrude command in the main window: everything that wires the command to the window. Its start from the toolbar, from what is
// selected and from the key E (also from inside an open sketch), the pick of an area or a flat face in the 3D view, the preview body, the
// arrow that drags the length, Esc, and the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DevHooks } from "../../screens/main/main-model.ts";
import { entityOf, extrudeHandle, faceByName, faceHandle, handleToDistance, hasPlanarFace, inputFacePlane, offeredProfiles, profileRefOf } from "../../screens/main/profile-bridge.ts";
import { profileNumber } from "../../screens/main/profile-catalogue.ts";
import { useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { inDocument, viewFromDocument, viewInDocument } from "../../viewport/document-view.ts";
import { bodyCommandView } from "../../viewport/sketch/body-command-view.ts";
import type { SketchFeature } from "../../document/types.ts";
import { datumPick } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { useStoredFaceLookup } from "../common/use-face-lookup.ts";
import { MAX_EXTRUDE_REGIONS } from "../../document/kinds/extrude.ts";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { LimitFormat } from "../common/max-value-texts.ts";
import { useFieldLimits } from "../common/use-limit-ui.tsx";
import { readExtras } from "./extrude-extras.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import type { CommittedStep } from "./extrude-command.ts";
import { ExtrudePanel, PickProfileHint } from "./ExtrudePanel.tsx";
import { isZeroDistance, signedDistance } from "./extrude-form.ts";
import { inputReference, pieceFaces } from "./extrude-reference.ts";
import { beginFromSketch, extrudeSeed } from "./extrude-key.ts";
import { faceBodyOffered, joinPreviewHidesTarget } from "./extrude-operation.ts";
import { useExtrudeCommand } from "./use-extrude-command.ts";
import { useExtrudeKey } from "./use-extrude-key.ts";
import { workspaceAllows } from "../../screens/main/workspace-lock.ts";

function useExtrudeStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, catalogue, editor, sketchView, finishing, setFinishing } = ctx;
  const { viewBeforeSketch, selectedStepId, viewSelectionRef, faceLookup: windowFaceLookup, showStatus, report, runCommand, endModes, selectStep } = ctx;
  // A face of a modelled thread's groove is stored by its set name (naming rule 6).
  const faceLookup = useStoredFaceLookup(windowFaceLookup, model);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, `body:${step.bodyId}`), [selectStep]);
  const { command: extrude, state: extrudeState } = useExtrudeCommand(model, workspace, decimalComma, onCommitted);
  const extruding = extrudeState.phase !== "idle";
  // The extrusion was started by another command that handed it a sketch area (Drücken/Ziehen), not by the user's own start: the repeat key must keep
  // the command the user started. Set together with the start, cleared once the extrusion is over.
  const [handedOver, setHandedOver] = useState(false);
  // Derived while rendering: a state set during the render of the same component is applied before anything is shown.
  if (!extruding && handedOver) setHandedOver(false);

  // Dev channel only: the tests start, pick, type and confirm through the same functions the dialog calls.
  useEffect(() => {
    const hooks = (window as unknown as DevHooks).__halfcube;
    if (hooks) hooks.extrude = extrude;
  }, [extrude]);

  // ---- start and edit ------------------------------------------------------------------------------------------------------

  // The command starts from a sketch area or from a flat face of a body: it is offered when either exists.
  const planarFaceExists = useMemo(() => hasPlanarFace(modelView.bodies), [modelView.bodies]);
  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : catalogue.length === 0 && !planarFaceExists && !extruding ? t("main.toolbar.noProfile") : null;

  /** Starts the command like the toolbar button does; what is selected (an area, a sketch, a sketch step) is where it starts. */
  const start = useCallback(() => {
    if (editor) return;
    if (extrude.getState().phase === "pick") {
      extrude.cancel();
      return;
    }
    if (extrude.active) return;
    endModes();
    try {
      const seed = extrudeSeed(catalogue, selectedStepId, viewSelectionRef.current, faceLookup);
      if (seed.kind === "none" && seed.refused === "notPlanar") {
        showStatus({ text: t("steps.extrude.faceNotPlanar"), tone: "warning" });
        return;
      }
      extrude.begin(seed.kind === "none" ? null : seed);
    } catch (error) {
      extrude.cancel();
      void report({ title: t("main.errors.extrudeStartTitle"), code: "HC-MAIN-004", text: t("main.errors.extrudeStartText"), error });
    }
  }, [editor, extrude, endModes, catalogue, selectedStepId, viewSelectionRef, faceLookup, showStatus, report, t]);

  /** Starts the command with an area a click already chose (the hand-off of "Drücken/Ziehen"); the selection is not read. */
  const startFromArea = useCallback(
    (area: { sketchId: string; regionId: string }) => {
      if (editor || extrude.active) return;
      endModes();
      try {
        const known = catalogue.find((e) => e.sketchId === area.sketchId)?.profiles.some((p) => p.key === area.regionId) === true;
        extrude.begin(known ? { kind: "profile", profile: { sketchId: area.sketchId, regionId: area.regionId } } : null);
        setHandedOver(true);
      } catch (error) {
        extrude.cancel();
        void report({ title: t("main.errors.extrudeStartTitle"), code: "HC-MAIN-004", text: t("main.errors.extrudeStartText"), error });
      }
    },
    [editor, extrude, endModes, catalogue, report, t],
  );

  /**
   * The key E inside a sketch: ends the sketch the way "Skizze beenden" does (the same command, the same undo behaviour) and starts the
   * command with it. Never refused for a sketch that is not fully defined: the closed areas are all it needs. A sketch without any
   * closed area stays open (nothing to extrude, and the lines drawn so far are not lost to a stray key).
   */
  const extrudeFromSketch = useCallback(async () => {
    if (!editor || finishing || extrude.active) return;
    const sketchId = editor.sketchId;
    if (sketchView && !sketchView.drag && sketchView.profiles.length === 0) {
      showStatus({ text: t("steps.extrude.sketchNoArea"), tone: "warning" });
      return;
    }
    // The camera turn is worked out while the sketch is still open (its lines are part of what the view fits), and applied once the command has started.
    const viewport = viewportRef.current;
    const before = viewBeforeSketch.current?.view;
    // Kept in the coordinates of the document: a sketch that ends can leave the part it lies in, and the view changes its coordinates then.
    const turn = viewport && sketchView ? viewInDocument(viewport, bodyCommandView(viewport, sketchView, before ? viewFromDocument(viewport, before) : null)) : null;
    setFinishing(true);
    let finished = false;
    try {
      finished = await runCommand("sketch.finish", {}, (error) => ({ title: t("main.errors.sketchFinishTitle"), code: "HC-MAIN-003", text: t("main.errors.sketchFinishText"), error }));
    } finally {
      setFinishing(false);
    }
    if (!finished) return;
    const feature = model.document.getSnapshot().timeline.find((f): f is SketchFeature => f.type === "sketch" && f.id === sketchId);
    if (!feature || extrude.active) return;
    try {
      // The areas are asked from the engine for exactly this sketch (the catalogue of the toolbar follows a moment later).
      const areas = (await model.sketchProfiles(feature)).profiles;
      if (areas.length === 0) {
        showStatus({ text: t("steps.extrude.sketchNoArea"), tone: "warning" });
        return;
      }
      if (extrude.active) return;
      endModes();
      const only = areas.length === 1 ? areas[0] : undefined;
      // The sketch view looks straight onto the plane, where the height cannot be seen: the camera turns (animated unless motion is reduced),
      // but only when the command really started (it does nothing while the workspace refuses it).
      beginFromSketch(extrude, only ? { kind: "profile", profile: { sketchId, regionId: only.key } } : null, turn ? () => viewportRef.current && inDocument(viewportRef.current).setView(turn, true) : null);
    } catch (error) {
      extrude.cancel();
      void report({ title: t("main.errors.extrudeStartTitle"), code: "HC-MAIN-004", text: t("main.errors.extrudeStartText"), error });
    }
  }, [editor, finishing, extrude, sketchView, viewportRef, viewBeforeSketch, setFinishing, endModes, showStatus, runCommand, model, report, t]);

  // The key E: in a sketch it ends the sketch and extrudes it, elsewhere it is the toolbar button (a running command is left alone).
  const onExtrudeKey = useCallback(() => {
    // The key works in sketches too, so it asks the workspace itself (the other tool keys go through the toolbar's state).
    if (!workspaceAllows(workspace.mode, "tool", "body:extrude")) {
      showStatus({ text: t("main.workspace.locked"), tone: "warning" });
      return;
    }
    if (editor) {
      void extrudeFromSketch();
      return;
    }
    if (extrude.active) return;
    if (unavailable !== null) {
      showStatus({ text: unavailable, tone: "warning" });
      return;
    }
    start();
  }, [workspace, t, editor, extrude, extrudeFromSketch, unavailable, showStatus, start]);
  useExtrudeKey(onExtrudeKey);

  /** Opens an existing step; with `repick` the dialog starts in the state of "Neu wählen" (the menu entry of a step whose face or area is lost). */
  const open = useCallback(
    (featureId: string, repick: boolean) => {
      if (editor || extrude.active) return;
      endModes();
      try {
        extrude.edit(featureId, { repick });
      } catch (error) {
        void report({ title: t("main.errors.extrudeEditTitle"), code: "HC-MAIN-005", text: t("main.errors.extrudeEditText"), error });
      }
    },
    [editor, extrude, endModes, report, t],
  );
  const edit = useCallback((featureId: string) => open(featureId, false), [open]);
  const repick = useCallback((featureId: string) => open(featureId, true), [open]);

  // ---- the 3D view: areas to pick, the picked input, the drag arrow ---------------------------------------------------------

  const pickedProfile = extrudeState.profile;
  const pickedFace = extrudeState.face;
  const pickedRegions = extrudeState.regions;
  const pickedToObject = extrudeState.toObject;
  // With the extent "toObject" a click on a plane or a flat face chooses the object the extrusion runs up to (the areas still choose the profile).
  const choosingObject = extrudeState.phase === "dialog" && extrudeState.face === null && extrudeState.form.extent === "toObject";

  // An existing extrusion keeps its sketch: only the areas of that sketch are offered while it is edited.
  const offerOnly = extrudeState.mode === "edit" ? extrudeState.sketchId : null;
  const extrudeModeRef = useRef(extrudeState.mode);
  useEffect(() => {
    extrudeModeRef.current = extrudeState.mode;
  }, [extrudeState.mode]);
  // An existing step keeps the kind of its input (a sketch area or a body face); only that kind is offered while it is edited. A face step
  // takes another face, which is how one whose face an earlier change took away is repaired.
  const editsFace = extrudeState.mode === "edit" && extrudeState.face !== null;
  const editsFaceRef = useRef(editsFace);
  useEffect(() => {
    editsFaceRef.current = editsFace;
  }, [editsFace]);
  useEffect(() => {
    if (!viewport || !extruding) return;
    viewport.setProfiles(offeredProfiles(catalogue, offerOnly));
    // A new step picks sketch areas and flat faces of bodies; an existing step picks only what its own input is (areas of its sketch, or faces).
    // Up to an object it also takes the origin planes and the construction planes, and its faces are the object, not a new input.
    viewport.setPickKinds(
      choosingObject ? ["profile", "face", "plane", "construction"] : extrudeModeRef.current !== "edit" ? ["profile", "face"] : editsFaceRef.current ? ["face"] : ["profile"],
    );
    const off = viewport.on("pick", (pick, modifiers) => {
      if (!pick) {
        // The preview of a join marks the whole body it joins into as a preview, which the view draws but never picks: a click on that body
        // lands on nothing. Said once the click hits nothing, so the user learns why no other face of it can be chosen now.
        if (joinPreviewHidesTarget(extrude.getState(), modelView.bodies)) showStatus({ text: t("steps.extrude.previewNotPickable"), tone: "warning" });
        return;
      }
      const ref = profileRefOf(pick.ref);
      if (ref) {
        // Shift or Ctrl adds the area to the extruded ones (or takes it out again); a plain click replaces the choice.
        if (modifiers && (modifiers.shift || modifiers.ctrl) && extrude.getState().face === null && extrude.getState().profile !== null) {
          const outcome = extrude.toggleRegion(ref);
          if (outcome === "otherSketch") showStatus({ text: t("steps.extrude.otherSketch"), tone: "warning" });
          else if (outcome === "tooMany") showStatus({ text: t("steps.extrude.tooManyRegions", { max: MAX_EXTRUDE_REGIONS }), tone: "warning" });
          return;
        }
        extrude.pick(ref);
        return;
      }
      if (choosingObject) {
        const found = datumPick(pick.ref, { bodies: modelView.bodies, timeline: doc.timeline });
        if ("refusal" in found || !found.asPlane) showStatus({ text: t("steps.extrude.toObjectWrongKind"), tone: "warning" });
        else extrude.setToObject(found.asPlane);
        return;
      }
      if (pick.ref.kind !== "face" || (extrudeModeRef.current === "edit" && !editsFaceRef.current)) return;
      const { bodyId, faceId } = pick.ref;
      const face = faceLookup(bodyId, faceId);
      if (!face) {
        // A face of a body that is shown as a preview cannot be named yet: it is the same message as for the click that hit nothing.
        if (modelView.bodies.some((b) => b.id === bodyId && b.preview)) showStatus({ text: t("steps.extrude.previewNotPickable"), tone: "warning" });
        return;
      }
      // A face that is not flat cannot be extruded: the status line says why, and nothing starts.
      if (!face.plane) {
        showStatus({ text: t("steps.extrude.faceNotPlanar"), tone: "warning" });
        return;
      }
      // A step being edited may only start from a body an earlier step makes (not its own result, not a later body).
      const state = extrude.getState();
      if (state.mode === "edit" && !faceBodyOffered(model.document.getSnapshot(), state.featureId, bodyId, model.document.activeComponent)) {
        showStatus({ text: t("steps.extrude.faceBodyNotEarlier"), tone: "warning" });
        return;
      }
      extrude.pickFace({ body: bodyId, face: face.name });
    });
    return () => {
      off();
      viewport.setProfiles(null);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, extruding, catalogue, offerOnly, extrude, faceLookup, modelView.bodies, model, doc.timeline, choosingObject, showStatus, t]);
  // A face an earlier step cut into pieces: the pieces are marked in the view, only as a help to see which one is meant. None is chosen
  // for the user; the click on one of them (or on any other face) is the choice.
  const { featureId: stepId, failure: stepFailure, profileGone } = extrudeState;
  const pieces = useMemo(
    () => pieceFaces(inputReference({ featureId: stepId, face: pickedFace, profile: pickedProfile, profileGone, failure: stepFailure })),
    [stepId, pickedFace, pickedProfile, profileGone, stepFailure],
  );
  useEffect(() => {
    if (!viewport || !extruding) return;
    const found = pickedFace ? faceByName(modelView.bodies, pickedFace) : null;
    const marked = pieces.flatMap((piece) => {
      const at = faceByName(modelView.bodies, piece);
      return at ? [{ kind: "face" as const, bodyId: piece.body, faceId: at.faceId }] : [];
    });
    const object = pickedToObject ? entityOfGeom(pickedToObject, modelView.bodies) : null;
    const areas = pickedProfile ? [pickedProfile, ...pickedRegions.map((regionId) => ({ sketchId: pickedProfile.sketchId, regionId }))].map(entityOf) : [];
    const own = pickedProfile ? areas : pickedFace && found ? [{ kind: "face" as const, bodyId: pickedFace.body, faceId: found.faceId }] : marked;
    viewport.setSelection(object ? [...own, object] : own);
  }, [viewport, extruding, pickedProfile, pickedRegions, pickedToObject, pickedFace, modelView.bodies, catalogue, offerOnly, pieces]);

  // The arrow shows the dialog's distance and is dragged with the mouse; it is replaced, not cleared and set again, so a drag goes on.
  const symmetric = extrudeState.form.extent === "symmetric";
  // The arrow drags one length in one direction: it is there for one side and symmetric. Two sides have two lengths, and up to an object the length is not used.
  const handleExtent = extrudeState.form.extent === "oneSide" || extrudeState.form.extent === "symmetric";
  const symmetricRef = useRef(symmetric);
  useEffect(() => {
    symmetricRef.current = symmetric;
  }, [symmetric]);
  useEffect(() => {
    if (!viewport) return;
    const entry = pickedProfile ? catalogue.find((e) => e.sketchId === pickedProfile.sketchId) : undefined;
    const area = entry?.profiles.find((p) => p.key === pickedProfile?.regionId);
    // A distance of 0 (typed, or the arrow dragged back to it) is no valid length: the arrow stands at the profile and is dragged out from there.
    const atZero = isZeroDistance(extrudeState.distance);
    if (extrudeState.phase !== "dialog" || !handleExtent || (!extrudeState.distance.ok && !atZero)) {
      viewport.setExtrudeHandle(null);
      return;
    }
    const signed = extrudeState.distance.ok ? signedDistance(extrudeState.form, extrudeState.distance.value).value : 0;
    // One arrow in every case: for a sketch area at its middle along the sketch normal, for a face at the point the engine gives for it along
    // its outward normal. The editor reports the plane (also for an existing step whose face the step joined away); without it the face on the body as it is now is used, and without either there is no arrow.
    const plane = pickedFace ? inputFacePlane(extrudeState.facePlane, modelView.bodies, pickedFace) : null;
    if (plane) viewport.setExtrudeHandle(faceHandle(plane, signed, symmetric));
    else if (entry && area) viewport.setExtrudeHandle(extrudeHandle(entry, area, signed, symmetric));
    else viewport.setExtrudeHandle(null);
  }, [viewport, catalogue, pickedProfile, pickedFace, modelView.bodies, extrudeState.facePlane, extrudeState.phase, extrudeState.form, extrudeState.distance, symmetric, handleExtent]);
  useEffect(() => {
    if (!viewport) return;
    return viewport.on("extrudeHandle", (distance) => extrude.dragHandle(handleToDistance(distance, symmetricRef.current)));
  }, [viewport, extrude]);

  // Esc cancels the command from anywhere in the window.
  const cancel = useCallback(() => extrude.cancel(), [extrude]);
  useEscapeToCancel(extruding, cancel);
  // After an engine restart a preview that did not come is asked for again.
  useEffect(() => {
    if (engineReady) extrude.engineReady();
  }, [engineReady, extrude]);

  // ---- what the dialog shows ------------------------------------------------------------------------------------------------

  const faceLabel = useMemo(() => {
    if (!pickedFace) return null;
    const body = doc.components.flatMap((c) => c.bodies).find((b) => b.id === pickedFace.body);
    return t("steps.extrude.faceChosen", { body: body?.name ?? pickedFace.body });
  }, [pickedFace, doc, t]);
  const profileLabel = useMemo(() => {
    if (!pickedProfile) return null;
    const found = profileNumber(catalogue, pickedProfile);
    const sketchName = found?.sketch ?? doc.timeline.find((f) => f.id === pickedProfile.sketchId)?.name ?? "";
    return t("steps.extrude.profileChosen", { n: found?.n ?? "–", sketch: sketchName });
  }, [pickedProfile, catalogue, doc, t]);

  const regionLabels = useMemo(
    () =>
      pickedProfile
        ? pickedRegions.map((regionId) => {
            const found = profileNumber(catalogue, { sketchId: pickedProfile.sketchId, regionId });
            const sketchName = found?.sketch ?? doc.timeline.find((f) => f.id === pickedProfile.sketchId)?.name ?? "";
            return t("steps.extrude.profileChosen", { n: found?.n ?? "–", sketch: sketchName });
          })
        : [],
    [pickedProfile, pickedRegions, catalogue, doc, t],
  );

  const isActive = useCallback(() => extrude.active, [extrude]);
  const dialog = extrudeState.phase === "dialog";
  // How far the taper can lean in and out for the chosen area; a face input has no taper.
  const taperFormat: LimitFormat = useMemo(() => ({ kind: "angle", settings: doc.settings, decimalComma }), [doc.settings, decimalComma]);
  const taperRead = dialog && extrudeState.face === null
    ? readExtras(extrudeState.form.extras ?? { texts: {}, written: {} }, extrudeState.form.extent, false, {
        settings: doc.settings,
        decimalComma,
        scope: (key) => documentScope(doc, extrudeState.featureId === null ? undefined : fieldSlotId(extrudeState.featureId, [key])),
      })
    : null;
  const twoSides = dialog && extrudeState.form.extent === "twoSides";
  // Each side's taper has its own search along its own value with the other one as it stands; a face input has no taper.
  const taper = useFieldLimits({
    service: model.maxValues,
    view: modelView,
    featureId: extrudeState.featureId,
    fields: [
      {
        active: dialog && extrudeState.face === null && extrudeState.profile !== null && extrudeState.form.extent !== "toObject",
        field: "taper",
        absentUnit: "deg",
        down: "always",
        value: taperRead?.ok ? (taperRead.values.taper?.value ?? 0) : null,
      },
      {
        active: dialog && extrudeState.face === null && extrudeState.profile !== null && twoSides,
        field: "taper2",
        absentUnit: "deg",
        down: "always",
        value: taperRead?.ok ? (taperRead.values.taper2?.value ?? 0) : null,
      },
    ],
    format: taperFormat,
    viewport,
    t,
    testId: "extrude-limit-mark",
  });
  const overlay = (
    <>
      {extrudeState.phase === "pick" ? <PickProfileHint /> : null}
      {dialog ? <ExtrudePanel command={extrude} state={extrudeState} profileLabel={profileLabel} regionLabels={regionLabels} faceLabel={faceLabel} doc={doc} {...(extrudeState.face === null ? { limit: taper.limits[0]!, limit2: taper.limits[1]! } : {})} /> : null}
      {dialog ? taper.mark : null}
    </>
  );

  return {
    type: "extrude",
    active: extruding,
    isActive,
    unavailable,
    start,
    startFromArea,
    edit,
    repick,
    cancel,
    creating: extruding && extrudeState.mode === "create",
    handedOver,
    draft: dialog && extrudeState.mode === "create" && extrudeState.featureId && extrudeState.name ? { featureId: extrudeState.featureId, label: extrudeState.name, type: "extrude" } : null,
    editingId: dialog ? extrudeState.featureId : null,
    editingName: dialog && extrudeState.name ? extrudeState.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "extrude", useCommand: useExtrudeStep });
