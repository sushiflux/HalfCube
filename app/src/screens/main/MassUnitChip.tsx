// The unit masses are shown in (g, kg, lb), as a select field like the one of the length unit (UnitSelect.tsx): a compact field with the unit and an
// arrow that opens a slim list with the symbol and the name of each unit, the chosen one carrying a tick and the accent line. Own component (never the
// browser's select): keyboard, focus, and a list that is drawn over everything else, so the tree's own scrolling never clips it. Enter, Space and the arrow
// keys open it; the arrows, Home, End and the first letter move; Enter and Space choose; Esc closes and keeps the focus on the field; Tab closes.
//
// Also here: the small passive badge the collapsed node shows (MassUnitBadge). Neither is hung anywhere by this file.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MASS_UNITS, type MassUnit } from "../../document/settings.ts";
import { useT } from "../../i18n/runtime.ts";
import type { Translate } from "../../i18n/core.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { moveIndex, typeAhead } from "./select-model.ts";
import { useHostWindow } from "../../ui/host-window.tsx";

export interface MassUnitChipProps {
  value: MassUnit;
  onChange: (unit: MassUnit) => void;
  /** When set the field is shown but cannot be opened; the text says why (as the field's description). */
  disabledReason?: string | undefined;
}

const LIST_WIDTH = 200;
const OPTION_HEIGHT = 30;

/** "g", "kg", "lb": what the field and the badge show. */
export const massUnitShort = (t: Translate, unit: MassUnit): string => t(unit === "g" ? "steps.material.unit.shortG" : unit === "kg" ? "steps.material.unit.shortKg" : "steps.material.unit.shortLb");

/** "Gramm", "Kilogramm", "Pfund". */
export const massUnitName = (t: Translate, unit: MassUnit): string => t(unit === "g" ? "steps.material.unit.g" : unit === "kg" ? "steps.material.unit.kg" : "steps.material.unit.lb");

export function MassUnitChip({ value, onChange, disabledReason }: MassUnitChipProps) {
  const host = useHostWindow();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const reasonId = `${id}-reason`;
  const names = MASS_UNITS.map((u) => massUnitName(t, u));

  const openList = () => {
    if (disabledReason) return;
    setActive(Math.max(0, MASS_UNITS.indexOf(value)));
    setPlace(null);
    setOpen(true);
  };
  const close = (focusBack: boolean) => {
    setOpen(false);
    if (focusBack) button.current?.focus();
  };
  const choose = (index: number) => {
    const unit = MASS_UNITS[index];
    close(true);
    if (unit && unit !== value) onChange(unit);
  };

  // The list stands under the field, its right edge on the field's right edge (the tree is narrow), above it when there is no room below.
  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const height = MASS_UNITS.length * OPTION_HEIGHT + 8;
    const left = Math.max(8, Math.min(host.innerWidth - LIST_WIDTH - 8, r.right - LIST_WIDTH));
    const below = r.bottom + 2;
    const top = below + height > host.innerHeight - 8 ? Math.max(8, r.top - 2 - height) : below;
    setPlace({ left, top });
  }, [open, host]);

  // The list has the focus while it is open, so the keys go to it.
  useEffect(() => {
    if (open && place) list.current?.focus({ preventScroll: true });
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    const onResize = () => close(false);
    host.document.addEventListener("pointerdown", onDown, true);
    host.addEventListener("resize", onResize);
    return () => {
      host.document.removeEventListener("pointerdown", onDown, true);
      host.removeEventListener("resize", onResize);
    };
  }, [open, host]);

  const onButtonKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation(); // the tree's own arrow keys do not move away from the field
      openList();
    }
  };

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const key = event.key;
    if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
      event.preventDefault();
      event.stopPropagation();
      setActive((i) => moveIndex(i, key, MASS_UNITS.length));
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      event.stopPropagation();
      choose(active);
    } else if (key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (key === "Tab") {
      close(false);
    } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const i = typeAhead(names, active, key);
      if (i >= 0) setActive(i);
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-label={t("steps.material.unit.select", { unit: massUnitName(t, value) })}
        aria-disabled={disabledReason ? true : undefined}
        aria-describedby={disabledReason ? reasonId : undefined}
        data-testid="mass-unit-select"
        data-unit={value}
        onClick={(e) => {
          e.stopPropagation();
          if (open) close(false);
          else openList();
        }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={onButtonKeyDown}
        className={cx(
          "mono ml-auto inline-flex h-[26px] min-w-[76px] items-center justify-between gap-1.5 rounded-ctl border bg-surface pr-1.5 pl-[9px] text-[12.5px] font-semibold text-fg",
          open ? "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]" : "border-line-strong",
          disabledReason ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-surface-2",
        )}
      >
        <span>{massUnitShort(t, value)}</span>
        <span className="text-[14px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
      {disabledReason ? (
        <span id={reasonId} className="sr-only">
          {disabledReason}
        </span>
      ) : null}
      {open
        ? createPortal(
            <div
              ref={list}
              id={`${id}-list`}
              role="listbox"
              tabIndex={-1}
              aria-label={t("steps.material.unit.list")}
              aria-activedescendant={`${id}-opt-${active}`}
              data-testid="mass-unit-list"
              onKeyDown={onListKeyDown}
              style={{ left: place?.left ?? 0, top: place?.top ?? 0, width: LIST_WIDTH, visibility: place ? "visible" : "hidden" }}
              className="fixed z-[90] rounded-ctl border border-line-strong bg-surface py-[3px] text-fg shadow-dialog outline-none"
            >
              {MASS_UNITS.map((u, index) => {
                const chosen = u === value;
                return (
                  <div
                    key={u}
                    id={`${id}-opt-${index}`}
                    role="option"
                    aria-selected={chosen}
                    data-testid={`mass-unit-option-${u}`}
                    onClick={() => choose(index)}
                    onPointerMove={() => active !== index && setActive(index)}
                    className={cx(
                      "relative flex w-full cursor-pointer items-center gap-2.5 pr-2.5 pl-3 text-[13px]",
                      chosen ? "bg-primary-soft font-semibold" : "font-medium",
                      active === index && !chosen && "bg-surface-2",
                      chosen && "before:absolute before:top-0 before:bottom-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
                      active === index && "outline-2 -outline-offset-2 outline-primary",
                    )}
                    style={{ height: OPTION_HEIGHT }}
                  >
                    <span className="mono w-[38px] text-xs font-semibold">{u}</span>
                    <span>{massUnitName(t, u)}</span>
                    {chosen ? (
                      <span className="ml-auto text-[15px] text-primary">
                        <Glyph name="check" />
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>,
            host.document.body,
          )
        : null}
    </>
  );
}

/** The passive chip a collapsed node shows beside its name (like the one of the length unit): the unit as a small badge, no control. */
export function MassUnitBadge({ value }: { value: MassUnit }) {
  const t = useT();
  return (
    <span
      role="img"
      aria-label={t("steps.material.unit.chip", { unit: massUnitName(t, value) })}
      data-testid="mass-unit-chip"
      className="mono inline-flex h-5 items-center gap-1 rounded-ctl border border-line bg-bg px-[7px] text-[11.5px] font-semibold text-fg"
    >
      <span className="text-[13px] text-muted">
        <Glyph name="fnMaterial" />
      </span>
      {massUnitShort(t, value)}
    </span>
  );
}
