// "Als Referenzmaß" / "Als treibendes Maß": a small card under the hint line while the select tool has exactly one dimension selected. It switches the
// dimension between driving and reference (only displaying, in brackets) in place: same number, name and label, the value stays (a reference
// dimension that becomes a driving one takes the measured value). A work action on the selection, not a setting; the card is the shared one of the
// sketch actions (SketchActionCard.tsx). The right button has no menu in the sketch (E101), so this card is the one way.
import { useT } from "../../i18n/runtime.ts";
import type { SketchView } from "../../model/index.ts";
import { switchableDimension, switchTexts } from "./dimension-mode.ts";
import { SketchActionCard } from "./SketchActionCard.tsx";
import type { SessionState, SketchSession } from "./session.ts";

export function DimensionModeCard({ session, state, view }: { session: SketchSession; state: SessionState; view: SketchView }) {
  const t = useT();
  if (state.tool !== "select" || state.inProgress || state.dimEdit) return null;
  const d = switchableDimension(view, state.selection);
  if (!d) return null;
  const text = switchTexts(d);
  return (
    <SketchActionCard
      label={t(text.label)}
      hint={t(text.hint)}
      glyph="dimension"
      testId="sketch-dimension-mode"
      onClick={() => void session.setSelectedDimensionDriving(!d.driving)}
    />
  );
}
