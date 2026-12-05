// "Verknüpfung lösen": a small card under the hint line (the column of SketchMode.tsx, where the switches of a tool stand) while the select
// tool has projected elements selected that came from a projection. A work action on the selection, not a setting. It has the card of the tool
// switches (SketchToolOptions.tsx): the same frame, shadow, text size and height, one row, the symbol in the accent colour like the symbol of the
// hint line. The whole card is the button (no frame inside a frame), its hint is our own tooltip. A context-menu entry on the selected
// projection would be the second way to it; it is not built.
import { useT } from "../../../i18n/runtime.ts";
import type { SketchView } from "../../../model/editors.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import type { SessionState, SketchSession } from "../session.ts";
import { unlinkableIds } from "./unlink.ts";

/** The card itself: a frame of the options card with one frameless button over its full area. */
export function UnlinkCardView({ label, hint, onUnlink }: { label: string; hint: string; onUnlink: () => void }) {
  return (
    <Tip label={hint} align="start" fixed className="pointer-events-auto">
      <div data-overlay="" data-testid="sketch-unlink" className="pointer-events-auto overflow-hidden rounded-ctl border border-line-strong bg-surface shadow-card">
        <button
          type="button"
          onClick={onUnlink}
          data-testid="sketch-unlink-button"
          className="flex h-8 w-full cursor-pointer items-center gap-2 px-3 text-[12.5px] font-medium whitespace-nowrap text-fg hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-primary"
        >
          <span className="text-[16px] text-primary">
            <Glyph name="linkOff" />
          </span>
          {label}
        </button>
      </div>
    </Tip>
  );
}

export function UnlinkCard({ session, state, view }: { session: SketchSession; state: SessionState; view: SketchView }) {
  const t = useT();
  if (state.tool !== "select" || state.inProgress || unlinkableIds(view, state.selection).length === 0) return null;
  return <UnlinkCardView label={t("sketch.project.unlink")} hint={t("sketch.project.unlinkHint")} onUnlink={() => void session.unlinkSelected()} />;
}
