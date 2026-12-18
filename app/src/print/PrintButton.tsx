// The split button "3D drucken" at the right end of the toolbar's tab row: the left part sends the shown bodies with the remembered settings to
// the remembered slicer (the first click asks which one), the arrow opens the menu: "Öffnen in" with the programs found and the one picked by the
// user, "Anderes Programm wählen…", "Körper und Qualität…" and "Einstellungen…". The button only asks the print host (PrintHost.tsx) through
// the window event; it runs nothing itself. It takes no width from the tool row below and keeps one width whatever slicer is chosen.
import { useState } from "react";
import { useToolHelp } from "../help/ToolHelp.tsx";
import { useT } from "../i18n/runtime.ts";
import { cx } from "../ui/cx.ts";
import { FloatingMenu, MenuHeading, MenuItem, MenuNote, MenuSeparator } from "../ui/FloatingMenu.tsx";
import { Glyph } from "../ui/Glyph.tsx";
import { releaseFocusOnPress } from "../ui/pointer-focus.ts";
import { Tip } from "../ui/Tip.tsx";
import { requestPrintDialog, type PrintAction } from "./print-events.ts";
import { chosenSlicer, printStateStore, usePrintState } from "./print-runtime.ts";

export interface PrintButtonProps {
  /** Why printing cannot be used now (no bodies, no desktop program); the button is then disabled and this is its tooltip. */
  unavailable?: string | undefined;
  /** A request the host refused (a dialog holds the preview): the window shows the reason. */
  onRefused?: (reason: string) => void;
}

export function PrintButton({ unavailable, onRefused }: PrintButtonProps) {
  const t = useT();
  const state = usePrintState();
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const chosen = chosenSlicer(state);
  const disabled = unavailable !== undefined;
  // The help card of the button replaces its tooltip while it can be used (a button that cannot be used keeps the tooltip that says why).
  const card = useToolHelp("body", "print", t("steps.print.button"), undefined);
  const cardOn = card !== null && !disabled && card.replacesTip;

  const ask = (action: PrintAction) => {
    const answer = requestPrintDialog(action);
    if (!answer.ok) onRefused?.(answer.reason);
  };

  return (
    <span className={cx("relative inline-flex h-6 items-stretch self-center rounded-ctl border border-line-strong bg-surface text-[12.5px] font-semibold", menu && "bg-surface-2")} data-testid="print-button-group">
      <Tip label={cardOn ? "" : (unavailable ?? (chosen ? t("steps.print.buttonTipChosen", { slicer: chosen.name }) : t("steps.print.buttonTip")))} align="end" fixed>
        <button
          type="button"
          disabled={disabled}
          aria-describedby={cardOn ? card.describedBy : undefined}
          onMouseDown={releaseFocusOnPress}
          {...(cardOn ? { onPointerEnter: card.handlers.onPointerEnter, onPointerLeave: card.handlers.onPointerLeave, onPointerDown: card.handlers.onPointerDown, onFocus: card.handlers.onFocus, onBlur: card.handlers.onBlur } : {})}
          onClick={() => {
            if (cardOn) card.handlers.onClick();
            ask({ action: "quick" });
          }}
          data-testid="print-button"
          className={cx("inline-flex h-full items-center gap-1.5 rounded-l-ctl pr-2.5 pl-2 whitespace-nowrap text-fg", disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2")}
        >
          <span className="flex text-[17px]">
            <Glyph name="printer" strokeWidth={1.8} />
          </span>
          {t("steps.print.button")}
        </button>
      </Tip>
      <button
        type="button"
        aria-label={t("steps.print.arrowAria")}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        disabled={disabled}
        onMouseDown={releaseFocusOnPress}
        data-testid="print-arrow"
        onClick={(event) => {
          const el = event.currentTarget;
          if (menu) {
            setMenu(null);
            return;
          }
          // The list of programs is fresh when the menu opens (the first time the main process looks for them now).
          void printStateStore.refresh().finally(() => setMenu(el));
        }}
        className={cx("inline-flex h-full items-center rounded-r-ctl border-l border-line px-1.5 text-muted", disabled ? "cursor-not-allowed opacity-45" : "cursor-pointer hover:bg-surface-2 hover:text-fg")}
      >
        <span className="flex text-[14px]">
          <Glyph name="chevronDown" />
        </span>
      </button>
      {menu ? (
        <FloatingMenu
          anchor={{ el: menu }}
          label={t("steps.print.menuAria")}
          width={280}
          testId="print-menu"
          onClose={(focusBack) => {
            const el = menu;
            setMenu(null);
            if (focusBack) el.focus();
          }}
        >
          <MenuHeading>{t("steps.print.openIn")}</MenuHeading>
          {(state?.slicers ?? []).map((slicer) => (
            <MenuItem
              key={slicer.id}
              role="menuitemradio"
              label={slicer.name}
              hint={slicer.id === state?.chosen ? t("steps.print.lastUsed") : undefined}
              checked={slicer.id === state?.chosen}
              testId={`print-menu-open-${slicer.id}`}
              onSelect={() => {
                setMenu(null);
                ask({ action: "open", slicer: slicer.id });
              }}
            />
          ))}
          {(state?.slicers.length ?? 0) === 0 ? <MenuNote testId="print-menu-nothing">{t("steps.print.menuNothing")}</MenuNote> : null}
          <MenuItem
            label={t("steps.print.menuOther")}
            testId="print-menu-other"
            onSelect={() => {
              setMenu(null);
              ask({ action: "pick" });
            }}
          />
          <MenuSeparator />
          <MenuItem
            label={t("steps.print.menuOptions")}
            testId="print-menu-options"
            onSelect={() => {
              setMenu(null);
              ask({ action: "dialog" });
            }}
          />
          <MenuItem
            label={t("steps.print.menuSettings")}
            icon={<Glyph name="settings" />}
            testId="print-menu-settings"
            onSelect={() => {
              setMenu(null);
              ask({ action: "settings" });
            }}
          />
        </FloatingMenu>
      ) : null}
    </span>
  );
}
