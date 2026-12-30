// The list under "Aus dem Netz". Before the user presses the button nothing is asked for; then the finds as tiles, or why there are none. The heading of the finds names
// where they are from and keeps its place when the button for other words lies over it, so nothing below moves.
import { useRef, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { usesDecimalComma } from "../../../i18n/registry.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { NetFind } from "../../../net-surfaces/net-surfaces.ts";
import { netSurfaceText } from "../../../net-surfaces/problem.ts";
import type { NetSurfaceError } from "../../../net-surfaces/types.ts";
import { AppearanceSphere } from "../../../ui/appearance-preview/index.ts";
import { Button } from "../../../ui/Button.tsx";
import { cx } from "../../../ui/cx.ts";
import { ErrorNotice } from "../../../ui/ErrorNotice.tsx";
import { Glyph } from "../../../ui/Glyph.tsx";
import { IconRefresh } from "../../../ui/icons.tsx";
import { softHyphens } from "../../../ui/soft-hyphens.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { groupOf, loadedText, megabytes, searchWords, type NetOffer } from "./net-model.ts";
import { BALL, TILE, TILE_GRID, TILE_ON, walkTiles } from "./tile-grid.ts";

export interface NetResultsProps {
  offer: NetOffer;
  query: string;
  /** Key of a kind; "": all. */
  kind: string;
  kinds: readonly { value: string; label: string }[];
  marks: ReadonlySet<string>;
  blocked: string | null;
}

/** A find whose picture could not be had: a plain grey ball. */
const PLAIN = { color: "#b8bec6", metalness: 0, roughness: 0.6 } as const;

function Bar({ part, testId }: { part: number; testId: string }) {
  return (
    <span aria-hidden="true" className="block h-[3px] w-full overflow-hidden bg-line">
      <span data-testid={testId} className="block h-full bg-primary transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.round(Math.min(1, Math.max(0, part)) * 100)}%` }} />
    </span>
  );
}

export function NetResults({ offer, query, kind, kinds, marks, blocked }: NetResultsProps) {
  const { t, language } = useI18n();
  const comma = usesDecimalComma(language);
  const { finder, loader } = offer;
  const { search } = useSyncExternalStore(finder.subscribe, finder.getState), { loading } = useSyncExternalStore(loader.subscribe, loader.getState);
  const root = useRef<HTMLDivElement>(null);
  const kindName = (value: string | null): string => (value ? (kinds.find((k) => k.value === value)?.label ?? "") : "");
  const words = searchWords(query, kindName(kind));
  const start = (): void => {
    // The button goes while it searches; the list keeps the keyboard, so Esc and Tab go on from here.
    root.current?.focus({ preventScroll: true });
    void finder.search(query, groupOf(kind));
  };
  const asked = search.kind === "idle" ? null : search.asked;
  const same = asked !== null && asked.query === query.trim() && asked.group === groupOf(kind);
  const askedWords = asked ? searchWords(asked.query, kindName(asked.group)) : "";

  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape") return;
    if (loading) loader.cancelLoad();
    else if (search.kind === "searching") finder.cancelSearch();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const problem = (error: NetSurfaceError, again: () => void, testId: string): ReactNode => {
    const { headline, code, details } = netSurfaceText(t, error);
    return (
      <ErrorNotice
        headline={headline}
        code={code}
        details={details}
        reportable="small"
        data-testid={testId}
        actions={
          <Button size="sm" icon={<IconRefresh />} onClick={again} data-testid={`${testId}-retry`}>
            {t("steps.appearance.net.retry")}
          </Button>
        }
      />
    );
  };

  const tile = (find: NetFind, reachable: boolean) => {
    const value = offer.valueOf(find), on = value !== null && marks.has(value), here = offer.inProject(find), run = loading?.id === find.id ? loading : null;
    const size = t("steps.appearance.net.size", { size: megabytes(find.bytes, comma) });
    const state = run ? t("steps.appearance.net.loading", { done: loadedText(run.bytes, comma), size: megabytes(run.total, comma) }) : here ? t("steps.appearance.net.inProject") : size;
    return (
      <div key={find.id} className="relative flex min-w-0">
        <Tip label={blocked ?? ""} fixed className="min-w-0 flex-1 *:flex-1">
          <button
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${find.name}, ${state}`}
            aria-busy={run !== null || undefined}
            aria-disabled={blocked !== null || undefined}
            tabIndex={reachable ? 0 : -1}
            data-surface-tile=""
            data-testid={`net-find-${find.id}`}
            onClick={() => {
              if (blocked === null && !run) offer.onTake(find);
            }}
            className={cx(TILE, "scroll-mt-9", on ? TILE_ON : "border-line bg-surface", blocked !== null ? "cursor-not-allowed" : cx("cursor-pointer", !on && "hover:bg-surface-2"))}
          >
            <span className={cx("grid place-items-center", blocked !== null && "opacity-45")} style={{ width: BALL, height: BALL }}>
              {find.ball === null ? <AppearanceSphere look={PLAIN} size={BALL} /> : <img src={find.ball} alt="" draggable={false} width={BALL} height={BALL} decoding="async" className="block" />}
            </span>
            <span className="flex min-h-[30px] w-full items-center justify-center [overflow-wrap:anywhere]">
              <span lang="en" className="w-full">
                {softHyphens(find.name)}
              </span>
            </span>
            {/* Room for the longest line, so a tile that loads is as high as the others. */}
            <span className="flex min-h-[28px] w-full items-center justify-center text-[11px] leading-[1.25] font-normal text-muted tabular-nums">{state}</span>
            <span className="absolute inset-x-0 bottom-0 overflow-hidden rounded-b-ctl">{run ? <Bar part={run.total > 0 ? run.bytes / run.total : 0} testId="net-load-bar" /> : null}</span>
          </button>
        </Tip>
        {run ? (
          <button
            type="button"
            aria-label={t("steps.appearance.net.cancelLoad", { name: find.name })}
            data-testid="net-load-cancel"
            onClick={() => loader.cancelLoad()}
            className="absolute top-0.5 right-0.5 grid size-7 cursor-pointer place-items-center rounded-full bg-surface text-[14px] text-muted hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <Glyph name="close" strokeWidth={1.8} />
          </button>
        ) : null}
      </div>
    );
  };

  const searchButton = (place: string) => (
    <button
      type="button"
      data-testid="net-search"
      onClick={start}
      className={cx("flex min-w-0 cursor-pointer items-center rounded-ctl border border-line-strong bg-surface text-left leading-[1.25] font-semibold hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary", place)}
    >
      <span className="flex-none text-[20px] text-primary">
        <Glyph name="globe" />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{words ? t("steps.appearance.net.askFor", { query: words }) : t("steps.appearance.net.ask")}</span>
    </button>
  );

  const finds = search.kind === "found" ? search.finds : [];
  const more = search.kind === "found" ? search.more : "none";
  const first = finds.findIndex((f) => marks.has(offer.valueOf(f) ?? ""));
  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} data-testid="net-results" data-state={search.kind} className="flex flex-col gap-2.5 outline-none">
      {/* Over the finds the row stays in sight while they scroll: it says where they are from. */}
      <div className={cx("flex flex-none items-stretch", search.kind === "found" ? "sticky -top-2 z-10 -mt-2 -mb-2.5 bg-surface pt-2 pb-1.5" : "relative min-h-12")}>
        {search.kind === "searching" ? (
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span role="status" className="text-[13px] font-medium [overflow-wrap:anywhere]">
                {askedWords ? t("steps.appearance.net.searchingFor", { query: askedWords }) : t("steps.appearance.net.searching")}
              </span>
              <Bar part={search.part} testId="net-search-bar" />
            </span>
            <Button size="sm" onClick={() => finder.cancelSearch()} data-testid="net-search-cancel">
              {t("common.cancel")}
            </Button>
          </div>
        ) : search.kind === "found" ? (
          <>
            {/* Stays in its place under the button for other words, so the finds do not move. */}
            <h3 role="status" className={cx("text-[12px] font-semibold text-muted [overflow-wrap:anywhere]", !same && "invisible")} data-testid="net-found">
              {finds.length === 0 ? t("steps.appearance.net.nothing", { query: askedWords || "Poly Haven" }) : askedWords ? t("steps.appearance.net.found", { query: askedWords }) : t("steps.appearance.net.popular")}
            </h3>
            {same ? null : searchButton("absolute inset-x-0 top-0.5 min-h-[30px] gap-1.5 px-2 py-1 text-[12.5px]")}
          </>
        ) : search.kind === "failed" && same ? (
          // The message below has the button that tries again.
          <h3 className="self-center text-[12px] font-semibold text-muted [overflow-wrap:anywhere]">{askedWords || "Poly Haven"}</h3>
        ) : (
          searchButton("flex-1 gap-2.5 px-3 py-1.5 text-[13px]")
        )}
      </div>
      {search.kind === "idle" ? <p className="selectable text-[12px] leading-[1.45] text-muted">{t("steps.appearance.net.before")}</p> : null}
      {search.kind === "failed" ? problem(search.error, () => void finder.search(search.asked.query, search.asked.group), "net-failure") : null}
      {search.kind === "found" && finds.length === 0 ? <p className="selectable text-[12.5px] leading-[1.45] text-muted">{t("steps.appearance.net.nothingHint")}</p> : null}
      {finds.length > 0 ? (
        <div role="radiogroup" aria-label={t("steps.appearance.net.there")} onKeyDown={walkTiles} className={TILE_GRID}>
          {finds.map((find, i) => tile(find, i === Math.max(0, first)))}
        </div>
      ) : null}
      {typeof more === "object" ? problem(more, () => void finder.more(), "net-more-failure") : null}
      {more === "there" || more === "searching" ? (
        <Button size="sm" loading={more === "searching"} onClick={() => void finder.more()} data-testid="net-more" className="self-center">
          {t("steps.appearance.net.more")}
        </Button>
      ) : null}
      {search.kind === "found" ? (
        <p className="selectable text-[11.5px] leading-[1.45] text-muted" data-testid="net-source">
          {t("steps.appearance.net.source")}
        </p>
      ) : null}
    </div>
  );
}
