import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx.ts";
import { Tip } from "./Tip.tsx";

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  testId?: string;
  /** Shown but not choosable (a choice that comes in a later version); `hint` says why, as its tooltip text. */
  disabled?: boolean;
  hint?: string;
  /** A hint on hover and keyboard focus of this one segment (our own tooltip); a disabled segment says `hint` instead. Absent: none. */
  tip?: string;
}

export interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** Names the group for screen readers. */
  label: string;
  /**
   * "horizontal": always one row. "vertical": always a list, the accent line then sits on the left edge. "auto" (the default): one row while it fits in the
   * room it has, and the same bar as a connected vertical list when it does not (longer words of another language, a narrower window); nothing is cut,
   * hidden or scrolled sideways.
   */
  orientation?: "horizontal" | "vertical" | "auto";
  className?: string;
  /** Marks the group as tabs of a tab bar instead of a choice (role tablist / tab). */
  tabs?: boolean;
  /** "sm": the compact bar of floating dialogs (28 px high, 12 px text). */
  size?: "md" | "sm";
  /** Less room at the sides of each word (size "sm": 6 px instead of 8; the default size: 10 px instead of 14), for a bar that has to share its line with other controls (the extent of an extrusion, the filter bar of the parameter dialog). */
  dense?: boolean;
  /** Told whenever the bar turns into a list or back into a row (the host may then give it a column of its own). */
  onOrientation?: (vertical: boolean) => void;
}

/**
 * The element whose width a row of the bars below it may use, when that is not simply the parent: a row that moves its control under the name when it
 * does not fit offers its whole line (not what is left beside the name), and the tab bar of a dialog offers the dialog's width, though it stands in a
 * column of its own once it is a list. The element is kept in state, so the bar measures again as soon as it is there.
 */
export const BarRoom = createContext<HTMLElement | null>(null);

/** How far a row may reach past its room, into the padding of what holds it (the extent bar of an extrusion with its arrow button does, by 4 px, in German). */
const REACH_PX = 6;

/** The room a row of this bar may use: the content width of the room element (else of the parent), less the siblings that share the parent's line. */
function roomOf(root: HTMLElement, room: HTMLElement | null): number {
  const host = room ?? root.parentElement;
  if (!host) return Number.POSITIVE_INFINITY;
  const style = getComputedStyle(host);
  let width = host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const parent = root.parentElement;
  const line = parent ? getComputedStyle(parent) : null;
  if (parent && line && line.display.includes("flex") && line.flexDirection.startsWith("row") && line.flexWrap === "nowrap") {
    for (const child of Array.from(parent.children)) {
      if (child === root) continue;
      const css = getComputedStyle(child);
      if (css.display === "none" || css.position === "absolute" || css.position === "fixed") continue;
      width -= child.getBoundingClientRect().width + parseFloat(css.marginLeft) + parseFloat(css.marginRight) + (parseFloat(line.columnGap) || 0);
    }
  }
  return width;
}

/**
 * One connected thin segmented bar. The active segment carries a thin straight accent line: on its bottom edge in a row, on
 * its left edge in a vertical list. A radio group (arrow keys move and choose); with `tabs` a tab list.
 */
export function Segmented<T extends string>({ value, onChange, options, label, orientation = "auto", className, tabs = false, size = "md", dense = false, onOrientation }: SegmentedProps<T>) {
  const root = useRef<HTMLDivElement>(null);
  const roomElement = useContext(BarRoom);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const groupId = useId();

  // "auto": the bar is a row until its words need more than the room. The width of a row is only known while it is a row, so it is measured then and
  // kept; a list turns back into a row when the room has grown to that width, and the width is measured again whenever the words change. All of it
  // runs before the first paint, so the wrong shape is never seen. Only the words and the room decide, never the chosen value (the bold text keeps its
  // room in every segment), so the shape never changes while the user works.
  const [listed, setListed] = useState(false);
  const [roomChanged, setRoomChanged] = useState(0);
  const need = useRef<{ width: number; words: string } | null>(null);
  const auto = orientation === "auto";
  const vertical = orientation === "vertical" || (auto && listed);
  useLayoutEffect(() => {
    const el = root.current;
    if (!auto || !el) return;
    const words = `${el.textContent}|${options.length}|${size}|${dense}`;
    let known = need.current !== null && need.current.words === words ? need.current : null;
    if (!listed) known = { width: el.scrollWidth + (el.offsetWidth - el.clientWidth), words };
    need.current = known;
    if (known === null) {
      // The words changed while it was a list: it is a row for one pass, to be measured.
      setListed(false);
      return;
    }
    const fits = known.width <= roomOf(el, roomElement) + REACH_PX;
    if (fits === listed) setListed(!fits);
    // The options are made anew with every render of the caller, so this runs after each of them; `roomChanged` brings it after a change of the room.
  }, [auto, listed, options, size, dense, roomElement, roomChanged]);
  useLayoutEffect(() => {
    const el = root.current;
    const host = roomElement ?? el?.parentElement ?? null;
    if (!auto || !el || !host) return;
    const observer = new ResizeObserver(() => setRoomChanged((n) => n + 1));
    observer.observe(host);
    // The width of the words is only right once their font is there (a font is loaded when the first text needs it, so this can come late): measure again.
    const fonts = document.fonts;
    const again = () => {
      need.current = null;
      setListed(false);
      setRoomChanged((n) => n + 1);
    };
    fonts?.addEventListener("loadingdone", again);
    if (fonts?.status === "loading") void fonts.ready.then(again);
    return () => {
      observer.disconnect();
      fonts?.removeEventListener("loadingdone", again);
    };
  }, [auto, roomElement]);
  useLayoutEffect(() => {
    onOrientation?.(vertical);
  }, [vertical, onOrientation]);

  // Nothing chosen (a value that is none of the options, as with a mixed selection): the first option that can be chosen takes the Tab stop,
  // so the group is still reachable with the keyboard.
  const chosen = options.findIndex((o) => o.value === value && !o.disabled);
  const tabStop = chosen >= 0 ? chosen : options.findIndex((o) => !o.disabled);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = vertical ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
    const forward = event.key === keys[1];
    if (!forward && event.key !== keys[0]) return;
    event.preventDefault();
    // From nothing chosen, forward starts at the first option and backward at the last.
    const i = options.findIndex((o) => o.value === value);
    const from = i >= 0 ? i : forward ? -1 : 0;
    // The next option that can be chosen (disabled ones are skipped).
    let next: SegmentedOption<T> | undefined;
    for (let step = 1; step <= options.length; step++) {
      const candidate = options[(from + (forward ? step : options.length - step)) % options.length];
      if (candidate && !candidate.disabled) {
        next = candidate;
        break;
      }
    }
    if (!next || next.value === value) return;
    onChange(next.value);
    refs.current[options.indexOf(next)]?.focus();
  };

  return (
    <div
      ref={root}
      role={tabs ? "tablist" : "radiogroup"}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
      data-bar-vertical={vertical ? "" : undefined}
      onKeyDown={onKeyDown}
      className={cx(
        "inline-flex overflow-hidden rounded-ctl border border-line-strong bg-surface",
        vertical ? "flex-col" : "flex-row",
        className,
      )}
    >
      {options.map((option, index) => {
        const active = option.value === value;
        const button = (
          <button
            key={option.value}
            ref={(el) => {
              refs.current[index] = el;
            }}
            id={`${groupId}-${option.value}`}
            type="button"
            role={tabs ? "tab" : "radio"}
            aria-checked={tabs ? undefined : active}
            aria-selected={tabs ? active : undefined}
            tabIndex={index === tabStop ? 0 : -1}
            data-testid={option.testId}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cx(
              "relative inline-flex cursor-pointer items-center whitespace-nowrap outline-offset-[-3px]",
              size === "sm" ? cx("h-7 gap-1.5 text-[12px]", dense ? "px-1.5" : "px-2") : cx("h-9 gap-2 text-[13.5px]", dense ? "px-2.5" : "px-3.5"),
              vertical ? "w-full justify-start" : "justify-center",
              index > 0 && (vertical ? "border-t border-line" : "border-l border-line"),
              active ? "bg-primary-soft font-semibold text-fg" : "font-medium text-muted hover:bg-surface-2 hover:text-fg",
              // Dimmed but readable: the muted text at 70 % keeps 3:1 against the surface in every theme (45 % fell to 2:1).
              option.disabled && "cursor-not-allowed opacity-70 hover:bg-transparent hover:text-muted",
            )}
          >
            {typeof option.label === "string" ? (
              // The room of the bold text is always kept, so the bar does not change its width with the choice.
              <span data-label={option.label} className="inline-grid after:h-0 after:opacity-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)]">
                {option.label}
              </span>
            ) : (
              option.label
            )}
            {active ? (
              <span
                aria-hidden="true"
                className={cx("absolute bg-primary", vertical ? "top-0 bottom-0 left-0 w-[3px]" : "right-0 bottom-0 left-0 h-[3px]")}
              />
            ) : null}
          </button>
        );
        // A disabled choice says why in our own tooltip (never the browser's title).
        const note = option.disabled ? option.hint : option.tip;
        return note ? (
          <Tip key={option.value} label={note} className="self-stretch" fixed>
            {button}
          </Tip>
        ) : (
          button
        );
      })}
    </div>
  );
}
