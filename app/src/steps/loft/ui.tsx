// The loft command in the main window: everything that wires it to the window. Its start from the toolbar (the areas that are selected are
// its first sections, in the order of the selection), the clicks in the 3D view (areas as sections, outline curves as start points, other
// curves and edges as the guide, corners and construction points as end points: loft-pick.ts), what is chosen marked in the view, Esc, and
// the dialog. The window itself only knows "a function command is running" (steps/ui-types.ts).
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { ProfileRef } from "../../document/types.ts";
import { i18n } from "../../i18n/runtime.ts";
import { featureNames } from "../../model/index.ts";
import { entityOf, offeredProfiles, profileRefOf } from "../../screens/main/profile-bridge.ts";
import { profileNumber } from "../../screens/main/profile-catalogue.ts";
import { geomRefText } from "../../ui/feature-dialog/geom-pick.ts";
import { PickHint, useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import { CHAIN_PICK_KINDS, curve3dLookup, entitiesOfChain } from "../common/chain-pick.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { LoftPanel } from "./LoftPanel.tsx";
import { stepGeomWords } from "../common/geom-words.ts";
import { LoftCommand, type CommittedStep } from "./loft-command.ts";
import { refusalWords } from "./loft-messages.ts";
import { loftClick, type LoftPickWorld } from "./loft-pick.ts";
import { hostOf } from "./loft-start.ts";

function useLoftStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, viewportRef, catalogue, editor, viewSelectionRef, showStatus, endModes, selectStep } = ctx;

  const command = useMemo(() => {
    // The names of new steps and bodies follow the language at the moment they are made.
    const host = hostOf(model, { step: (n) => i18n.getState().t("steps.loft.stepName", { n }), body: (n) => featureNames(i18n.getState().t).body(n) });
    return new LoftCommand(host, {}, workspace);
  }, [model, workspace]);

  const onCommitted = useCallback((step: CommittedStep) => selectStep(step.featureId, step.bodyId ? `body:${step.bodyId}` : null), [selectStep]);
  useEffect(() => {
    command.configure({ onCommitted });
  }, [command, onCommitted]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const running = state.phase !== "idle";

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : catalogue.length === 0 && !running ? t("main.toolbar.noProfile") : null;

  /** The areas that are selected in the view, in the order of the selection: the first sections of the dialog. */
  const selectedProfiles = useCallback(
    (): ProfileRef[] =>
      viewSelectionRef.current.flatMap((e) => {
        const p = profileRefOf(e);
        return p ? [{ sketch: p.sketchId, region: p.regionId }] : [];
      }),
    [viewSelectionRef],
  );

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

  // ---- the 3D view: what a click means, what is chosen -------------------------------------------------------------------------

  // A 3D curve is a rail or the centre line as well (taken whole).
  const world = useRef<LoftPickWorld>({ bodies: modelView.bodies, timeline: doc.timeline, stepType: () => undefined, curves: curve3dLookup(modelView.steps) });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline, stepType: (id) => doc.timeline.find((f) => f.id === id)?.type, curves: curve3dLookup(modelView.steps) };
  }, [modelView.bodies, modelView.steps, doc.timeline]);
  useEffect(() => {
    if (!viewport || !running) return;
    viewport.setProfiles(offeredProfiles(catalogue, null));
    // Areas for the sections; curves of sketches and edges of bodies for the start points and the guide; corners and construction points as end points.
    viewport.setPickKinds(["profile", ...CHAIN_PICK_KINDS, "vertex", "construction"]);
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const area = profileRefOf(pick.ref);
      const s = command.getState();
      const click = loftClick(pick.ref, area ? { sketch: area.sketchId, region: area.regionId } : null, world.current, s.sections, s.guide);
      switch (click.kind) {
        case "profile":
          command.toggleProfile(click.profile);
          return;
        case "start":
          command.toggleStart(click.section, click.start);
          return;
        case "point":
          if (command.togglePoint(click.point) === "endsTaken") showStatus({ text: refusalWords(t, "endsTaken"), tone: "warning" });
          return;
        case "guide": {
          const result = command.clickGuide(click.ref, world.current);
          if (result !== "added" && result !== "removed") showStatus({ text: refusalWords(t, result), tone: "warning" });
          return;
        }
        case "refused":
          showStatus({ text: refusalWords(t, click.why), tone: "warning" });
      }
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
  const { sections, rails, centreLine, guide } = state;
  useEffect(() => {
    const view = viewportRef.current;
    if (!view || !running) return;
    const areas = sections.flatMap((s) => (s.profile ? [entityOf({ sketchId: s.profile.sketch, regionId: s.profile.region })] : []));
    const chains = guide === "rails" ? rails.flatMap((r) => entitiesOfChain(r, modelView.bodies)) : guide === "centreLine" ? entitiesOfChain(centreLine, modelView.bodies) : [];
    view.setSelection([...areas, ...chains]);
  }, [viewportRef, running, sections, rails, centreLine, guide, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(running, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  // ---- what the dialog shows ------------------------------------------------------------------------------------------------

  const words = useMemo(() => stepGeomWords(t, doc), [t, doc]);
  const sectionTexts = useMemo(
    () =>
      sections.map((s, i) => {
        if (s.point) return t("steps.loft.sectionPoint", { i: i + 1, name: geomRefText(s.point, words) });
        const p = s.profile!;
        const found = profileNumber(catalogue, { sketchId: p.sketch, regionId: p.region });
        const sketchName = found?.sketch ?? doc.timeline.find((f) => f.id === p.sketch)?.name ?? p.sketch;
        return t("steps.loft.sectionArea", { i: i + 1, n: found?.n ?? "–", sketch: sketchName });
      }),
    [sections, catalogue, doc, t, words],
  );
  const startTexts = useMemo(() => sections.flatMap((s, i) => (s.start ? [t("steps.loft.startChosen", { i: i + 1, point: geomRefText(s.start, words) })] : [])), [sections, t, words]);

  const isActive = useCallback(() => command.active, [command]);
  const overlay = running ? (
    <>
      {state.sections.length === 0 ? <PickHint testId="loft-pick-hint" glyph="fnLoft" text={t("steps.loft.pickHint")} keyLabel={t("steps.loft.pickHintKey")} /> : null}
      <LoftPanel command={command} state={state} doc={doc} sectionTexts={sectionTexts} startTexts={startTexts} />
    </>
  ) : null;

  return {
    type: "loft",
    active: running,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating: running && state.mode === "create",
    draft: running && state.mode === "create" && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "loft" } : null,
    editingId: running ? state.featureId : null,
    editingName: running && state.name ? state.name : null,
    overlay,
  };
}

export default defineStepUi({ type: "loft", useCommand: useLoftStep });
