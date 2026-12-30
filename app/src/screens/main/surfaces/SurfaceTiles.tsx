// The list of surfaces as tiles, for the panel of the render workspace and for the dialog: search, filter by kind, and the sections. The arrow keys walk through the
// tiles of a section, Enter or Space takes one; Tab goes on to the next section. The switch under the search leads to the surfaces from the net (NetResults.tsx).
import { useMemo, useRef, useState } from "react";
import type { HalfCubeDocument } from "../../../document/types.ts";
import { useI18n } from "../../../i18n/runtime.ts";
import type { MaterialLibrary } from "../../../materials/types.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { IconTrash } from "../../../ui/icons.tsx";
import { ScrollArea } from "../../../ui/ScrollArea.tsx";
import { SearchField } from "../../../ui/SearchField.tsx";
import { Segmented } from "../../../ui/Segmented.tsx";
import { softHyphens } from "../../../ui/soft-hyphens.ts";
import { Tip } from "../../../ui/Tip.tsx";
import { ChoiceSelect } from "../ChoiceSelect.tsx";
import { NO_APPEARANCE } from "../appearance-model.ts";
import { patchUrl, readUrlState } from "../url-state.ts";
import type { NetOffer } from "./net-model.ts";
import { NetResults } from "./NetResults.tsx";
import type { BallPictures } from "./picture-balls.ts";
import { SurfaceBall } from "./SurfaceBall.tsx";
import { surfaceKinds, surfaceSections, type SurfaceTileEntry } from "./surface-catalogue.ts";
import { BALL, TILE, TILE_GRID, TILE_ON, walkTiles } from "./tile-grid.ts";

export interface SurfaceTilesProps {
  doc: Pick<HalfCubeDocument, "materials" | "appearances" | "components">;
  library: MaterialLibrary;
  pictures: BallPictures;
  /** Tiles that are not in the document yet (a picture the user just opened in the dialog); they stand after those of the project. */
  extra?: readonly SurfaceTileEntry[];
  /** The values that are marked as chosen. */
  marks: ReadonlySet<string>;
  onChoose: (value: string) => void;
  /** A file the user picked as his own picture. */
  onFile: (file: File) => void;
  /** Why nothing can be chosen now; null: it can. */
  blocked: string | null;
  /** What "none" means for the target. */
  noneTip: string;
  /** Surfaces from the net; null: this page has none, and no switch. */
  net?: NetOffer | null;
  /** Takes a surface that nothing uses out of the project; null: not from here. */
  onRemove?: ((id: string) => void) | null;
  className?: string;
}

export function SurfaceTiles({ doc, library, pictures, extra = [], marks, onChoose, onFile, blocked, noneTip, net = null, onRemove = null, className }: SurfaceTilesProps) {
  const { t, language } = useI18n();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [asked, setAsked] = useState<"here" | "net">(() => readUrlState().surfaces ?? "here");
  const where = net === null ? "here" : asked;
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const noneName = t("steps.appearance.none");
  const kinds = useMemo(() => [{ value: "", label: t("steps.appearance.allKinds") }, ...surfaceKinds(language)], [t, language]);
  const sections = useMemo(() => surfaceSections(doc, library, { query, kind, language, noneName }), [doc, library, query, kind, language, noneName]);

  const tile = (entry: SurfaceTileEntry, reachable: boolean) => {
    const on = marks.has(entry.value);
    const unused = onRemove !== null && entry.unused !== undefined ? entry.unused : null;
    const remove = (): void => {
      if (unused === null) return;
      onRemove?.(unused);
      list.current?.querySelector<HTMLElement>(`[data-testid="appearance-row-${NO_APPEARANCE}"]`)?.focus({ preventScroll: true });
    };
    return (
      <div key={entry.value} className="relative flex min-w-0">
        <Tip label={blocked ?? (entry.value === NO_APPEARANCE ? noneTip : "")} fixed className="min-w-0 flex-1 *:flex-1">
          <button
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={entry.name}
            aria-disabled={blocked !== null || undefined}
            tabIndex={reachable ? 0 : -1}
            data-surface-tile=""
            data-testid={`appearance-row-${entry.value}`}
            onClick={() => {
              if (blocked === null) onChoose(entry.value);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Delete" || unused === null) return;
              event.preventDefault();
              event.stopPropagation();
              remove();
            }}
            className={cx(TILE, on ? TILE_ON : "border-line bg-surface", blocked !== null ? "cursor-not-allowed" : cx("cursor-pointer", !on && "hover:bg-surface-2"))}
          >
            <span className={cx(blocked !== null && "opacity-45")}>
              <SurfaceBall ball={entry.ball} size={BALL} pictures={pictures} />
            </span>
            <span className="flex min-h-[30px] w-full items-center justify-center [overflow-wrap:anywhere]">
              <span className="w-full">{softHyphens(entry.name)}</span>
            </span>
          </button>
        </Tip>
        {unused === null ? null : (
          <span className="absolute top-0.5 right-0.5">
            <Tip label={t("steps.appearance.net.removeTip")} fixed align="end">
              <button
                type="button"
                tabIndex={-1}
                aria-label={t("steps.appearance.net.remove", { name: entry.name })}
                data-testid={`appearance-remove-${unused}`}
                onClick={remove}
                className="grid size-7 cursor-pointer place-items-center rounded-ctl text-[14px] text-muted hover:bg-surface-2 hover:text-destructive"
              >
                <IconTrash />
              </button>
            </Tip>
          </span>
        )}
      </div>
    );
  };

  return (
    <div className={cx("flex min-h-0 flex-col", className)}>
      <div className="flex flex-none flex-wrap items-center gap-2 border-b border-line px-3 pb-2.5">
        <SearchField value={query} onChange={setQuery} label={t("steps.appearance.searchPlaceholder")} clearLabel={t("steps.appearance.clearSearch")} testId="appearance-search" className="min-w-[96px] flex-1" />
        <ChoiceSelect captionHidden caption={t("steps.appearance.kind")} label={`${t("steps.appearance.kind")}: ${kinds.find((k) => k.value === kind)?.label ?? ""}`} value={kind} options={kinds} onChange={setKind} testId="appearance-kind" />
        {net === null ? null : (
          <Segmented
            label={t("steps.appearance.net.where")}
            value={where}
            size="sm"
            orientation="horizontal"
            className="w-full *:min-w-0 *:flex-1"
            options={[
              { value: "here", label: t("steps.appearance.net.here"), testId: "surfaces-here" },
              { value: "net", label: t("steps.appearance.net.there"), testId: "surfaces-net" },
            ]}
            onChange={(next) => {
              setAsked(next);
              patchUrl({ surfaces: next === "net" ? "net" : null });
            }}
          />
        )}
      </div>
      <ScrollArea key={where} className="flex-1" viewportClassName="px-3 pt-2 pb-3" data-testid="appearance-list">
        {net !== null && where === "net" ? (
          <NetResults offer={net} query={query} kind={kind} kinds={kinds} marks={marks} blocked={blocked} />
        ) : (
          <div ref={list}>
            {sections.map((section) => {
              const tiles = section.id === "project" ? [...section.tiles, ...extra] : section.tiles;
              const own = section.id === "project" && query.trim() === "";
              const first = tiles.findIndex((e) => marks.has(e.value));
              const name = section.name ?? t("steps.appearance.project");
              return (
                <section key={section.id} className="mb-3" data-testid={`appearance-group-${section.id}`}>
                  <h3 className="mb-1.5 text-[12px] font-semibold text-muted">{name}</h3>
                  <div role="radiogroup" aria-label={name} onKeyDown={walkTiles} className={TILE_GRID}>
                    {tiles.map((entry, i) => tile(entry, i === Math.max(0, first)))}
                    {own ? (
                      <Tip label={blocked ?? t("steps.appearance.ownPictureTip")} fixed className="min-w-0 *:flex-1">
                        <button
                          type="button"
                          aria-label={t("steps.appearance.ownPicture")}
                          aria-disabled={blocked !== null || undefined}
                          data-surface-tile=""
                          data-testid="appearance-own-picture"
                          onClick={() => {
                            if (blocked === null) file.current?.click();
                          }}
                          className={cx(TILE, "border-dashed border-line-strong bg-surface font-medium", blocked !== null ? "cursor-not-allowed" : "cursor-pointer hover:bg-surface-2")}
                        >
                          <span className={cx("grid place-items-center text-[22px] text-primary", blocked !== null && "opacity-45")} style={{ width: BALL, height: BALL }}>
                            <Glyph name="plus" />
                          </span>
                          <span className="flex min-h-[30px] w-full items-center justify-center [overflow-wrap:anywhere]">
                            <span className="w-full">{softHyphens(t("steps.appearance.ownPicture"))}</span>
                          </span>
                        </button>
                      </Tip>
                    ) : null}
                  </div>
                </section>
              );
            })}
            {sections.length === 0 ? (
              <p data-testid="appearance-empty" className="selectable py-3 text-[12.5px] leading-[1.45] text-muted [overflow-wrap:anywhere]">
                {t("steps.appearance.emptyAll", { query: query.trim() })}
              </p>
            ) : null}
          </div>
        )}
      </ScrollArea>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg"
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        data-testid="appearance-file"
        onChange={(event) => {
          const chosen = event.currentTarget.files?.[0];
          // The same file can be chosen again after it was changed.
          event.currentTarget.value = "";
          if (chosen) onFile(chosen);
        }}
      />
    </div>
  );
}
