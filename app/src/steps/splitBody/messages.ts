// The words of the split body dialog besides the shared ones (split-common/messages.ts): every text its message line can show, for the room under the
// fields. Pure: text in, text out.
import type { Translate } from "../../i18n/core.ts";
import { commonReserve } from "../split-common/messages.ts";
import { endedBodyReserve } from "../common/ended-body.ts";

/** A piece count as long as a real one, for the room of the hint. */
const SAMPLE_PIECES = 12;

/** Every text the dialog's message line can show (FeatureDialog `messageReserve`). */
export function messageReserve(t: Translate): string[] {
  return [
    // The sentences of a lost or ambiguous pick field: the frame says the first one in this line.
    ...endedBodyReserve(t),
    t("steps.splitBody.bodyLost"),
    t("steps.splitBody.toolsLost"),
    t("steps.splitBody.toolsAmbiguous"),
    t("steps.splitBody.toolsUnsuitable"),
    t("steps.splitBody.hint", { pieces: SAMPLE_PIECES }),
    t("steps.splitBody.hintEmpty"),
    ...commonReserve(t, "splitBody"),
  ];
}
