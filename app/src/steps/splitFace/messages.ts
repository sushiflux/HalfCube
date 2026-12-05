// The words of the split face dialog besides the shared ones (split-common/messages.ts): every text its message line can show, for the room under the
// fields. Pure: text in, text out.
import type { Translate } from "../../i18n/core.ts";
import { commonReserve } from "../split-common/messages.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

/** Every text the dialog's message line can show (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line.
    ...endedBodyReserve(t),
    t("steps.splitFace.facesLost"),
    t("steps.splitFace.facesAmbiguous"),
    t("steps.splitFace.facesUpstream"),
    t("steps.splitFace.splitToolLost"),
    t("steps.splitFace.splitToolAmbiguous"),
    t("steps.splitFace.splitToolUnsuitable"),
    t("steps.splitFace.directionLost"),
    t("steps.splitFace.hint"),
    t("steps.splitFace.hintEmpty"),
    ...commonReserve(t, "splitFace"),
  ];
}
