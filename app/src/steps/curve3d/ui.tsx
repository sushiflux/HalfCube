// The 3D curve command in the main window: its start from the toolbar, the choice of its sources in the 3D view (the lit field of the dialog takes
// the click; in a projection a sketch curve goes to the curves and a face to the faces), what is chosen marked in the view, the status line, Esc,
// and the dialog.
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { i18n } from "../../i18n/runtime.ts";
import { useEscapeToCancel } from "../../ui/feature-dialog/index.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { entityOfGeom } from "../construction-common/use-datum-step.tsx";
import { stepGeomWords } from "../common/geom-words.ts";
import { chosenTexts } from "../../ui/feature-dialog/index.ts";
import { defineStepUi, type StepCommandUi, type StepUiContext } from "../ui-types.ts";
import { Curve3dCommand } from "./command.ts";
import { Curve3dPanel } from "./Dialog.tsx";
import { fieldsOf, refsOf, targetOf, type Curve3dKind, type RefField } from "./draft.ts";
import { statusText } from "./messages.ts";
import { defaultCurveName } from "./names.ts";
import { pickedSource, viewKindsOf } from "./pick.ts";
import { CURVE3D_READY } from "./ready.ts";

// The name of a new step follows the language at the moment it is made.
const defaultName = (kind: Curve3dKind, n: number): string => defaultCurveName(i18n.getState().t, kind, n);

/** What the status line says when a click is no source for the field. */
const REFUSAL = { first: "notASurface", second: "notASurface", curves: "notACurveOrFace", faces: "notACurveOrFace", edges: "notAnEdge", points: "notAPoint" } as const satisfies Readonly<Record<RefField, string>>;

function useCurve3dStep(ctx: StepUiContext): StepCommandUi {
  const { model, workspace, doc, modelView, engineReady, t, viewport, editor, showStatus, report, endModes, selectStep } = ctx;

  const command = useMemo(() => new Curve3dCommand(model, { defaultName }, workspace), [model, workspace]);
  useEffect(() => {
    command.configure({ defaultName, onCommitted: (id) => selectStep(id, `datum:${id}`) });
  }, [command, selectStep]);
  useEffect(() => () => command.dispose(), [command]);
  const state = useSyncExternalStore(command.subscribe, command.getState);
  const active = state.phase !== "idle";

  const unavailable = !engineReady ? t("main.toolbar.engineNotReady") : !CURVE3D_READY ? t("main.toolbar.notYet") : null;

  const start = useCallback(() => {
    if (editor) return;
    if (command.active) {
      command.cancel();
      return;
    }
    if (!CURVE3D_READY) return;
    endModes();
    try {
      command.begin();
    } catch (error) {
      void report({ title: t("steps.curve3d.failedTitle"), code: "HC-CURVE3D-START", error });
    }
  }, [editor, command, endModes, report, t]);

  const edit = useCallback(
    (featureId: string) => {
      if (editor || command.active) return;
      endModes();
      try {
        command.edit(featureId);
      } catch (error) {
        void report({ title: t("steps.curve3d.failedEditTitle"), code: "HC-CURVE3D-EDIT", error });
      }
    },
    [editor, command, endModes, report, t],
  );

  // ---- the 3D view: what the lit field takes, and what a click chooses -------------------------------------------------------

  const world = useRef({ bodies: modelView.bodies, timeline: doc.timeline });
  useEffect(() => {
    world.current = { bodies: modelView.bodies, timeline: doc.timeline };
  }, [modelView.bodies, doc.timeline]);

  const target = targetOf(state.draft, state.aimed);
  useEffect(() => {
    if (!viewport || !active) return;
    viewport.setPickKinds(viewKindsOf(target));
    return () => viewport.setPickKinds(null);
  }, [viewport, active, target]);

  useEffect(() => {
    if (!viewport || !active) return;
    const off = viewport.on("pick", (pick) => {
      if (!pick) return;
      const { draft, aimed } = command.getState();
      const field = targetOf(draft, aimed);
      const found = pickedSource(pick.ref, field, world.current);
      if (!found) showStatus({ text: t(`steps.curve3d.${REFUSAL[field]}`), tone: "warning" });
      else command.pick(found.field, found.source);
    });
    return () => {
      off();
      viewport.setSelection([]);
      viewport.setHover(null);
    };
  }, [viewport, active, command, showStatus, t]);

  // What is chosen is marked in the view (the selection look), as far as the shown model has it.
  const { draft } = state;
  useEffect(() => {
    if (!viewport || !active) return;
    viewport.setSelection(
      fieldsOf(draft.kind).flatMap((field): EntityRef[] =>
        refsOf(draft, field).flatMap((ref): EntityRef[] => {
          if (ref.kind === "body") return [{ kind: "body", bodyId: ref.body }];
          const entity = entityOfGeom(ref, modelView.bodies);
          return entity ? [entity] : [];
        }),
      ),
    );
  }, [viewport, active, draft, modelView.bodies]);

  const cancel = useCallback(() => command.cancel(), [command]);
  useEscapeToCancel(active, cancel);
  useEffect(() => {
    if (engineReady) command.engineReady();
  }, [engineReady, command]);

  const isActive = useCallback(() => command.active, [command]);
  const creating = active && state.mode === "create";
  // The status line: what to do while sources are missing, the preview and the keys once the curve is there; with sources chosen, which.
  const words = stepGeomWords(t, doc);
  const chosen = fieldsOf(draft.kind).flatMap((field) => chosenTexts(refsOf(draft, field).filter((r) => r.kind !== "body") as Parameters<typeof chosenTexts>[0], words));
  const status = statusText(t, state);
  return {
    type: "curve3d",
    active,
    isActive,
    unavailable,
    start,
    edit,
    cancel,
    creating,
    picked: active ? (status && chosen.length === 0 ? status : status ? `${chosen.join(", ")} · ${status}` : null) : null,
    draft: creating && state.featureId && state.name ? { featureId: state.featureId, label: state.name, type: "curve3d" } : null,
    editingId: state.featureId,
    editingName: state.name,
    overlay: active ? <Curve3dPanel command={command} state={state} doc={doc} /> : null,
  };
}

export default defineStepUi({ type: "curve3d", useCommand: useCurve3dStep });
