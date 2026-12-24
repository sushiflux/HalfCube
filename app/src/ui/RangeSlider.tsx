import { useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react";
import { cx } from "./cx.ts";

export interface RangeSliderProps {
  min: number;
  max: number;
  /** The value moves in whole steps of this size (pointer and keys alike). */
  step: number;
  /** The value, or null when the things it stands for differ ("mixed": no thumb, no filled part). */
  value: number | null;
  /** Values that are marked on the track (the single values of a mixed state). */
  marks?: readonly number[];
  /** The numbers under the track. */
  scale?: readonly { value: number; text: string }[];
  /** Names the slider for screen readers. */
  label: string;
  /** The value as a screen reader says it ("50 Prozent", "gemischt"). */
  valueText: string;
  /** The value changed by the pointer or a key. */
  onChange: (value: number) => void;
  /** What a key does: the new value, or null for a key that is not the slider's. Gets the value (null while mixed). */
  keyValue: (key: string, value: number | null) => number | null;
  testId?: string;
  /** The slider element (for the focus). */
  ref?: Ref<HTMLDivElement>;
}

/**
 * A slider with a free thumb that moves in steps: a thin track filled up to the thumb, a round thumb, the scale under it. A press on the
 * track or a drag sets the value at the pointer's place (the pointer stays captured, so the drag goes on outside the track); the arrow
 * keys, Page and Home / End step it. The focus ring is visible. It never changes its size: the thumb and the scale have their room.
 */
export function RangeSlider({ min, max, step, value, marks, scale, label, valueText, onChange, keyValue, testId, ref }: RangeSliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const share = (v: number) => `${((v - min) / (max - min)) * 100}%`;

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const fraction = (event.clientX - rect.left) / rect.width;
    const raw = min + Math.min(1, Math.max(0, fraction)) * (max - min);
    onChange(Math.min(max, Math.max(min, Math.round(raw / step) * step)));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const next = keyValue(event.key, value);
    if (next === null) return;
    event.preventDefault();
    onChange(next);
  };

  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value ?? undefined}
      aria-valuetext={valueText}
      data-testid={testId}
      data-value={value ?? "mixed"}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
        fromPointer(event);
      }}
      onPointerMove={(event) => {
        if (dragging) fromPointer(event);
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        setDragging(false);
      }}
      onPointerCancel={() => setDragging(false)}
      className={cx(
        // Without a scale under the track there is no room for one either.
        scale ? "h-9" : "h-[22px]",
        "relative mx-2 cursor-pointer touch-none rounded-sm select-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary",
      )}
    >
      <div ref={track} className="absolute inset-x-0 top-0 h-[22px]">
        <i aria-hidden="true" className="absolute top-2.5 right-0 left-0 h-0.5 bg-line-strong" />
        {value !== null ? <i aria-hidden="true" className="absolute top-2.5 left-0 h-0.5 bg-primary" style={{ width: share(value) }} /> : null}
        {marks?.map((m) => <i key={m} aria-hidden="true" data-testid={testId ? `${testId}-mark-${m}` : undefined} className="absolute top-1 -ml-px h-3.5 w-0.5 rounded-[1px] bg-fg" style={{ left: share(m) }} />)}
        {value !== null ? (
          <i
            aria-hidden="true"
            className={cx(
              "absolute top-0.5 -ml-2 box-border size-4 rounded-full border-2 border-primary",
              dragging ? "bg-primary shadow-[0_0_0_4px_var(--c-primary-soft)]" : "bg-surface",
            )}
            style={{ left: share(value) }}
          />
        ) : null}
      </div>
      {scale?.map((s, i) => (
        <span
          key={s.value}
          aria-hidden="true"
          className={cx("mono absolute top-[22px] text-[11px] leading-[14px] text-muted", i === 0 ? "-left-0.5" : i === scale.length - 1 ? "-right-0.5" : "-translate-x-1/2")}
          style={i === 0 || i === scale.length - 1 ? undefined : { left: share(s.value) }}
        >
          {s.text}
        </span>
      ))}
    </div>
  );
}
