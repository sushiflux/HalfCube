// The button "Video ausgeben" at the right end of the toolbar's tab row, where the design workspace has "3D drucken".
import { useToolHelp } from "../../../help/ToolHelp.tsx";
import { useT } from "../../../i18n/runtime.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../../../ui/pointer-focus.ts";
import { Tip } from "../../../ui/Tip.tsx";

/** `unavailable`: why no video can be made now; the button is disabled then and says it in its tooltip. */
export function VideoButton({ unavailable, onOpen }: { unavailable: string | undefined; onOpen: () => void }) {
  const t = useT();
  // The help card of the button replaces its tooltip while it can be used (a button that cannot be used keeps the tooltip that says why).
  const card = useToolHelp("body", "video", t("steps.video.button"), undefined);
  const cardOn = card !== null && unavailable === undefined && card.replacesTip;
  return (
    <Tip label={cardOn ? "" : (unavailable ?? t("steps.video.buttonTip"))} align="end" className="self-center" fixed>
      <button
        type="button"
        disabled={unavailable !== undefined}
        onMouseDown={releaseFocusOnPress}
        aria-describedby={cardOn ? card.describedBy : undefined}
        {...(cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur } : {})}
        onClick={() => {
          if (cardOn) card.handlers.onClick();
          onOpen();
        }}
        data-testid="video-button"
        className={cx(
          "inline-flex h-6 items-center gap-1.5 rounded-ctl border border-line-strong bg-surface pr-2.5 pl-2 text-[12.5px] font-semibold whitespace-nowrap text-fg",
          unavailable === undefined ? "cursor-pointer hover:bg-surface-2" : "cursor-not-allowed opacity-45",
        )}
      >
        <span className="flex text-[17px]">
          <Glyph name="animVideo" />
        </span>
        {t("steps.video.button")}
      </button>
    </Tip>
  );
}
