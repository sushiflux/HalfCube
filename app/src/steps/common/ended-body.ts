// What a dialog says at a field whose body an earlier step ended (body_ended): which body, and which step took it away and how. A "Entfernen" step
// takes the body out of the result ("removed by"), a "Kombinieren" uses it up as a tool ("used up by"). The sentence is the field's lost sentence
// (pick `lost.text`), so the frame says it once, in the message line; a kind lists it in its `messageReserve` (endedBodyReserve). Pure: text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Problem } from "../../engine/generated/protocol.ts";
import { bodyNameOf, stepNameOf } from "./geom-words.ts";
import { SAMPLE_BODY } from "./message-reserve.ts";
import { endedBodyOf } from "./reference-problem.ts";

/** A step name as long as a real one. */
const SAMPLE_STEP = "Kombinieren12";

/** The sentence for the body a failed preview or OK says an earlier step ended; null for any other problem. */
export function endedBodyWords(t: Translate, doc: Pick<HalfCubeDocument, "timeline" | "components">, problem: Pick<Problem, "code" | "refs"> | null | undefined): string | null {
  const ended = endedBodyOf(problem);
  if (ended === null) return null;
  const removed = doc.timeline.find((f) => f.id === ended.step)?.type === "remove";
  return t(removed ? "featureDialog.bodyRemoved" : "featureDialog.bodyUsedUp", { body: bodyNameOf(t, doc, ended.body), step: stepNameOf(t, doc, ended.step) });
}

/** Both sentences with names as long as real ones: the room a dialog keeps in its message line for them. */
export function endedBodyReserve(t: Translate): string[] {
  return [t("featureDialog.bodyRemoved", { body: SAMPLE_BODY, step: SAMPLE_STEP }), t("featureDialog.bodyUsedUp", { body: SAMPLE_BODY, step: SAMPLE_STEP })];
}
