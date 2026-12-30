// A slider in one row (or stacked: name and value, the track over the whole width, words for its two ends): its name, a track that is filled from its resting value, and the value in words. A drag and a held key show every value at once and are stored
// once, when they end, so undo takes back the whole move.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { cx } from "../../../ui/cx.ts";
import { valueAt, valueOfKey } from "./render-model.ts";

/** How the values lie along the track. */
export interface SliderScale {
  readonly min: number;
  readonly max: number;
  /** Where a value lies, 0 to 1. */
  share: (value: number) => number;
  /** The value at a place, rounded as the slider holds. */
  at: (share: number) => number;
  /** The value after a key; null: no key of a slider. */
  key: (key: string, value: number) => number | null;
}

/** A scale with equal steps. */
export const evenScale = (range: { readonly min: number; readonly max: number; readonly step: number }): SliderScale => ({
  min: range.min,
  max: range.max,
  share: (v) => (v - range.min) / (range.max - range.min),
  at: (share) => valueAt(range, share),
  key: (key, v) => valueOfKey(range, key, v),
});

export interface SetupSliderProps {
  label: string;
  scale: SliderScale;
  /** Where the filled part begins. */
  from: number;
  /** Undefined: there is no one value (it differs, or there is nothing to set); a drag or a key begins one. */
  value: number | undefined;
  text: string;
  /** Stands at the end of the row in place of the text: a field for the same value. */
  end?: ReactNode;
  /** Stacked, with the words for the two ends below the track. */
  ends?: readonly [string, string];
  /** A CSS background the whole track is painted with, for a value that is a colour; nothing is filled then. */
  track?: string;
  disabled?: boolean;
  /** Why it has no effect now: it is dimmed and holds nothing, but the keyboard still reaches it, so its tooltip and its reason can be read. */
  locked?: string;
  /** Every value on the way. */
  onPreview: (value: number) => void;
  /** The value it was left at. */
  onCommit: (value: number) => void;
  /** It went away, or cannot be set any more, before the value was let go of: what onPreview showed goes too. */
  onCancel: () => void;
  testId: string;
}

export function SetupSlider({ label, scale, from, value, text, end, ends, track: paint, disabled: off = false, locked, onPreview, onCommit, onCancel, testId }: SetupSliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const disabled = off || locked !== undefined;
  const [dragging, setDragging] = useState(false);
  // The value that is not stored yet.
  const pending = useRef<number | null>(null);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  });
  // The panel is left, or what it sets is taken away by undo, while the value is still held.
  useEffect(() => {
    const drop = (): void => {
      if (pending.current === null) return;
      pending.current = null;
      cancel.current();
    };
    if (disabled) drop();
    return drop;
  }, [disabled]);
  const share = (v: number): number => Math.min(100, Math.max(0, scale.share(v) * 100));
  const move = (to: number): void => {
    if (disabled || to === (pending.current ?? value)) return;
    pending.current = to;
    onPreview(to);
  };
  const commit = (): void => {
    setDragging(false);
    if (pending.current === null) return;
    const to = pending.current;
    pending.current = null;
    onCommit(to);
  };
  const toPointer = (event: PointerEvent): void => {
    const rect = track.current?.getBoundingClientRect();
    if (rect && rect.width > 0) move(scale.at((event.clientX - rect.left) / rect.width));
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (off || event.ctrlKey || event.metaKey || event.altKey) return;
    const to = scale.key(event.key, pending.current ?? value ?? from);
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    // A key that has no effect must not scroll the panel instead.
    if (locked === undefined) move(to);
  };
  const at = value === undefined ? share(from) : share(value), left = Math.min(share(from), at);
  const slider = (
      <div
        role="slider"
        tabIndex={off ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-description={locked}
        aria-label={label}
        aria-valuemin={scale.min}
        aria-valuemax={scale.max}
        aria-valuenow={value ?? from}
        aria-valuetext={text}
        data-testid={testId}
        data-value={value ?? ""}
        onKeyDown={onKeyDown}
        onKeyUp={commit}
        onBlur={commit}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          toPointer(event);
        }}
        onPointerMove={(event) => {
          if (dragging) toPointer(event);
        }}
        onPointerUp={commit}
        onPointerCancel={commit}
        className={cx("group/slider relative h-6 min-w-0 touch-none px-[7px] outline-none select-none", ends ? "flex-none" : "flex-1", disabled ? "cursor-default" : "cursor-pointer")}
      >
        <div ref={track} className="relative h-full">
          {paint === undefined ? (
            <i aria-hidden="true" className={cx("absolute inset-x-0 top-2.5 h-1 rounded-sm bg-line-strong", locked !== undefined && "opacity-45")} />
          ) : (
            <i aria-hidden="true" className={cx("absolute inset-x-0 top-[9px] h-1.5 rounded-sm ring-1 ring-line-strong", disabled && "opacity-45")} style={{ background: paint }} />
          )}
          {value !== undefined && paint === undefined ? <i aria-hidden="true" className="absolute top-2.5 h-1 rounded-sm bg-primary" style={{ left: `${left}%`, width: `${Math.abs(at - share(from))}%` }} /> : null}
          {/* The focus is a ring round the knob, so it stays clear of the words above and below. Without a value there is no knob, and the ring stands where a key begins. */}
          <i
            aria-hidden="true"
            data-slider-knob=""
            className={cx(
              "absolute top-[5px] -ml-[7px] box-border size-3.5 rounded-full border-2 group-focus-visible/slider:outline-2 group-focus-visible/slider:outline-offset-1 group-focus-visible/slider:outline-primary",
              value === undefined ? "border-transparent" : "border-primary",
              value === undefined ? "" : dragging ? "bg-primary" : "bg-surface",
            )}
            style={{ left: `${at}%` }}
          />
        </div>
      </div>
  );
  if (ends) {
    return (
      <div className="flex flex-col">
        <div className="flex items-baseline justify-between gap-2 leading-4">
          <span className="text-[12.5px] font-medium">{label}</span>
          <span className="text-[12px] text-muted tabular-nums" data-testid={`${testId}-text`}>
            {text}
          </span>
        </div>
        {slider}
        <div aria-hidden="true" className="flex justify-between px-[7px] text-[11.5px] leading-3 text-muted">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-7 items-center gap-2.5">
      <span className={cx("min-w-[72px] flex-none text-[12.5px] font-medium", locked !== undefined && "opacity-45")}>{label}</span>
      {slider}
      {end ?? (
        <span className="w-[52px] flex-none text-right text-[12px] text-muted" data-testid={`${testId}-text`}>
          {text}
        </span>
      )}
    </div>
  );
}
