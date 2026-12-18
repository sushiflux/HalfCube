// What the extrude command puts over the 3D view: the hint while it asks for an area, and the dialog with the notice for a problem
// under it. The notice is laid over the view (absolute, under the dialog), so a problem appearing or going away moves nothing.
import { useCallback, useMemo } from "react";
import { documentScope, fieldSlotId } from "../../document/expression-bindings.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import { useI18n } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import { FeatureDialogPanel, PickHint } from "../../ui/feature-dialog/index.ts";
import { ExtrudeDialog } from "./ExtrudeDialog.tsx";
import type { ExtrudeCommand, ExtrudeState } from "./extrude-command.ts";
import type { ExtraKey } from "./extrude-extras.ts";
import { failureReserve } from "../common/message-reserve.ts";
import { failureText } from "./extrude-messages.ts";
import type { FieldLimit } from "../common/max-value-texts.ts";

/** The hint bar over the view while the command asks for an area (like the hint when a sketch plane is chosen). */
export function PickProfileHint() {
  const { t } = useI18n();
  return <PickHint testId="pick-profile-hint" glyph="fnExtrude" text={t("steps.extrude.pickHint")} keyLabel={t("steps.extrude.pickHintKey")} />;
}

export interface ExtrudePanelProps {
  command: ExtrudeCommand;
  state: ExtrudeState;
  profileLabel: string | null;
  /** The texts of the further areas of a sketch input, in the order of the choice. */
  regionLabels?: readonly string[];
  /** "Fläche · Körper1" for a face input, or null. */
  faceLabel?: string | null;
  /** The document: a failure names its steps and shapes ("Skizze1", "Rechteck 1") with it. */
  doc: HalfCubeDocument;
  /** How far the taper can lean in (max.) and out (min.) for the chosen area and what its field reads to; absent: no limit row. */
  limit?: FieldLimit;
  /** The same for the taper of the second side (two sides only). */
  limit2?: FieldLimit;
}

export function ExtrudePanel({ command, state, profileLabel, regionLabels = [], faceLabel = null, doc, limit, limit2 }: ExtrudePanelProps) {
  const { t, language } = useI18n();
  const failure = state.failure;
  const text = useMemo(() => (failure ? failureText(t, failure, { doc, decimalComma: usesDecimalComma(language) }) : null), [t, failure, doc, language]);
  // The names of the document for a formula in the distance field; this step's own distance is the value being edited.
  const featureId = state.featureId;
  const scope = useMemo(() => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, ["distance"])), [doc, featureId]);
  // The same for the fields beyond the distance: each one's own slot is the value being edited.
  const scopeFor = useCallback((key: ExtraKey) => documentScope(doc, featureId === null ? undefined : fieldSlotId(featureId, [key])), [doc, featureId]);
  return (
    <FeatureDialogPanel id="extrude" failure={text} failureReserve={failureReserve(t, "extrude")} note={!text && state.profileGone ? { testId: "extrude-profile-gone", text: t("steps.extrude.profileGone") } : null}>
      <ExtrudeDialog command={command} state={state} profileLabel={profileLabel} regionLabels={regionLabels} faceLabel={faceLabel} settings={doc.settings} scope={scope} scopeFor={scopeFor} doc={doc} {...(limit ? { limit } : {})} {...(limit2 ? { limit2 } : {})} />
    </FeatureDialogPanel>
  );
}
