// The dialog of the coordinate system in the shared frame (ui/feature-dialog), with the notice of a failure under it. Its fields, words and rules
// are data from fields.ts and messages.ts.
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { FeatureDialog, FeatureDialogPanel } from "../../ui/feature-dialog/index.ts";
import type { CoordinateSystemCommand, CoordinateSystemState } from "./command.ts";
import { dialogFields } from "./fields.ts";
import { COORDINATE_SYSTEM_GLYPH } from "./glyph.ts";
import { canConfirm, dialogMessage, failureNotice, failureReserve, messageReserve } from "./messages.ts";

export interface CoordinateSystemPanelProps {
  command: CoordinateSystemCommand;
  state: CoordinateSystemState;
  doc: HalfCubeDocument;
}

export function CoordinateSystemPanel({ command, state, doc }: CoordinateSystemPanelProps) {
  const { t, language } = useI18n();
  return (
    <FeatureDialogPanel id="coordinate-system" failure={failureNotice(t, state, doc, usesDecimalComma(language))} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="coordinate-system"
        title={t("steps.coordinateSystem.title")}
        glyph={COORDINATE_SYSTEM_GLYPH}
        ariaLabel={t("steps.coordinateSystem.title")}
        closeLabel={t("steps.coordinateSystem.close")}
        fields={dialogFields(t, state, doc, command)}
        message={dialogMessage(t, state)}
        messageReserve={messageReserve(t)}
        focusKey={`${state.featureId ?? ""}:${state.draft.way}`}
        canConfirm={canConfirm(state)}
        confirming={state.confirming}
        pending={state.view.pending}
        mode={state.mode}
        onConfirm={() => command.confirm()}
        onCancel={() => command.cancel()}
      />
    </FeatureDialogPanel>
  );
}
