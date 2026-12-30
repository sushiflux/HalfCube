// A select field for a row of the settings dialog (never the browser's own select): a button with the chosen entry that opens a list over the dialog. The same
// keys as the unit field of the browser tree (UnitSelect.tsx): Enter, Space and the arrow keys open it; the arrows, Home, End and the first letter move; Enter
// and Space choose; Esc closes the list only and keeps the focus on the field; Tab closes. A long list is limited to the room it has and scrolls inside.
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { useHostWindow } from "../../ui/host-window.tsx";
import { placeFloatingMenu, type MenuPlace } from "../../ui/menu-placement.ts";
import { ScrollArea } from "../../ui/ScrollArea.tsx";
import { moveIndex, typeAhead } from "./select-model.ts";

export interface ChoiceSelectProps<T extends string> {
  /** The words in front of the field; they name the list. */
  caption: string;
  /** The caption is not drawn: the entries say by themselves what is chosen. */
  captionHidden?: boolean;
  /** The accessible name of the field, with the chosen value. */
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  testId: string;
}

const LIST_WIDTH = 190;
const MAX_LIST_HEIGHT = 330;

export function ChoiceSelect<T extends string>({ caption, captionHidden = false, label, value, options, onChange, testId }: ChoiceSelectProps<T>) {
  const host = useHostWindow();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [place, setPlace] = useState<MenuPlace | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const reserve = options.reduce((longest, o) => (o.label.length > longest.length ? o.label : longest), "");

  const openList = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setPlace(null);
    setOpen(true);
  };
  const close = (focusBack: boolean) => {
    setOpen(false);
    if (focusBack) button.current?.focus();
  };
  const choose = (index: number) => {
    close(true);
    const chosen = options[index]?.value;
    if (chosen !== undefined && chosen !== value) onChange(chosen);
  };

  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) return;
    const r = button.current.getBoundingClientRect();
    const size = { width: LIST_WIDTH, height: Math.min(MAX_LIST_HEIGHT, list.current.offsetHeight) };
    setPlace(placeFloatingMenu({ left: r.left, top: r.top, bottom: r.bottom }, size, { width: host.innerWidth, height: host.innerHeight }));
  }, [open, host]);

  // The list has the focus while it is open, so the keys go to it; the marked entry is always in sight.
  useEffect(() => {
    if (open && place) list.current?.focus({ preventScroll: true });
  }, [open, place]);
  useEffect(() => {
    if (open && place) host.document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, place, active, id, host]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!list.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const onResize = () => setOpen(false);
    host.document.addEventListener("pointerdown", outside, true);
    host.document.addEventListener("scroll", outside, true);
    host.addEventListener("resize", onResize);
    return () => {
      host.document.removeEventListener("pointerdown", outside, true);
      host.document.removeEventListener("scroll", outside, true);
      host.removeEventListener("resize", onResize);
    };
  }, [open, host]);

  const onListKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const { key } = event;
    if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") setActive((i) => moveIndex(i, key, options.length));
    else if (key === "Enter" || key === " ") choose(active);
    else if (key === "Escape" || key === "Tab") close(true);
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const i = typeAhead(options.map((o) => o.label), active, key);
      if (i >= 0) setActive(i);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <span className="inline-flex items-center gap-2">
      {captionHidden ? null : <span className="text-muted">{caption}</span>}
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        data-testid={testId}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          openList();
        }}
        className={cx(
          "inline-flex h-7 max-w-full min-w-[112px] cursor-pointer items-center justify-between gap-1 rounded-ctl border bg-surface px-2 text-[12.5px] font-medium hover:bg-surface-2",
          open ? "border-primary shadow-[inset_0_0_0_1px_var(--c-primary)]" : "border-line-strong",
        )}
      >
        {/* The field is as wide as its longest entry (the room is taken by a pseudo element, never page text), so the chosen word is never cut and the field does not change its width with the choice. */}
        <span data-reserve={reserve} className="inline-block min-w-0 text-left before:invisible before:block before:h-0 before:overflow-hidden before:content-[attr(data-reserve)]">
          {options.find((o) => o.value === value)?.label ?? value}
        </span>
        <span aria-hidden="true" className="text-[12px] text-muted">
          <Glyph name="chevronDown" />
        </span>
      </button>
      {open
        ? createPortal(
            <div
              ref={list}
              id={`${id}-list`}
              role="listbox"
              tabIndex={-1}
              aria-label={caption}
              aria-activedescendant={`${id}-${active}`}
              data-testid={`${testId}-menu`}
              onKeyDown={onListKeyDown}
              style={{ left: place?.left ?? 0, top: place?.top ?? 0, width: LIST_WIDTH, visibility: place ? "visible" : "hidden" }}
              className="fixed z-[110] overflow-hidden rounded-ctl border border-muted bg-surface py-1 text-fg shadow-dialog outline-none"
            >
              <ScrollArea edgeCues style={{ maxHeight: Math.min(MAX_LIST_HEIGHT, place?.maxHeight ?? MAX_LIST_HEIGHT) - 10 }}>
                {options.map((o, index) => {
                  const chosen = o.value === value;
                  return (
                    <div
                      key={o.value}
                      id={`${id}-${index}`}
                      role="option"
                      aria-selected={chosen}
                      data-active={active === index || undefined}
                      data-testid={`${testId}-${o.value || "none"}`}
                      onClick={() => choose(index)}
                      className={cx(
                        "relative flex min-h-8 cursor-pointer items-center justify-between gap-2 pr-2.5 pl-3 text-[13px] hover:bg-surface-2",
                        chosen ? "font-semibold" : "font-medium",
                        active === index && "bg-surface-2 outline-2 -outline-offset-2 outline-primary",
                      )}
                    >
                      <span>{o.label}</span>
                      {chosen ? (
                        <span aria-hidden="true" className="text-[16px] text-primary">
                          <Glyph name="check" />
                        </span>
                      ) : null}
                      {chosen ? <span aria-hidden="true" className="absolute top-0 bottom-0 left-0 w-[3px] bg-primary" /> : null}
                    </div>
                  );
                })}
              </ScrollArea>
            </div>,
            host.document.body,
          )
        : null}
    </span>
  );
}
