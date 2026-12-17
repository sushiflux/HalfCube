// "Was kann HalfCube?": the feature overview in its own dialog (owner 2026-11-29). Corner-tab frame and title row as in
// "Alle Änderungen"; the six areas on the left with their entry counts (while typing: their hit counts, greyed out without a hit), the
// entries of the chosen area on the right. The window has a fixed size: choosing an area or typing only replaces the right side, and
// the line with the hit count has its room reserved. Esc closes (Modal), the focus starts in the search field.
import { useId, useRef, useState, type RefObject } from "react";
import { useI18n } from "../i18n/runtime.ts";
import { Modal } from "../ui/Modal.tsx";
import { CornerTabFrame, CornerTabHeader } from "../ui/CornerTabFrame.tsx";
import { ScrollArea } from "../ui/ScrollArea.tsx";
import { SearchField } from "../ui/SearchField.tsx";
import { Segmented } from "../ui/Segmented.tsx";
import { currentVersion } from "../version.ts";
import { AllChangesLink } from "../updates/AllChangesLink.tsx";
import { areaById, entryCount, features, pick, type FeatureAreaId } from "./data.ts";
import { FeatureEntries } from "./FeatureEntries.tsx";
import { buildDialogView } from "./search.ts";
import { featuresStore, useFeatures } from "./state.ts";

export function FeaturesDialog({ ready }: { ready: boolean }) {
  const { t } = useI18n();
  const state = useFeatures();
  const titleId = useId();
  const search = useRef<HTMLInputElement>(null);
  const open = ready && state !== null;
  return (
    <Modal open={open} onClose={() => featuresStore.close()} aria-labelledby={titleId} initialFocus={search} top="compact" className="h-[min(690px,calc(100vh-72px))] w-[min(820px,calc(100vw-32px))]">
      {/* The content is only mounted while the dialog is open, so every opening starts with an empty search. */}
      <Content titleId={titleId} search={search} closeLabel={t("features.close")} />
    </Modal>
  );
}

function Content({ titleId, search, closeLabel }: { titleId: string; search: RefObject<HTMLInputElement | null>; closeLabel: string }) {
  const { t, language } = useI18n();
  const state = useFeatures();
  // The dialog keeps showing the last state while it fades out.
  const shown = state ?? featuresStore.lastOpen();
  const [query, setQuery] = useState("");
  const view = buildDialogView(features, shown.area, query, language);
  const area = areaById(features, view.selected);
  const count = (n: number, searching: boolean) =>
    searching ? (n === 1 ? t("features.hitsOne") : t("features.hits", { count: n })) : n === 1 ? t("features.entriesOne") : t("features.entries", { count: n });
  const close = () => featuresStore.close();

  return (
    <>
      <CornerTabFrame className="h-full" data-testid="features-dialog" data-area={view.selected}>
        <div className="flex h-full min-h-0 flex-col text-fg">
          <CornerTabHeader line action={{ kind: "close", label: closeLabel, onClick: close, testId: "features-close" }} contentClassName="pl-6">
            <h2 id={titleId} className="text-[15px] font-semibold">
              {t("features.title")}
            </h2>
          </CornerTabHeader>
          <div className="flex-none px-6 pt-2.5 text-[12.5px] text-muted" data-testid="features-version">
            {t("features.versionLabel")} <span className="mono text-fg">{currentVersion().display}</span>
          </div>
          <div className="grid flex-none grid-cols-[236px_minmax(0,1fr)] items-center gap-x-6 px-6 pt-2.5">
            <SearchField value={query} onChange={setQuery} label={t("features.search")} clearLabel={t("features.searchClear")} inputRef={search} testId="features-search" />
            {/* Always in the layout, empty without a query, so the first hit count moves nothing. */}
            <div role="status" aria-live="polite" className="flex h-9 items-center text-[12.5px] text-muted" data-testid="features-hits">
              {view.totalHits === null ? "" : count(view.totalHits, true)}
            </div>
          </div>
          <div className="mt-2.5 grid min-h-0 flex-1 grid-cols-[236px_minmax(0,1fr)] gap-x-6 border-t border-line pl-6">
            <div className="min-h-0 overflow-y-auto py-3.5">
              <p className="mb-2 text-[12px] font-semibold text-muted">{t("features.areas")}</p>
              <Segmented<FeatureAreaId>
                orientation="vertical"
                label={t("features.areas")}
                value={view.selected}
                onChange={(id) => featuresStore.setArea(id)}
                className="w-full"
                options={view.rows.map((row) => ({
                  value: row.id,
                  disabled: row.disabled,
                  testId: `features-area-${row.id}`,
                  label: (
                    <span className="flex w-full min-w-0 items-center gap-2">
                      <span className="min-w-0 flex-1 text-left">{row.title}</span>
                      <span className="text-[12.5px] font-medium text-muted tabular-nums" data-testid="features-area-count">
                        {row.count}
                      </span>
                    </span>
                  ),
                }))}
              />
            </div>
            <div className="flex min-h-0 flex-col border-l border-line" data-testid="features-right">
              <div className="flex flex-none items-baseline gap-2.5 px-6 pt-3.5 pb-2">
                <h3 className="text-[15px] font-semibold" data-testid="features-area-title">
                  {area ? pick(area.title, language) : ""}
                </h3>
                <span className="text-[12.5px] text-muted" data-testid="features-area-meta">
                  {area ? count(view.searching ? view.items.length : entryCount(area), view.searching) : ""}
                </span>
              </div>
              <ScrollArea key={view.selected} className="min-h-0 flex-1" viewportClassName="px-6 pb-3" data-testid="features-scroll">
                {view.items.length > 0 ? (
                  <FeatureEntries items={view.items} query={query} language={language} />
                ) : (
                  <p className="py-3.5 text-[13px] text-muted" data-testid="features-none">
                    {t("features.none", { query: query.trim() })}
                  </p>
                )}
              </ScrollArea>
            </div>
          </div>
          <div className="flex h-[46px] flex-none items-center border-t border-line px-6">
            {/* One overlay at a time: the overview gives way to the changes dialog. */}
            <span onClickCapture={close}>
              <AllChangesLink source="app" />
            </span>
          </div>
        </div>
      </CornerTabFrame>
    </>
  );
}
