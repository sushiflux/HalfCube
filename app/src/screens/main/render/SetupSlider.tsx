// A slider in one row: its name, a track that is filled from its resting value, and the value in words. A drag and a held key show every value at once and are stored
// once, when they end, so undo takes back the whole move.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "../../../ui/cx.ts";
import { valueAt, valueOfKey } from "./render-model.ts";

export interface SetupSliderProps {
  label: string;
  range: { readonly min: number; readonly max: number; readonly step: number };
  /** Where the filled part begins. */
  from: number;
  value: number;
  text: string;
  /** Every value on the way. */
  onPreview: (value: number) => void;
  /** The value it was left at. */
  onCommit: (value: number) => void;
  testId: string;
}

export function SetupSlider({ label, range, from, value, text, onPreview, onCommit, testId }: SetupSliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // The value that is not stored yet.
  const pending = useRef<number | null>(null);
  const share = (v: number): number => ((v - range.min) / (range.max - range.min)) * 100;
  const move = (to: number): void => {
    if (to === (pending.current ?? value)) return;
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
    if (rect && rect.width > 0) move(valueAt(range, (event.clientX - rect.left) / rect.width));
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const to = valueOfKey(range, event.key, pending.current ?? value);
    if (to === null) return;
    event.preventDefault();
    event.stopPropagation();
    move(to);
  };
  const left = Math.min(share(from), share(value));
  return (
    <div className="flex h-7 items-center gap-2.5">
      <span className="min-w-[72px] flex-none text-[12.5px] font-medium">{label}</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={range.min}
        aria-valuemax={range.max}
        aria-valuenow={value}
        aria-valuetext={text}
        data-testid={testId}
        data-value={value}
        onKeyDown={onKeyDown}
        onKeyUp={commit}
        onBlur={commit}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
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
        className="relative h-6 min-w-0 flex-1 cursor-pointer touch-none rounded-sm px-[7px] select-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
      >
        <div ref={track} className="relative h-full">
          <i aria-hidden="true" className="absolute inset-x-0 top-2.5 h-1 rounded-sm bg-line-strong" />
          <i aria-hidden="true" className="absolute top-2.5 h-1 rounded-sm bg-primary" style={{ left: `${left}%`, width: `${Math.abs(share(value) - share(from))}%` }} />
          <i aria-hidden="true" className={cx("absolute top-[5px] -ml-[7px] box-border size-3.5 rounded-full border-2 border-primary", dragging ? "bg-primary" : "bg-surface")} style={{ left: `${share(value)}%` }} />
        </div>
      </div>
      <span className="w-[52px] flex-none text-right text-[12px] text-muted" data-testid={`${testId}-text`}>
        {text}
      </span>
    </div>
  );
}
