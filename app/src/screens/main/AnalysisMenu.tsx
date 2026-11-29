// The "Analyse" menu (zebra, curvature map, curvature comb): the menu button of the toolbar group "Prüfen" and the menu it opens, which is
// also opened by the plus on the node "Analysen". A choice creates an entry in that node. Later analyses are entries of the same menu.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ANALYSIS_KINDS } from "../../document/index.ts";
import type { Analysis } from "../../document/types.ts";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { kindGlyph } from "./AnalysisTree.tsx";
import { usePopover } from "./ViewPopovers.tsx";

/** The toolbar button: a tool with a small chevron that opens the menu under it. */
export function AnalysisMenuButton({ open, onOpen }: { open: boolean; onOpen: (anchor: DOMRect) => void }) {
  const t = useT();
  return (
    <Tip label={t("main.analysis.menuTip")} align="start" className="self-stretch">
      <button
        type="button"
        aria-label={t("main.analysis.menuButton")}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid="tool-analysis"
        onClick={(e) => onOpen(e.currentTarget.getBoundingClientRect())}
        className={cx(
          "relative flex min-w-14 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-ctl px-[5px] py-px text-[11.5px] leading-[14px] font-medium whitespace-nowrap hover:bg-surface-2",
          open && "bg-surface-2",
        )}
      >
        <span className="flex text-[22px] leading-none text-fg">
          <Glyph name="fnAnalysis" />
        </span>
        <span>{t("main.analysis.menuButton")}</span>
        <span aria-hidden="true" className="absolute top-[5px] right-px text-[13px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
    </Tip>
  );
}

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
  return createPortal(
    <div
      ref={box}
      role="menu"
      aria-label={t("main.analysis.menuButton")}
      data-testid="analysis-kind-menu"
      onKeyDown={onKeyDown}
      style={{ left: place?.left ?? 0, top: place?.top ?? 0, visibility: place ? "visible" : "hidden" }}
      className="fixed z-50 w-[320px] rounded-ctl border border-line-strong bg-surface py-1 text-[13px] text-fg shadow-dialog"
    >
      <div className="px-3 py-1.5 text-[11.5px] font-semibold text-muted">{t("main.analysis.menuButton")}</div>
      {ANALYSIS_KINDS.map((kind, index) => {
        const why = unavailable(kind);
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
              <Glyph name={kindGlyph[kind]} />
            </span>
            <span className="flex-1 leading-[1.3]">
              {t(`main.analysis.kind.${kind}`)}
              <small className="block text-[11.5px] leading-[1.35] font-normal text-muted">{t(`main.analysis.kindHint.${kind}`)}</small>
            </span>
          </button>
        );
      })}
    </div>,
    document.body,
  );
}
