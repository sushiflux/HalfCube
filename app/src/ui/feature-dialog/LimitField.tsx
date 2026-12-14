// The two rows under a value field that say how far the value can go (the chosen look "Eigene Zeile"): a slider
// from the smallest to the largest value, and a line with "max. 17,07 mm · Kante 3 begrenzt". Both stand in the column of the fields; the
// column of the names stays empty. The slider is always there and needs no key; while the end is not known its track is dashed and it has no
// knob, and the line says why ("Maximum wird berechnet …", "max. nicht ermittelt · Zeitgrenze erreicht"). Every state takes the same room, so
// the dialog never changes its size when the answer comes.
//
// The slider moves the value in steps of the shown precision and never beyond its end (a too large value only comes by typing); every move goes
// to the field above at once, so the preview follows the knob. What a release does is the command's business: the step is stored once, at OK.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cx } from "../cx.ts";
import { Tip } from "../Tip.tsx";
import type { LimitFieldSpec, LimitSlider, LimitValue } from "./types.ts";

/** The value a key gives: arrows one step, Page ten steps, Home and End the ends; null for any other key. */
export function limitKeyValue(key: string, s: Pick<LimitSlider, "value" | "min" | "max" | "step">): number | null {
  const clamp = (v: number) => Math.min(s.max, Math.max(s.min, v));
  const snap = (v: number) => clamp(Math.round(v / s.step) * s.step);
  switch (key) {
    case "ArrowRight":
    case "ArrowUp":
      return snap(s.value + s.step);
    case "ArrowLeft":
    case "ArrowDown":
      return snap(s.value - s.step);
    case "PageUp":
      return snap(s.value + s.step * 10);
    case "PageDown":
      return snap(s.value - s.step * 10);
    case "Home":
      return s.min;
    case "End":
      return s.max;
    default:
      return null;
  }
}

/** The value at a place of the track (0 = its left end, 1 = its right end), on the step grid and never beyond the ends. */
export function limitPointerValue(fraction: number, s: Pick<LimitSlider, "min" | "max" | "step">): number {
  const raw = s.min + Math.min(1, Math.max(0, fraction)) * (s.max - s.min);
  // The right end is the largest possible value itself, which is rarely on the grid: the pointer at the end takes it (floored by the caller).
  if (fraction >= 1) return s.max;
  return Math.min(s.max, Math.max(s.min, Math.round(raw / s.step) * s.step));
}

function Slider({ spec, testId }: { spec: LimitSlider; testId: string | undefined }) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const off = spec.disabled === true || !(spec.max > spec.min);
  const share = off ? 0 : Math.min(1, Math.max(0, (spec.value - spec.min) / (spec.max - spec.min)));
  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    spec.onChange(limitPointerValue((event.clientX - rect.left) / rect.width, spec));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (off || event.ctrlKey || event.metaKey || event.altKey) return;
    const next = limitKeyValue(event.key, spec);
    if (next === null) return;
    event.preventDefault();
    spec.onChange(next);
  };
  return (
    <div
      role="slider"
      tabIndex={off ? -1 : 0}
      aria-label={spec.ariaLabel}
      aria-disabled={off ? true : undefined}
      aria-valuemin={spec.min}
      aria-valuemax={off ? undefined : spec.max}
      aria-valuenow={off ? undefined : spec.value}
      aria-valuetext={off ? undefined : spec.valueText}
      data-testid={testId ? `${testId}-slider` : undefined}
      data-disabled={off ? "" : undefined}
      data-value={off ? undefined : spec.value}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        if (off || event.button !== 0) return;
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
        "relative mr-2 ml-1 h-5 touch-none rounded-sm select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        off ? "cursor-default" : "cursor-pointer",
      )}
    >
      <div ref={track} className="absolute inset-0">
        <i
          aria-hidden="true"
          className="absolute top-2 right-0 left-0 h-1 rounded-[2px]"
          style={{
            background: off
              ? "repeating-linear-gradient(90deg, var(--hc-limit-track) 0 6px, transparent 6px 10px)"
              : "var(--hc-limit-track)",
          }}
        />
        {!off ? <i aria-hidden="true" className="absolute top-2 left-0 h-1 rounded-[2px] bg-primary" style={{ width: `${share * 100}%` }} /> : null}
        {!off && spec.maxStop !== false ? <i aria-hidden="true" data-limit-part="stop" className="absolute top-[3px] left-full -ml-px h-3.5 w-0.5 rounded-[1px] bg-warning" /> : null}
        {!off ? (
          <i
            aria-hidden="true"
            className={cx(
              "absolute top-0.5 -ml-2 box-border size-4 rounded-full border-2 border-primary shadow-[0_1px_3px_rgb(0_0_0/0.25)]",
              dragging ? "bg-primary" : "bg-surface",
            )}
            style={{ left: `${share * 100}%` }}
          />
        ) : null}
      </div>
    </div>
  );
}

function TakeButton({ value, kind }: { value: LimitValue; kind: "max" | "min" }) {
  return (
    <Tip label={value.tip} align="start" fixed>
      <button
        type="button"
        onClick={value.onTake}
        data-testid={value.testId}
        data-limit={kind}
        className="-ml-1 inline-flex h-[18px] flex-none cursor-pointer items-center rounded-ctl border-0 bg-transparent px-1 text-[12.5px] font-semibold whitespace-nowrap text-usage-mark hover:bg-surface-2 hover:underline focus-visible:outline-2 focus-visible:outline-primary"
      >
        {value.text}
      </button>
    </Tip>
  );
}

/** The control of a `limit` row (drawn by the frame in the column of the fields, with an empty name). */
export function LimitField({ spec }: { spec: LimitFieldSpec }) {
  const state = spec.max || spec.min ? "known" : spec.note !== undefined ? "note" : "slider";
  // A slider without a limit to name (a sensible bound only) has no text row; every row that has one keeps it in every state.
  const line = spec.max !== undefined || spec.min !== undefined || spec.note !== undefined || spec.detail !== undefined || spec.lead !== undefined;
  return (
    <div className="flex flex-col gap-0.5 pt-0.5 pr-1" data-testid={spec.testId} data-limit-state={state} data-kind="limit">
      {spec.slider ? <Slider spec={spec.slider} testId={spec.testId} /> : null}
      {line ? (
        <div className="flex min-h-[18px] min-w-0 flex-nowrap items-center gap-1 overflow-hidden whitespace-nowrap" data-testid={spec.testId ? `${spec.testId}-line` : undefined} aria-live="polite">
          {spec.lead !== undefined ? <span className="flex-none text-[11.5px] leading-[14px] font-medium text-muted" data-limit-part="lead">{spec.lead}:</span> : null}
          {spec.min ? <TakeButton value={spec.min} kind="min" /> : null}
          {spec.min && spec.max ? <span className="text-[11.5px] text-muted">·</span> : null}
          {spec.max ? <TakeButton value={spec.max} kind="max" /> : null}
          {spec.note !== undefined ? <span className="text-[12px] leading-[15px] text-muted" data-limit-part="note">{spec.note}</span> : null}
          {spec.detail !== undefined ? (
            <span
              className={cx("min-w-0 truncate text-[11.5px] leading-[14px]", spec.detailHot ? "font-semibold text-fg" : "text-muted")}
              data-limit-part="detail"
              data-hot={spec.detailHot ? "" : undefined}
              onPointerEnter={spec.onDetailHover ? () => spec.onDetailHover?.(true) : undefined}
              onPointerLeave={spec.onDetailHover ? () => spec.onDetailHover?.(false) : undefined}
            >
              · {spec.detail}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
