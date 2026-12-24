// The dialog of the remove step: one field for the shared frame (ui/feature-dialog), the list of the bodies that can be removed with a check box
// each, plus the notice for a failure laid under it. The bodies are chosen with clicks in the view or with the check boxes. Every row has its room
// from the start, so nothing moves when a hint, a problem or a preview appears.
import { useMemo } from "react";
import { useNewStepComponent } from "../common/new-step-component.ts";
import { bodiesBefore } from "../../document/extrude-input.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { failureReserveOf, FeatureDialog, FeatureDialogPanel, type DialogMessage, type FieldSpec } from "../../ui/feature-dialog/index.ts";
import type { RemoveCommand, RemoveState } from "./command.ts";
import { failureText, invalidWords, messageReserve } from "./messages.ts";
import { REMOVE_GLYPH } from "./spec.ts";

export interface RemovePanelProps {
  command: RemoveCommand;
  state: RemoveState;
  doc: HalfCubeDocument;
}

export function RemovePanel({ command, state, doc }: RemovePanelProps) {
  const { t, decimalComma: comma } = useI18n();
  const newIn = useNewStepComponent();
  const failure = state.failure;
  const notice = useMemo(() => (failure ? failureText(t, failure, doc, comma) : null), [t, failure, doc, comma]);
  const bodyName = (id: string) => doc.components.flatMap((c) => c.bodies).find((b) => b.id === id)?.name ?? id;

  // The bodies this step can take out here: those earlier steps make that no step before it ended. A body that is chosen but not offered
  // (an edit that moved the step) stays in the list so the choice is visible, and the message says why OK is off.
  const offered = bodiesBefore(doc, state.mode === "edit" ? state.featureId : null, newIn);
  const listed = [...offered, ...state.bodies.filter((b) => !offered.includes(b))];

  const why = invalidWords(t, state.invalid, doc);
  // Nothing chosen yet is what the pick hint says; it is not a problem to scold about.
  const quietWhy = state.invalid?.kind === "noBodies" ? null : why;
  const message: DialogMessage = { text: quietWhy ?? t("steps.remove.bodiesTip"), problem: quietWhy !== null };

  const fields: FieldSpec[] = [
    {
      type: "targets",
      id: "bodies",
      label: t("steps.remove.bodies"),
      // Several bodies can be chosen: the field draws a check box for each.
      operation: "cut",
      ariaLabel: t("steps.remove.bodiesLabel"),
      options: listed.map((id) => ({ id, name: bodyName(id) })),
      chosen: state.bodies,
      onChange: (ids) => command.setBodies(ids),
      empty: { text: t("steps.remove.bodiesNone"), testId: "remove-no-body" },
      testIdPrefix: "remove-body",
    },
  ];

  const canConfirm = state.bodies.length > 0 && state.invalid === null && !state.confirming;

  return (
    <FeatureDialogPanel id="remove" failure={notice} failureReserve={failureReserveOf("HC-REMOVE", { problem: [t("steps.remove.previewFailedTitle"), t("steps.remove.commitFailedTitle")], engine: t("steps.remove.engineTitle"), invalid: t("steps.remove.invalidTitle") })}>
      <FeatureDialog
        id="remove"
        title={t("steps.remove.title")}
        glyph={REMOVE_GLYPH}
        ariaLabel={t("steps.remove.dialogLabel")}
        closeLabel={t("steps.remove.close")}
        fields={fields}
        message={message}
        messageReserve={messageReserve(t)}
        focusKey={state.bodies.join("|")}
        canConfirm={canConfirm}
        confirming={state.confirming}
        pending={state.pending}
        mode={state.mode}
        onConfirm={() => command.confirm()}
        onCancel={() => command.cancel()}
      />
    </FeatureDialogPanel>
  );
}
