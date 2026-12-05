// The revolve command in the main window: everything that wires it to the window. Its start from the toolbar (what areas are selected is where
// it starts), the pick of areas and of the axis in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window itself only
// knows "a function command is running" (steps/ui-types.ts).
//
// What a click on a line of a sketch, a straight edge, a round face or a construction axis means as an axis is decided by the pick rules of
// the construction dialogs (steps/construction-common/pick.ts); the areas are the ones of the profile catalogue.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { ProfileRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { entityOf, offeredProfiles, profileRefOf } from "../../screens/main/profile-bridge.ts";
import { profileNumber } from "../../screens/main/profile-catalogue.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { datumPick, type DatumPickRefusal } from "../construction-common/pick.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { RevolvePanel } from "./RevolvePanel.tsx";
import { RevolveCommand, type CommittedStep } from "./revolve-command.ts";
import type { AngleKey } from "./revolve-form.ts";
import { hostOf } from "./revolve-start.ts";

const REFUSAL_KEY = {
  faceUnsuitable: "steps.revolve.axisFaceUnsuitable",
  edgeNotStraight: "steps.revolve.axisEdgeNotStraight",
  unknown: "steps.revolve.axisWrongKind",
  wrongKind: "steps.revolve.axisWrongKind",
} as const satisfies Readonly<Record<DatumPickRefusal, string>>;

function useRevolveStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, catalogue, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.revolve.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new RevolveCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: AngleKey) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
  useEffect(() => {
    command.configure({ decimalComma, settings: () => model.document.getSnapshot().settings, scope, onCommitted });
  }, [command, decimalComma, model, scope, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : catalogue.length === 0 && !running ? t("main.toolbar.noProfile") : null;

  /** The areas that are selected in the view (of one sketch, the first one's), so the dialog opens with them chosen. */
  const selectedProfiles = useCallback((): ProfileRef[] => {
    const refs = viewSelectionRef.current.flatMap((e) => {
      const p = profileRefOf(e);
      return p ? [{ sketch: p.sketchId, region: p.regionId }] : [];
    });
    return refs.filter((r) => r.sketch === refs[0]?.sketch);
  }, [viewSelectionRef]);

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    endModes();
    command.begin({ profiles: selectedProfiles() });
  }, [editor, command, endModes, selectedProfiles]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      command.edit(featureId);
    },
    [editor, command, endModes],
  );

  // ---- the 3D view: the areas and the axis to pick, what is chosen ----------------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setProfiles(offeredProfiles(catalogue, null));
    // Areas for the profiles; lines of sketches, straight edges, round faces and construction axes for the axis.
    viewport.setPickKinds(["profile", "sketch", "edge", "face", "construction"]);
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const area = profileRefOf(pick.ref);
      if (area) {
        if (command.toggleProfile({ sketch: area.sketchId, region: area.regionId }) === "otherSketch") showStatus({ text: t("steps.revolve.otherSketch"), tone: "warning" });
        return;
      }
      const found = datumPick(pick.ref, world.current);
      if ("refusal" in found) {
        showStatus({ text: t(REFUSAL_KEY[found.refusal]), tone: "warning" });
        return;
      }
      if (!found.asAxis) {
        showStatus({ text: t("steps.revolve.axisFaceUnsuitable"), tone: "warning" });
        return;
      }
      command.setAxis(found.asAxis);
    });
    return () => {
      off();
      viewport.setProfiles(null);
      viewport.setPickKinds(null);
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, running, catalogue, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { profiles, axis } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked = profiles.map((p) => entityOf({ sketchId: p.sketch, regionId: p.region }));
    const axisEntity = axis ? entityOfGeom(axis, modelView.bodies) : null;
    view.setSelection(axisEntity ? [...marked, axisEntity] : marked);
  }, [viewportRef, running, profiles, axis, modelView.bodies]);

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
        return t("steps.revolve.profileChosen", { n: found?.n ?? "–", sketch: sketchName });
      }),
    [profiles, catalogue, doc, t],
  );

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.profiles.length === 0 ? <PickHint testId="revolve-pick-hint" glyph="fnRevolve" text={t("steps.revolve.pickHint")} keyLabel={t("steps.revolve.pickHintKey")} /> : null}
      <RevolvePanel command={command} state={state} doc={doc} profileTexts={profileTexts} />
    </>
  ) : null;

  return {
    type: "revolve",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "revolve" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "revolve", useCommand: useRevolveStep });
