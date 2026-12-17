import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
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
  /** A vertical list when the options do not fit in one row; the accent line then sits on the left edge. */
  orientation?: "horizontal" | "vertical";
  className?: string;
  /** Marks the group as tabs of a tab bar instead of a choice (role tablist / tab). */
  tabs?: boolean;
  /** "sm": the compact bar of floating dialogs (28 px high, 12 px text). */
  size?: "md" | "sm";
  /** Less room at the sides of each word (size "sm": 6 px instead of 8; the default size: 10 px instead of 14), for a bar that has to share its line with other controls (the extent of an extrusion, the filter bar of the parameter dialog). */
  dense?: boolean;
}

/**
 * One connected thin segmented bar. The active segment carries a thin straight accent line: on its bottom edge in a row, on
 * its left edge in a vertical list. A radio group (arrow keys move and choose); with `tabs` a tab list.
 */
export function Segmented<T extends string>({ value, onChange, options, label, orientation = "horizontal", className, tabs = false, size = "md", dense = false }: SegmentedProps<T>) {
  const vertical = orientation === "vertical";
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const groupId = useId();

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
      role={tabs ? "tablist" : "radiogroup"}
      aria-label={label}
      aria-orientation={vertical ? "vertical" : "horizontal"}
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
              vertical ? "justify-start" : "justify-center",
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
