import { useRef, type KeyboardEvent } from "react";
import { cx } from "./cx.ts";

export interface StepSliderProps {
  /** The notches, from the low end to the high end. */
  stops: readonly number[];
  /** The index of the notch that is on (the nearest one when the stored value lies between two). */
  index: number;
  onChange: (index: number, value: number) => void;
  /** The text under each notch. */
  format: (value: number) => string;
  /** Names the group for screen readers; every notch says "<label> <its value>". */
  label: string;
  testId?: string;
}

/**
 * A slider with a few notches (a radio group, not a free thumb): every notch is a button under the track, the one that is on is filled
 * and carries the primary colour, the track up to it too. The arrow keys, Home and End move between the notches.
 */
export function StepSlider({ stops, index, onChange, format, label, testId }: StepSliderProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const last = stops.length - 1;
  const move = (to: number) => {
    const next = Math.max(0, Math.min(last, to));
    if (next === index) return;
    onChange(next, stops[next]!);
    refs.current[next]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: last };
    const to = keys[event.key];
    if (to === undefined) return;
    event.preventDefault();
    move(to);
  };
  return (
    <div role="radiogroup" aria-label={label} data-testid={testId} onKeyDown={onKeyDown} className="relative mx-2 h-[38px]">
      <div aria-hidden="true" className="absolute top-[9px] right-0 left-0 h-0.5 bg-line-strong" />
      <div aria-hidden="true" className="absolute top-[9px] left-0 h-0.5 bg-primary" style={{ width: `${(index / Math.max(1, last)) * 100}%` }} />
      {stops.map((value, i) => {
        const on = i === index;
        return (
          <button
            key={value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={`${label} ${format(value)}`}
            tabIndex={on ? 0 : -1}
            data-testid={testId ? `${testId}-${i}` : undefined}
            onClick={() => move(i)}
            style={{ left: `${(i / Math.max(1, last)) * 100}%` }}
            className="group absolute top-0 -ml-[15px] flex h-[38px] w-[30px] cursor-pointer flex-col items-center"
          >
            <i
              aria-hidden="true"
              className={cx(
                "mt-[6px] block rounded-full border-2 box-content",
                on ? "mt-[3px] size-3 border-primary bg-primary shadow-[0_0_0_3px_var(--c-primary-soft)]" : "size-2 border-line-strong bg-surface group-hover:border-primary",
              )}
            />
            <span className={cx("mono mt-[5px] text-[11px]", on ? "font-semibold text-fg" : "text-muted")}>{format(value)}</span>
          </button>
        );
      })}
    </div>
  );
}
