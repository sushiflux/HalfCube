// The notes about constraints that repeat what is fixed already, in a small box of its own under the palette, like the list of what is still
// missing. Two kinds: constraints that are partly fixed already (the solver reports them; the sketch is still solved), and the constraint or dimension
// the user just added that the sketch fixes already although it solves (a perpendicular next to a horizontal and a vertical on lines drawn a little
// off): the box names what fixes it, each name a button that selects it (and lights it up while the pointer or the focus is on it). Both are rare
// states, so they get no reserved room inside the palette (that left a permanent hole of three empty lines); the box appears under the palette, which keeps
// its size, and the text stands there in full (the list of names wraps; where the column is too short, the whole column scrolls, SketchMode.tsx).
// It comes last in the column, so its appearing or going moves nothing else. The second note goes with the next action (SessionState.explained).
import type { DocumentSettings } from "../../document/types.ts";
import { useI18n, useT } from "../../i18n/runtime.ts";
import { usesDecimalComma } from "../../i18n/registry.ts";
import type { SketchView } from "../../model/index.ts";
import { cx } from "../../ui/cx.ts";
import type { SketchSession } from "./session.ts";
import { explainedEntries, partlyFixedHint } from "./status-model.ts";

export interface SketchPartlyFixedProps {
  session: SketchSession;
  view: SketchView;
  settings?: DocumentSettings;
  /** What fixes the constraint or dimension the last edit added (SessionState.explained). */
  explained: readonly string[];
}

export function SketchPartlyFixed({ session, view, settings, explained }: SketchPartlyFixedProps) {
  const t = useT();
  const { language } = useI18n();
  const decimalComma = usesDecimalComma(language);
  const text = partlyFixedHint(t, view, decimalComma, settings);
  const entries = explainedEntries(t, view, explained, decimalComma, settings);
  if (text === null && entries.length === 0) return null;
  return (
    <div
      role="status"
      data-overlay=""
      data-testid="sketch-status-partial"
      className="pointer-events-auto relative shrink-0 overflow-hidden rounded-card border border-line-strong bg-surface shadow-card"
    >
      <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-warning" />
      {text !== null ? <p className="py-2 pr-3 pl-3.5 text-[12px] leading-[1.35] text-muted">{text}</p> : null}
      {entries.length > 0 ? (
        <div data-testid="sketch-status-explained" className={cx("py-2 pr-3 pl-3.5 text-[12px] leading-[1.35] text-muted", text !== null && "border-t border-line")}>
          <p>{t("sketch.status.explainedLead")}</p>
          <ul className="my-1 flex flex-col items-start gap-1">
            {entries.map((e) => (
              <li key={e.ids.join(" ")} className="max-w-full">
                <button
                  type="button"
                  data-testid="explained-entry"
                  data-ids={e.ids.join(" ")}
                  onMouseEnter={() => session.highlightFact(e.ids)}
                  onMouseLeave={() => session.highlightFact(null)}
                  onFocus={() => session.highlightFact(e.ids)}
                  onBlur={() => session.highlightFact(null)}
                  onClick={() => session.focusFact(e.ids)}
                  className="max-w-full cursor-pointer rounded-ctl border border-line-strong bg-surface px-1.5 py-0.5 text-left font-semibold text-fg hover:bg-surface2 focus-visible:bg-surface2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                >
                  {e.label}
                </button>
              </li>
            ))}
          </ul>
          <p>{t("sketch.status.explainedTail")}</p>
        </div>
      ) : null}
    </div>
  );
}
