// The list of the dialog "Darstellung": the entry "none" first, then the group "Im Dokument" and the group "Bibliothek", each with its count and one row per
// appearance (ball, name, its metalness and roughness, a tag for the user's own entries, how many bodies use it), and under it the preview of the chosen row:
// two balls on a light and a dark ground, its name and its three values. Props only (the dialog holds the state), so it can be drawn by static markup in a
// test. The list is a listbox: the arrow keys move the choice, Home and End jump, and the highlighted row is the choice (there is no second step between
// "highlighted" and "chosen"). The list takes the height the window leaves; the preview and the buttons keep theirs.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { useT } from "../../i18n/runtime.ts";
import { AppearancePreview, AppearanceSphere, AppearanceValues, type SphereLook } from "../../ui/appearance-preview/index.ts";
import { cx } from "../../ui/cx.ts";
import { revealRow } from "./scroll-reveal.ts";
import { listValues, NO_APPEARANCE, type AppearanceGroups, type AppearanceRow } from "./appearance-model.ts";

/** The height of a two-line row in CSS px (a 30 px ball and the padding of 4 px above and below). */
export const ROW_HEIGHT = 44;
/**
 * The height of the list follows the window's height: the window keeps what is not the list (fields, the preview, the buttons, the bars around the view) at
 * about 700 px, and the list gets the rest, never less than the entry "none", a group head and a bit of a row, never more than eight rows. A window too
 * short for even that scrolls as a whole. (The list has to be given a height: it cannot be left to shrink first, because a flex column counts the
 * whole list as its least height.)
 */
export const LIST_HEIGHT = "clamp(100px, calc(100vh - 650px), 352px)";

/** Where the chosen appearance comes from, for the line at the head of the preview. */
export type PreviewFrom = "nothing" | "none" | "document" | "own" | "library";

export interface AppearanceListProps {
  groups: AppearanceGroups;
  /** The search text (it decides which empty text a group shows). */
  query: string;
  /** The value of the chosen row ("" for none chosen). */
  value: string;
  onChange: (value: string) => void;
  /** The look the preview shows (the chosen row's values, or what the target is drawn with once "none" is chosen); null: the empty ring. */
  previewLook: SphereLook | null;
  /** The name under the preview; null: nothing chosen. */
  previewName: string | null;
  previewFrom: PreviewFrom;
  /** What "none" means for this target (shown in the place of the values while it is chosen); null while another row is chosen. */
  note: string | null;
}

function GroupHead({ id, title, count }: { id: string; title: string; count: number }) {
  return (
    <div id={id} className="sticky top-0 z-10 flex items-center justify-between border-t border-line bg-surface-2 py-[5px] pr-3.5 pl-3.5 text-[12px] font-semibold">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
      {title}
      <span className="font-medium text-muted tabular-nums">{count}</span>
    </div>
  );
}

const ROW_CLASS =
  "relative flex w-full cursor-pointer items-center gap-2.5 py-1 pr-3.5 pl-3.5 text-left text-[13px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary";

export function AppearanceList({ groups, query, value, onChange, previewLook, previewName, previewFrom, note }: AppearanceListProps) {
  const t = useT();
  const list = useRef<HTMLDivElement>(null);
  const values = listValues(groups);
  const searching = query.trim() !== "";
  const nothingFound = searching && groups.document.length === 0 && groups.library.length === 0;
  // When the dialog opens, the chosen row is scrolled so it shows whole with its neighbours under the sticky group head (also after the dialog's own focus has scrolled the list).
  useEffect(() => {
    const reveal = () => {
      const chosen = list.current?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
      if (chosen) revealRow(chosen);
    };
    reveal();
    const frame = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(frame);
    // Only on open: later choices must not move the list under the pointer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const move = (event: KeyboardEvent<HTMLElement>): void => {
    const at = values.indexOf(value);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = Math.min(values.length - 1, at + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, at <= 0 ? 0 : at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = values.length - 1;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    const target = values[next]!;
    onChange(target);
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-value="${CSS.escape(target)}"]`)?.focus());
  };
  const row = (r: AppearanceRow) => {
    const selected = r.value === value;
    return (
      <button
        key={r.value}
        type="button"
        role="option"
        aria-selected={selected}
        tabIndex={selected ? 0 : -1}
        data-value={r.value}
        data-testid={`appearance-row-${r.value}`}
        onClick={() => onChange(r.value)}
        className={cx(ROW_CLASS, "scroll-mt-9 scroll-mb-2", selected ? "bg-primary-soft font-semibold" : "bg-surface font-medium hover:bg-surface-2")}
        style={{ minHeight: ROW_HEIGHT }}
      >
        {selected ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" /> : null}
        <AppearanceSphere look={r.look} size={30} />
        <span className="min-w-0 flex-1 leading-[1.3] [overflow-wrap:anywhere]">
          {r.name}
          <span className="block text-[11px] font-medium text-muted tabular-nums">
            {t("steps.materials.appearanceValues", { metalness: Math.round(r.look.metalness * 100), roughness: Math.round(r.look.roughness * 100) })}
          </span>
        </span>
        {r.own ? <span className="flex-none rounded-sm border border-primary px-1.5 text-[11px] leading-4 font-semibold text-fg">{t("steps.materials.sourceOwn")}</span> : null}
        <span className="min-w-[52px] flex-none text-right text-[11px] font-medium text-muted tabular-nums">
          {r.usage === 0 ? "" : r.usage === 1 ? t("steps.materials.usageOne") : t("steps.materials.usage", { count: r.usage })}
        </span>
      </button>
    );
  };
  const empty = (id: string, text: string) => (
    <p data-testid={`appearance-group-empty-${id}`} className="px-3.5 pb-2 text-[12.5px] text-muted">
      {text}
    </p>
  );
  return (
    <div data-testid="appearance-list-block" className="flex flex-col">
      <div
        ref={list}
        role="listbox"
        aria-label={t("steps.appearance.list.rows")}
        onKeyDown={move}
        data-testid="appearance-list"
        style={{ height: LIST_HEIGHT }}
        className="-mx-3.5 overflow-y-auto overscroll-contain"
      >
        <button
          type="button"
          role="option"
          aria-selected={value === NO_APPEARANCE}
          tabIndex={value === NO_APPEARANCE || value === "" ? 0 : -1}
          data-value={NO_APPEARANCE}
          data-testid={`appearance-row-${NO_APPEARANCE}`}
          onClick={() => onChange(NO_APPEARANCE)}
          className={cx(ROW_CLASS, "min-h-[34px]", value === NO_APPEARANCE ? "bg-primary-soft font-semibold" : "bg-surface font-medium hover:bg-surface-2")}
        >
          {value === NO_APPEARANCE ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" /> : null}
          <AppearanceSphere look={null} size={30} />
          <span className="min-w-0 flex-1 leading-[1.3] [overflow-wrap:anywhere]">{t("steps.appearance.none")}</span>
        </button>
        {nothingFound ? (
          <p data-testid="appearance-empty" className="px-3.5 py-4 text-[12.5px] leading-[1.45] text-muted">
            {t("steps.appearance.emptyAll", { query: query.trim() })}
          </p>
        ) : (
          <>
            <div role="group" aria-labelledby="appearance-group-document" data-testid="appearance-group-document">
              <GroupHead id="appearance-group-document" title={t("steps.materials.groupDocument")} count={groups.document.length} />
              {groups.document.length > 0 ? groups.document.map(row) : empty("document", searching ? t("steps.appearance.emptyMatches") : t("steps.appearance.emptyDocument"))}
            </div>
            <div className="h-2.5" />
            <div role="group" aria-labelledby="appearance-group-library" data-testid="appearance-group-library">
              <GroupHead id="appearance-group-library" title={t("steps.materials.groupLibrary")} count={groups.library.length} />
              {groups.library.length > 0 ? groups.library.map(row) : empty("library", t("steps.appearance.emptyMatches"))}
            </div>
          </>
        )}
      </div>

      <div className="relative -mx-3.5 mt-2 flex shrink-0 items-center justify-between border-t border-line bg-surface-2 py-[5px] pr-3.5 pl-3.5 text-[12px] font-semibold">
        <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-primary" />
        {t("steps.appearance.previewHead")}
        <span data-testid="appearance-preview-from" className="min-w-0 pl-2 text-right font-medium text-muted">
          {t(`steps.appearance.previewFrom.${previewFrom}`)}
        </span>
      </div>
      <div className="shrink-0 pt-2">
        <AppearancePreview look={previewLook} name={previewName} values={false} ball={58} height={72} />
        {/* The three values, or what "none" means: one place of the same height, so the choice of "none" moves nothing. */}
        <div data-testid="appearance-detail" className="mt-2 min-h-[44px]">
          {note === null ? (
            <AppearanceValues look={previewLook} />
          ) : (
            <p data-testid="appearance-note" className="text-[12px] leading-[1.35] text-muted">
              {note}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
