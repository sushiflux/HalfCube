// A slider whose track is a gradient (hue, saturation, brightness, or a plain grey ramp) with a framed thumb. The pointer sets the value where it stands and
// keeps it while it is dragged (the pointer stays captured outside the track); the arrow keys step it, Page keys step ten, Home and End go to the ends.
// `onChange` runs for every change on the way (live preview); `onCommit` runs once when the gesture ends (pointer released, key released, focus left), so a
// dialog can make one undo step of a whole drag. It never changes its size.
import { useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "../cx.ts";
import { sliderKeyValue, sliderPointerValue } from "./colour-model.ts";

export interface GradientSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  /** The value moves in whole steps of this size (default 1). */
  step?: number;
  /** The CSS background of the track (a gradient). */
  track: string;
  /** The value as a screen reader says it ("25 Grad", "87 Prozent"). */
  valueText: string;
  /** The slider shows its value and takes none (a library entry): out of the Tab order, no pointer. */
  disabled?: boolean;
  onChange: (value: number) => void;
  onCommit: () => void;
  testId?: string;
}

/** Room at both ends of the track so the thumb never leaves the slider's box. */
const EDGE = 5;

export function GradientSlider({ label, value, min, max, step = 1, track, valueText, disabled = false, onChange, onCommit, testId }: GradientSliderProps) {
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  // A change was made by this slider and has not been reported with onCommit yet.
  const pending = useRef(false);

  const change = (next: number) => {
    if (next === value) return;
    pending.current = true;
    onChange(next);
  };
  const commit = () => {
    if (!pending.current) return;
    pending.current = false;
    onCommit();
  };
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || rect.width <= 2 * EDGE) return;
    change(sliderPointerValue((event.clientX - rect.left - EDGE) / (rect.width - 2 * EDGE), min, max, step));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || event.ctrlKey || event.metaKey || event.altKey) return;
    // A value that carries decimals (a colour read from its hex text) first snaps to the step, then the key moves it.
    const next = sliderKeyValue(event.key, Math.round(value / step) * step, min, max, step);
    if (next === null) return;
    event.preventDefault();
    change(next);
  };
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (sliderKeyValue(event.key, value, min, max, step) !== null) commit();
  };
  const share = (value - min) / (max - min);

  return (
    <div
      ref={box}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      data-testid={testId}
      data-value={value}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={commit}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
        fromPointer(event);
      }}
      onPointerMove={(event) => {
        if (dragging.current) fromPointer(event);
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        dragging.current = false;
        commit();
      }}
      onPointerCancel={() => {
        dragging.current = false;
        commit();
      }}
      className={cx(
        "relative h-[22px] w-full touch-none rounded-ctl focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        disabled ? "cursor-default" : "cursor-pointer",
      )}
    >
      <span aria-hidden="true" className="absolute top-1 h-[14px] rounded-ctl border border-line-strong" style={{ background: track, left: EDGE, right: EDGE }} />
      {/* The thumb is a white band inside a black rim on purpose: the track shows arbitrary colours, and at least one of the two always stands out from them. */}
      <span
        aria-hidden="true"
        className={cx("absolute top-0 h-[22px] w-2 -ml-1 rounded-sm border-2 border-white shadow-[0_0_0_1.5px_#000]", disabled && "opacity-60")}
        style={{ left: `calc(${EDGE}px + (100% - ${2 * EDGE}px) * ${share})` }}
      />
    </div>
  );
}
