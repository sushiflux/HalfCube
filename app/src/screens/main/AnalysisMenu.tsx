// The "Analyse" menu with the kinds of analysis that are offered (ANALYSIS_KINDS): the menu the toolbar tool "Analyse" (toolbar/analysis.ts) opens, which is
// also opened by the plus on the node "Analysen". A choice creates an entry in that node.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { analysisMenuColumns, analysisMenuSections } from "../../analyses/menu.ts";
import { analysisOf } from "../../analyses/registry.ts";
import { ANALYSIS_KINDS } from "../../document/index.ts";
import type { Analysis } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { usePopover } from "./ViewPopovers.tsx";

export interface AnalysisMenuProps {
  anchor: DOMRect;
  onClose: () => void;
  onPick: (kind: Analysis["kind"]) => void;
  /** Why a kind cannot be created now (null: it can). */
  unavailable: (kind: Analysis["kind"]) => string | null;
}

export function AnalysisMenu({ anchor, onClose, onPick, unavailable }: AnalysisMenuProps) {
  const t = useT();
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const { box, place } = usePopover(onClose, () => ({ at: { x: anchor.left, y: anchor.bottom + 2 }, flipAbove: anchor.top }));
  useEffect(() => {
    if (place) items.current.find((el) => el && el.getAttribute("aria-disabled") !== "true")?.focus();
  }, [place]);
  const columns = analysisMenuColumns(analysisMenuSections(ANALYSIS_KINDS), window.innerHeight);
  const enabled = ANALYSIS_KINDS.map((k, i) => (unavailable(k) === null ? i : -1)).filter((i) => i >= 0);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = enabled.indexOf(items.current.findIndex((el) => el === document.activeElement));
    const go = (pos: number) => items.current[enabled[(pos + enabled.length) % enabled.length]!]?.focus();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      go(at + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      go(at - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Tab") onClose();
  };
  const item = (kind: Analysis["kind"]) => {
    const why = unavailable(kind);
    const index = ANALYSIS_KINDS.indexOf(kind);
    return (
      <button
        key={kind}
        ref={(el) => {
          items.current[index] = el;
        }}
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-disabled={why !== null}
        data-testid={`analysis-new-${kind}`}
        data-tip={why ?? ""}
        data-align="start"
        data-side="bottom"
        onClick={() => {
          if (why !== null) return;
          onClose();
          onPick(kind);
        }}
        className={cx(
          "hc-tipbox relative flex min-h-[44px] w-full items-center gap-2.5 px-3 py-1.5 text-left [--hc-tip-max:260px]",
          why === null ? "cursor-pointer font-medium hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none" : "cursor-not-allowed opacity-55",
        )}
      >
        <span className="text-[22px]">
          <Glyph name={analysisOf(kind).glyph} />
        </span>
        <span className="flex-1 leading-[1.3]">
          {t(`main.analysis.kind.${kind}`)}
          <small className="block text-[11.5px] leading-[1.35] font-normal text-muted">{t(`main.analysis.kindHint.${kind}`)}</small>
        </span>
      </button>
    );
  };
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={t("main.analysis.menuButton")}
      data-testid="analysis-kind-menu"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      // The menu is never wider than the window leaves it (placePopover keeps the 8 px to the edge). It does not scroll: the tooltips of its entries reach out of it.
      className={cx("fixed z-50 max-w-[calc(100vw-16px)] rounded-ctl border border-line-strong bg-surface py-1 text-[13px] text-fg shadow-dialog", columns.length === 1 ? "w-[320px]" : "w-[640px]")}
    >
      <div className="px-3 py-1.5 text-[11.5px] font-semibold text-muted">{t("main.analysis.menuButton")}</div>
      <div className={cx(columns.length > 1 && "grid grid-cols-2 items-start")}>
        {columns.map((sections, at) => (
          <div key={at} role="none">
            {sections.map(({ group, kinds }) =>
              group === null ? (
                kinds.map(item)
              ) : (
                <div key={group} role="group" aria-label={t(`main.analysis.group.${group}`)} data-testid={`analysis-group-${group}`}>
                  <div className="px-3 pt-2 pb-1 text-[11.5px] font-semibold text-muted">{t(`main.analysis.group.${group}`)}</div>
                  {kinds.map(item)}
                </div>
              ),
            )}
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}
