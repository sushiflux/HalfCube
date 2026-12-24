// The "Datei" menu left in the title bar, next to the wordmark: Neu, Öffnen…, Speichern, Speichern unter… with their shortcuts.
// A plain drop-down, no marking-menu zones. Keyboard: Enter, Space and Arrow Down open it
// on the first entry, the arrows, Home and End move, Enter and Space run an entry, Esc closes and gives the focus back,
// Tab closes. Disabled entries are skipped. Nothing moves when it opens: the button keeps its width and weight.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../i18n/runtime.ts";
import { lockedReason } from "../platform-limits.ts";
import { cx } from "../ui/cx.ts";
import { Glyph } from "../ui/Glyph.tsx";
import { entryEnabled, FILE_MENU, moveActive, type FileCommandKey, type MenuAvailability } from "./menu-model.ts";

export interface FileMenuProps {
  availability: MenuAvailability;
  onRun: (key: FileCommandKey) => void;
}

export function FileMenu({ availability, onRun }: FileMenuProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const menuId = useId();
  const enabled = FILE_MENU.map((entry) => entryEnabled(entry.key, availability));

  const close = (giveFocusBack: boolean) => {
    setOpen(false);
    setActive(-1);
    if (giveFocusBack) button.current?.focus();
  };

  const openAt = (index: number) => {
    setOpen(true);
    setActive(index);
  };

  // The focus follows the active entry.
  useEffect(() => {
    if (open && active >= 0) items.current[active]?.focus();
  }, [open, active]);

  // A press outside closes the menu without taking the focus away from where the user went.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [open]);

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      openAt(moveActive(enabled, -1, event.key));
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp":
      case "Home":
      case "End":
        event.preventDefault();
        setActive((current) => moveActive(enabled, current, event.key as "ArrowDown" | "ArrowUp" | "Home" | "End"));
        break;
      case "Escape":
        // The menu owns this Esc: a command that listens for Esc further out does not see it.
        event.preventDefault();
        event.stopPropagation();
        close(true);
        break;
      case "Tab":
        close(false);
        break;
    }
  };

  const run = (index: number) => {
    const entry = FILE_MENU[index];
    if (!entry || !enabled[index]) return;
    close(true);
    onRun(entry.key);
  };

  return (
    <span ref={wrap} className="relative flex items-center self-stretch" data-testid="file-menu">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-testid="file-menu-button"
        onClick={() => (open ? close(false) : openAt(moveActive(enabled, -1, "ArrowDown")))}
        onKeyDown={onButtonKeyDown}
        className={cx(
          "inline-flex h-7 cursor-pointer items-center gap-1 rounded-ctl pr-2 pl-2.5 text-[13px] font-medium text-fg hover:bg-surface-2",
          open && "bg-surface-2",
        )}
      >
        {t("files.menu.label")}
        <span className="text-[14px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label={t("files.menu.aria")}
          data-testid="file-menu-list"
          onKeyDown={onMenuKeyDown}
          className="absolute top-full left-0 z-30 min-w-[330px] rounded-b-card border border-line-strong bg-surface py-1 text-fg shadow-dialog"
        >
          {FILE_MENU.map((entry, index) => {
            // An entry this build does not have says so in the place of its shortcut, which does nothing then.
            const locked = lockedReason("file", entry.key) ?? availability.locked?.(entry.key);
            return (
            <div key={entry.key} role="none">
              {entry.separatorAbove ? <div role="separator" className="my-1 h-px bg-line" /> : null}
              <button
                ref={(el) => {
                  items.current[index] = el;
                }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                disabled={!enabled[index]}
                data-testid={`file-menu-${entry.key}`}
                data-active={active === index}
                onClick={() => run(index)}
                onPointerMove={() => enabled[index] && active !== index && setActive(index)}
                className={cx(
                  "relative flex h-[34px] w-full cursor-pointer items-center gap-2.5 px-3.5 text-left text-[13px] font-medium text-fg",
                  "before:absolute before:top-0 before:bottom-0 before:left-0 before:hidden before:w-[3px] before:bg-primary before:content-['']",
                  "enabled:hover:bg-primary-soft enabled:hover:before:block focus-visible:outline-none data-[active=true]:bg-primary-soft data-[active=true]:before:block",
                  "disabled:cursor-not-allowed disabled:text-muted disabled:opacity-60",
                )}
              >
                {t(entry.label)}
                {locked !== undefined ? (
                  <span className="ml-auto pl-7 text-xs font-medium text-muted">{locked}</span>
                ) : entry.shortcut === null ? null : (
                  <span className="mono ml-auto pl-7 text-xs font-medium text-muted">{t(entry.shortcut)}</span>
                )}
              </button>
            </div>
            );
          })}
        </div>
      ) : null}
    </span>
  );
}
