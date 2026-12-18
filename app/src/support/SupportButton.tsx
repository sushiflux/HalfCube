// The support button of the title bar, beside the help symbols: a click shows a small card that says what it is, and only the button in the card leaves the program
// (Ko-fi in the system browser). It never opens by itself and reminds of nothing. Only drawn while SUPPORT_ENABLED is on (config.ts).
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useT } from "../i18n/runtime.ts";
import { cx } from "../ui/cx.ts";
import { ExternalLink } from "../ui/ExternalLink.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { Tip } from "../ui/Tip.tsx";
import { SUPPORT_URL } from "./config.ts";
import { supportSymbol } from "./symbol.ts";

const CARD_WIDTH = 340;

/** Under the button, inside the window; a change of the window's size closes the card. */
function placeUnder(anchor: HTMLElement): { left: number; top: number } {
  const r = anchor.getBoundingClientRect();
  return { left: Math.max(8, Math.min(window.innerWidth - CARD_WIDTH - 8, r.right - CARD_WIDTH + 10)), top: r.bottom + 6 };
}

function SupportCard({ anchor, onClose }: { anchor: HTMLElement; onClose: (focusBack: boolean) => void }) {
  const t = useT();
  const titleId = useId();
  const card = useRef<HTMLDivElement>(null);
  const [place] = useState(() => placeUnder(anchor));
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    card.current?.querySelector("a")?.focus();
  }, []);

  useEffect(() => {
    const away = () => close.current(false);
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!card.current?.contains(target) && !anchor.contains(target)) away();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      close.current(true);
    };
    window.addEventListener("resize", away);
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", away);
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [anchor]);

  return createPortal(
    <div
      ref={card}
      role="dialog"
      aria-labelledby={titleId}
      data-testid="support-card"
      style={{ ...place, width: CARD_WIDTH }}
      className="fixed z-[90] overflow-hidden rounded-card border border-line-strong bg-surface py-3.5 pr-4 pl-[19px] text-fg shadow-dialog"
    >
      <span className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" aria-hidden="true" />
      <h3 id={titleId} className="mb-1.5 text-[14.5px] font-semibold">
        {t("main.support.title")}
      </h3>
      <p className="mb-2.5 text-[13px] leading-[1.45]">{t("main.support.text")}</p>
      <ExternalLink
        href={SUPPORT_URL}
        data-testid="support-open"
        className="flex h-9 w-full items-center justify-center gap-2 rounded-ctl border border-primary bg-primary px-3.5 text-[13.5px] font-semibold text-on-primary hover:brightness-95 dark:hover:brightness-110"
      >
        {t("main.support.open")}
        <span className="inline-flex text-base">
          <Glyph name="externalLink" />
        </span>
      </ExternalLink>
      <p className="mt-2.5 text-[12.5px] leading-[1.45] text-muted">{t("main.support.browser")}</p>
    </div>,
    document.body,
  );
}

export function SupportButton() {
  const t = useT();
  const button = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Tip label={t("main.support.tip")} align="end">
        <button
          ref={button}
          type="button"
          aria-label={t("main.support.title")}
          aria-haspopup="dialog"
          aria-expanded={anchor !== null}
          onClick={() => setAnchor(anchor === null ? button.current : null)}
          data-testid="support-button"
          className={cx("inline-grid size-9 cursor-pointer place-items-center rounded-ctl hover:bg-surface-2", anchor !== null && "bg-surface-2")}
        >
          {supportSymbol === undefined ? null : <img src={supportSymbol} alt="" draggable={false} className="size-[20px] object-contain" />}
        </button>
      </Tip>
      {anchor ? (
        <SupportCard
          anchor={anchor}
          onClose={(focusBack) => {
            setAnchor(null);
            if (focusBack) button.current?.focus();
          }}
        />
      ) : null}
    </>
  );
}
