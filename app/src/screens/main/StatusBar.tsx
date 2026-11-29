// The status bar: what is selected, how many steps failed, the unit and the version. The version carries the channel
// symbol; the program kind is a data attribute for tests, not text. The early-access label next to it is a button that opens
// "About HalfCube". After "Bereit" comes the line about the active view (its room is reserved for the longest text, so nothing moves).
import { EARLY_ACCESS } from "../../about/catalogue.ts";
import { aboutStore } from "../../about/state.ts";
import { branding } from "../../branding.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { currentVersion } from "../../version.ts";
import type { StatusMessage } from "./use-view-keys.ts";

export interface StatusBarProps {
  /** The line about the active view and the longest text it can have (reserved), or null before the views run. */
  view: { text: string; reserve: string } | null;
  /** What the user selected, or null. */
  selection: string | null;
  /** The selection filters, "Durch auswählen" and the brush size when they are not at their start values (null = nothing to say). */
  selectNote: string | null;
  /** Text while a sketch is open. */
  editing: string | null;
  /** A confirmation or hint that is shown for a few seconds (a saved view, an empty key), or null. */
  message: StatusMessage | null;
  problemCount: number;
  onProblems: () => void;
  /** The document unit as the interface says it ("mm", "Zoll"). */
  unit: string;
}

export function StatusBar({ view, selection, selectNote, editing, message, problemCount, onProblems, unit }: StatusBarProps) {
  const t = useT();
  return (
    <footer className="flex h-[22px] flex-none items-center gap-[18px] border-t border-line bg-surface px-3 text-[12px] whitespace-nowrap text-muted" data-testid="status-bar" data-platform="desktop">
      <span>{editing ?? t("main.status.ready")}</span>
      {view ? (
        // The longest possible text takes the room (a pseudo element, not text of the page), the real text stands in it.
        <span
          data-testid="status-view"
          data-reserve={view.reserve}
          className="inline-block before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-reserve)]"
        >
          {view.text}
        </span>
      ) : null}
      <span data-testid="status-selection">{selection ? t("main.status.selection", { name: selection }) : t("main.status.noSelection")}</span>
      {selectNote ? (
        <span data-testid="status-select" className="font-semibold text-fg">
          {selectNote}
        </span>
      ) : null}
      {problemCount > 0 ? (
        <button type="button" onClick={onProblems} data-testid="status-problems" className="inline-flex cursor-pointer items-center gap-[5px] font-semibold text-error">
          <span className="text-[14px]">
            <Glyph name="warning" />
          </span>
          {t("main.status.problems", { count: problemCount })}
        </button>
      ) : null}
      {/* The message has the free room between the left and the right group and is always there (empty when there is none), so nothing moves when it comes and goes. */}
      <span
        role="status"
        aria-live="polite"
        data-testid="status-message"
        data-tone={message?.tone ?? ""}
        className={cx("min-w-0 flex-1 truncate", message?.tone === "warning" ? "font-semibold text-fg" : "text-fg")}
      >
        {message?.text ?? ""}
      </span>
      <span className="flex gap-[18px]">
        <span data-testid="status-unit">{t("main.status.unit", { unit })}</span>
        <span className="inline-flex items-center gap-2">
          <span data-testid="version">
            {branding.name} {currentVersion().display}
          </span>
          {EARLY_ACCESS ? (
            <button
              type="button"
              aria-label={t("main.status.earlyAccessOpen")}
              onClick={() => aboutStore.open()}
              data-testid="status-early"
              className="inline-flex h-[18px] cursor-pointer items-center rounded-ctl border border-line bg-primary-soft px-[7px] text-[11px] leading-none font-semibold text-fg hover:border-line-strong"
            >
              {t("main.status.earlyAccess")}
            </button>
          ) : null}
        </span>
      </span>
    </footer>
  );
}
