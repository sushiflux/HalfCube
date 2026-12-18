// The dialog of the 3D curve in the shared frame (ui/feature-dialog), with the notice of a failure under it. Its fields, words and rules are data
// from fields.ts and messages.ts.
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { FeatureDialog, FeatureDialogPanel } from "../../ui/feature-dialog/index.ts";
import type { Curve3dCommand, Curve3dState } from "./command.ts";
import { dialogFields } from "./fields.ts";
import { CURVE3D_GLYPH } from "./glyph.ts";
import { canConfirm, dialogMessage, failureNotice, failureReserve, messageReserve } from "./messages.ts";

export interface Curve3dPanelProps {
  command: Curve3dCommand;
  state: Curve3dState;
  doc: HalfCubeDocument;
}

export function Curve3dPanel({ command, state, doc }: Curve3dPanelProps) {
  const { t, language } = useI18n();
  return (
    <FeatureDialogPanel id="curve3d" failure={failureNotice(t, state, doc, usesDecimalComma(language))} failureReserve={failureReserve(t)}>
      <FeatureDialog
        id="curve3d"
        title={t("steps.curve3d.title")}
        glyph={CURVE3D_GLYPH}
        ariaLabel={t("steps.curve3d.title")}
        closeLabel={t("steps.curve3d.close")}
        fields={dialogFields(t, state, doc, command)}
        message={dialogMessage(t, state)}
        messageReserve={messageReserve(t)}
        focusKey={`${state.featureId ?? ""}:${state.draft.kind}`}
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
