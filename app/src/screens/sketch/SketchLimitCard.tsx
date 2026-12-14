// The largest value of the sketch tool's number: a small card under the hint line (the column of SketchMode.tsx) with the
// slider and "max. 17,07 mm" of the fillet's radius, the same two rows the dialogs of the body steps show (ui/feature-dialog/LimitField.tsx) and the same
// words (steps/common/max-value-texts.ts). The sketch needs no engine for it: the radius that every chosen corner still takes comes from the geometry of
// the corners (model/fillet-math.ts largestFilletRadius), so the answer is there at once and never "Maximum wird berechnet". With several corners the
// corner that sets the limit is named ("Ecke 2 begrenzt") and lit up in the view while the pointer is on its name. The slider and a click on "max." write
// into the value field of the tool like typing does, so the rubber band follows; the corners are made as always (Enter or a click on empty space).
import type { DocumentSettings } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import type { MaxResult } from "../../model/max-value.ts";
import { limitRow, type LimitAnswers, type LimitFormat } from "../../steps/common/max-value-texts.ts";
import { LimitField } from "../../ui/feature-dialog/index.ts";
import type { LargestFillet } from "../../model/fillet-math.ts";
import type { SessionState, SketchSession } from "./session.ts";

/** The answer of the sketch search in the shape the rows of the dialogs read. */
export function answerOf(largest: LargestFillet): MaxResult {
  switch (largest.state) {
    case "found":
      return { state: "found", valid: largest.valid, invalid: largest.invalid, limit: null };
    case "unbounded":
      return { state: "unbounded", bound: largest.bound };
    case "none":
      return { state: "none", limit: null };
    case "unknown":
      return { state: "unknown", reason: "time" };
  }
}

export function SketchLimitCard({ session, state, settings, decimalComma }: { session: SketchSession; state: SessionState; settings: DocumentSettings; decimalComma: boolean }) {
  const t = useT();
  const limit = state.limit;
  if (!limit) return null;
  const format: LimitFormat = { kind: "length", settings, decimalComma };
  const answers: LimitAnswers = { up: answerOf(limit.largest) };
  const spec = limitRow(t, {
    id: "sketch-limit",
    testId: "sketch-limit",
    name: t("sketch.typed.filletRadius"),
    answers,
    format,
    value: limit.value,
    setText: (text: string) => session.setTyped(limit.field, text),
    slider: true,
  });
  // The place: the corner that sets the limit, named when there are several; nothing to name for one. A corner that no radius fits says so.
  const largest = limit.largest;
  if (largest.state === "found" && limit.corners > 1) {
    spec.detail = t("sketch.limit.corner", { n: largest.corner + 1 });
    spec.onDetailHover = (on: boolean) => session.hoverLimit(on);
    if (limit.hot) spec.detailHot = true;
  } else if (largest.state === "none") {
    spec.detail = t("sketch.limit.none");
  }
  return (
    <div
      role="group"
      aria-label={t("sketch.limit.group")}
      data-overlay=""
      data-testid="sketch-limit-card"
      className="pointer-events-auto w-[260px] max-w-full rounded-ctl border border-line-strong bg-surface px-3 py-1.5 shadow-card"
    >
      <LimitField spec={spec} />
    </div>
  );
}
