// "Spline schließen" / "Spline öffnen": a small card under the hint line while the select tool has exactly one spline selected that can change
// between the two (model/sketch-modify/spline-close.ts splineCloseChoice; a piece that was cut, offset or projected cannot and gets no card). A work
// action on the selection, not a setting; the card is the shared one of the sketch actions (SketchActionCard.tsx). The right button has no menu in
// the sketch, so this card is the one way.
import { useT } from "../../i18n/runtime.ts";
import type { SketchView } from "../../model/index.ts";
import { splineCloseChoice } from "../../model/sketch-modify/spline-close.ts";
import { SketchActionCard } from "./SketchActionCard.tsx";
import type { SessionState, SketchSession } from "./session.ts";

export function SplineCloseCard({ session, state, view }: { session: SketchSession; state: SessionState; view: SketchView }) {
  const t = useT();
  if (state.tool !== "select" || state.inProgress || state.dimEdit) return null;
  const choice = splineCloseChoice(view, state.selection);
  if (!choice) return null;
  const word = choice.closed ? "close" : "open";
  const fit = view.splines.find((n) => n.id === choice.id)?.fit !== undefined;
  return (
    <SketchActionCard
      label={t(`sketch.splineEnds.${word}`)}
      hint={t(`sketch.splineEnds.${word}Hint`)}
      glyph={fit ? "toolSplineFit" : "toolSplineCtrl"}
      testId="sketch-spline-close"
      onClick={() => void session.changeSelectedSplineEnds()}
    />
  );
}
