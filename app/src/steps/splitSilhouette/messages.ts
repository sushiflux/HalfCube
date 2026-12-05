// The words of the silhouette split dialog besides the shared ones (split-common/messages.ts): every text its message line can show, for the room under
// the fields. Pure: text in, text out.
import type { Translate } from "../../i18n/core.ts";
import { commonReserve } from "../split-common/messages.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

/** Every text the dialog's message line can show (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line.
    ...endedBodyReserve(t),
    t("steps.splitSilhouette.facesLost"),
    t("steps.splitSilhouette.facesAmbiguous"),
    t("steps.splitSilhouette.bodyLost"),
    t("steps.splitSilhouette.directionLost"),
    t("steps.splitSilhouette.directionAmbiguous"),
    t("steps.splitSilhouette.directionUnsuitable"),
    t("steps.splitSilhouette.hint"),
    t("steps.splitSilhouette.hintEmpty"),
    ...commonReserve(t, "splitSilhouette"),
  ];
}
