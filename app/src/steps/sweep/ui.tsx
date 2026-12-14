// The sweep command in the main window: everything that wires it to the window. Its start from the toolbar (what areas are selected is where
// it starts), the pick of areas and of the path links in the 3D view, what is chosen marked in the view, Esc, and the dialog. The window itself
// only knows "a function command is running" (steps/ui-types.ts).
//
// What a click on a curve of a sketch or an edge of a body means as a link of the path is decided by the shared chain selection
// (steps/common/chain-pick.ts); the areas are the ones of the profile catalogue.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { ProfileRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { entityOf, offeredProfiles, profileRefOf } from "../../screens/main/profile-bridge.ts";
import { profileNumber } from "../../screens/main/profile-catalogue.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { CHAIN_PICK_KINDS, curve3dLookup, entitiesOfChain, type ChainRefusal, type ChainWorld } from "../common/chain-pick.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { SweepPanel } from "./SweepPanel.tsx";
import { SweepCommand, type CommittedStep } from "./sweep-command.ts";
import type { SweepFieldKey } from "./sweep-form.ts";
import { hostOf } from "./sweep-start.ts";

const REFUSAL_KEY = {
  notUsable: "steps.sweep.pathNotUsable",
  afterClosed: "steps.sweep.pathAfterClosed",
  closedWithOthers: "steps.sweep.pathClosedWithOthers",
} as const satisfies Readonly<Record<ChainRefusal, string>>;

function useSweepStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, decimalComma, viewport, viewportRef, catalogue, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.sweep.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new SweepCommand(host, { decimalComma: false, settings: () => model.document.getSnapshot().settings }, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  const scope = useCallback((featureId: string | null, field: SweepFieldKey) => documentScope(model.document.getSnapshot(), featureId === null ? undefined : fieldSlotId(featureId, [field])), [model]);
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

  // ---- the 3D view: the areas and the path to pick, what is chosen ----------------------------------------------------------

  // A 3D curve is a link of the path as well (taken whole).
  const world = useRef<ChainWorld>({ bodies: modelView.bodies, timeline: doc.timeline, curves: curve3dLookup(modelView.steps) });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline, curves: curve3dLookup(modelView.steps) };
  }, [modelView.bodies, modelView.steps, doc.timeline]);
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setProfiles(offeredProfiles(catalogue, null));
    // Areas for the profiles; curves of sketches and edges of bodies for the links of the path.
    viewport.setPickKinds(["profile", ...CHAIN_PICK_KINDS, "construction"]);
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const area = profileRefOf(pick.ref);
      if (area) {
        if (command.toggleProfile({ sketch: area.sketchId, region: area.regionId }) === "otherSketch") showStatus({ text: t("steps.sweep.otherSketch"), tone: "warning" });
        return;
      }
      const result = command.clickPath(pick.ref, world.current);
      if (result !== "added" && result !== "removed") showStatus({ text: t(REFUSAL_KEY[result]), tone: "warning" });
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
  const { profiles, path } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const marked = profiles.map((p) => entityOf({ sketchId: p.sketch, regionId: p.region }));
    view.setSelection([...marked, ...entitiesOfChain(path, modelView.bodies)]);
  }, [viewportRef, running, profiles, path, modelView.bodies]);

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
        return t("steps.sweep.profileChosen", { n: found?.n ?? "–", sketch: sketchName });
      }),
    [profiles, catalogue, doc, t],
  );

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.profiles.length === 0 ? <PickHint testId="sweep-pick-hint" glyph="fnSweep" text={t("steps.sweep.pickHint")} keyLabel={t("steps.sweep.pickHintKey")} /> : null}
      <SweepPanel command={command} state={state} doc={doc} profileTexts={profileTexts} />
    </>
  ) : null;

  return {
    type: "sweep",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "sweep" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "sweep", useCommand: useSweepStep });
