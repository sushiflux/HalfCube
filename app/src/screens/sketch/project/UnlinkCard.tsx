// "Verknüpfung lösen" and "Projektion entfernen": two small cards side by side under the hint line (the column of SketchMode.tsx, where the
// switches of a tool stand) while the select tool has projected elements selected that came from a projection. Work actions on the selection,
// not settings; each card is the shared one of the sketch actions (SketchActionCard.tsx). The right button has no menu in the sketch (E101), so
// the cards (and Delete for the removal) are the way to them.
import { useT } from "../../../i18n/runtime.ts";
import type { SketchView } from "../../../model/editors.ts";
import { SketchActionCard } from "../SketchActionCard.tsx";
import type { SessionState, SketchSession } from "../session.ts";
import { unlinkableIds } from "./unlink.ts";

/** The card itself: a frame of the options card with one frameless button over its full area. */
export function UnlinkCardView({ label, hint, onUnlink }: { label: string; hint: string; onUnlink: () => void }) {
  return <SketchActionCard label={label} hint={hint} glyph="linkOff" testId="sketch-unlink" onClick={onUnlink} />;
}

/** "Projektion entfernen": the same card shell, the symbol in the destructive colour. */
export function RemoveProjectionCardView({ label, hint, onRemove }: { label: string; hint: string; onRemove: () => void }) {
  return <SketchActionCard label={label} hint={hint} glyph="trash" tone="danger" testId="sketch-projection-remove" onClick={onRemove} />;
}

export function UnlinkCard({ session, state, view }: { session: SketchSession; state: SessionState; view: SketchView }) {
  const t = useT();
  if (state.tool !== "select" || state.inProgress || unlinkableIds(view, state.selection).length === 0) return null;
  return (
    <div className="pointer-events-none flex flex-wrap items-start gap-2">
      <UnlinkCardView label={t("sketch.project.unlink")} hint={t("sketch.project.unlinkHint")} onUnlink={() => void session.unlinkSelected()} />
      <RemoveProjectionCardView label={t("sketch.project.remove")} hint={t("sketch.project.removeHint")} onRemove={() => void session.removeSelectedProjections()} />
    </div>
  );
}
