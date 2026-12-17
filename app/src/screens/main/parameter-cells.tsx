// The small parts the parameter window is made of: a text field that is plain until it is used (Cell), the field of a formula that shows all of it while it
// is edited (FormulaCell), a text that is cut with its full form in our own tooltip (ClippedText) and a frameless icon button that says why it cannot act (ActionButton).
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "../../ui/cx.ts";
import { IconAlert } from "../../ui/icons.tsx";
import { Tip } from "../../ui/Tip.tsx";

/** The input of a cell: plain text (no frame) until the row is hovered, the field is in use or its text is wrong. */
const INPUT =
  "w-full min-w-0 rounded-ctl border px-2 text-[13.5px] text-fg focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-primary";

export interface CellProps {
  value: string;
  label: string;
  testId: string;
  invalid: boolean;
  readOnly?: boolean;
  placeholder?: string;
  onChange?: (text: string) => void;
  onCommit?: () => void;
  onRevert?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  numeric?: boolean;
  /** The field has a typed text that differs from the stored one: Esc takes it back. */
  dirty?: boolean;
  /** Framed at rest (the row that makes a new parameter). */
  framed?: boolean;
  /** Our own tooltip with a fixed text (the reason a field is locked); without it the tooltip shows the full text, and only when the cell cuts it. */
  tip?: string;
  /** The text waits for "Berechnen": the field keeps a thin frame in the primary colour at rest. */
  queued?: boolean;
}

/** The frame of a field at rest and in use. */
const frameOf = ({ invalid, readOnly, framed, queued }: Pick<CellProps, "invalid" | "readOnly" | "framed" | "queued">): string =>
  invalid
    ? "border-destructive bg-surface pr-8"
    : readOnly
      ? "border-transparent bg-transparent text-muted"
      : framed
        ? "border-line-strong bg-surface focus:border-primary"
        : queued
          ? "border-primary bg-surface focus:border-primary"
          : "border-transparent bg-transparent group-hover/row:border-line focus:border-primary focus:bg-surface";

/** Enter applies, Esc takes a typed text back (and only then keeps the window open). */
function applyOrRevert(event: KeyboardEvent, { dirty, onCommit, onRevert }: Pick<CellProps, "dirty" | "onCommit" | "onRevert">): void {
  if (event.key === "Enter") {
    event.preventDefault();
    onCommit?.();
  } else if (event.key === "Escape" && dirty) {
    event.preventDefault();
    event.stopPropagation();
    onRevert?.();
  }
}

/**
 * One text field of the window. A text that is wider than the
 * cell is cut with an ellipsis; its full text is in our own tooltip on hover and in the message line while the field is in use.
 */
export function Cell({ value, label, testId, invalid, readOnly, placeholder, onChange, onCommit, onRevert, onFocus, onBlur, numeric, dirty, framed, tip, queued }: CellProps) {
  const [clipped, setClipped] = useState(false);
  const [focused, setFocused] = useState(false);
  const measure = (el: HTMLInputElement) => setClipped(el.scrollWidth > el.clientWidth);
  const tipText = tip ?? (clipped && !focused ? value : "");
  return (
    <Tip label={tipText} fixed align="start" className="w-full min-w-0 align-top">
      <span className="relative block min-w-0 flex-1">
        <input
          value={value}
          readOnly={readOnly}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={invalid}
          aria-readonly={readOnly || undefined}
          data-queued={queued || undefined}
          data-unapplied={dirty || undefined}
          data-testid={testId}
          autoComplete="off"
          spellCheck={false}
          inputMode={numeric ? "text" : undefined}
          onChange={(event) => onChange?.(event.currentTarget.value)}
          onKeyDown={(event) => applyOrRevert(event, { dirty, onCommit, onRevert })}
          onPointerEnter={(event) => measure(event.currentTarget)}
          onFocus={(event) => {
            measure(event.currentTarget);
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          className={cx(INPUT, "h-7 text-ellipsis", numeric && "tabular-nums", frameOf({ invalid, readOnly, framed, queued }))}
        />
        {invalid ? <IconAlert size={16} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-destructive" /> : null}
      </span>
    </Tip>
  );
}

/** The most a formula takes before it scrolls inside its field, in pixels (six lines). */
const MAX_HEIGHT = 128;

/** The room over and under a place, from its far edge to the nearest edge of an area around it that scrolls. */
function roomAround(place: HTMLElement): { above: number; below: number } {
  let top = -Infinity;
  let bottom = Infinity;
  for (let area = place.parentElement; area; area = area.parentElement) {
    if (getComputedStyle(area).overflowY === "visible") continue;
    const a = area.getBoundingClientRect();
    top = Math.max(top, a.top);
    bottom = Math.min(bottom, a.bottom);
  }
  const r = place.getBoundingClientRect();
  return { above: r.bottom - top, below: bottom - r.top };
}

/**
 * The field of a formula. At rest it is a cell like any other. While it is edited and the text does not fit, it lies over the columns at its right up to the edge
 * of the table and wraps over as many lines as the formula needs, so all of it is in sight; its place in the table stays as it is and nothing moves. Where the
 * table has too little room below, it grows upwards (over the heading row too). It keeps that size until it is left. `widen` is the width it takes then (nothing: its own column). A line break in a pasted text becomes a space.
 */
export function FormulaCell({ value, label, testId, invalid, readOnly, placeholder, onChange, onCommit, onRevert, onFocus, onBlur, dirty, framed, tip, queued, widen }: Omit<CellProps, "numeric"> & { widen?: string }) {
  const field = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  const [clipped, setClipped] = useState(false);
  const place = useRef<HTMLSpanElement>(null);
  // The way the field grows while it shows the whole formula and the height it has there; null: it is as large as its cell.
  const [whole, setWhole] = useState<{ up: boolean; height: number } | null>(null);
  const cut = (el: HTMLTextAreaElement) => el.scrollWidth > el.clientWidth;
  useLayoutEffect(() => {
    const el = field.current;
    if (!el || !place.current || !focused || whole || !cut(el)) return;
    // Chosen once, before there is a second line: the browser would scroll the rows to the caret as soon as a line ends below the edge.
    const { above, below } = roomAround(place.current);
    const up = below < MAX_HEIGHT && above > below;
    setWhole({ up, height: Math.min(MAX_HEIGHT, Math.floor(up ? above : below)) });
  }, [value, focused, whole]);
  return (
    <Tip label={tip ?? (clipped && !focused ? value : "")} fixed align="start" className="w-full min-w-0 align-top">
      {/* Aligned by its top, not by the baseline of its text: the field that lies over the row has none, and the cell would shift. */}
      <span ref={place} className="relative block h-7 min-w-0 flex-1">
        <span className={cx("block", whole && "absolute left-0 z-[11]", whole && (whole.up ? "bottom-0" : "top-0"), whole && (widen ?? "w-full"))}>
          <textarea
            ref={field}
            rows={1}
            style={whole ? { maxHeight: whole.height } : undefined}
            value={value}
            readOnly={readOnly}
            placeholder={placeholder}
            aria-label={label}
            aria-invalid={invalid}
            aria-readonly={readOnly || undefined}
            data-queued={queued || undefined}
            data-unapplied={dirty || undefined}
            data-testid={testId}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => onChange?.(event.currentTarget.value.replace(/\s*[\r\n]+\s*/g, " "))}
            onKeyDown={(event) => applyOrRevert(event, { dirty, onCommit, onRevert })}
            onPointerEnter={(event) => setClipped(cut(event.currentTarget))}
            onFocus={(event) => {
              setFocused(true);
              // A row that is cut at an edge comes into sight now, so nothing has to move while the text is typed.
              place.current?.scrollIntoView({ block: "nearest" });
              // Reached with the keyboard the whole text is selected, as in every one-line field.
              if (!event.currentTarget.matches(":active")) event.currentTarget.select();
              onFocus?.();
            }}
            onBlur={(event) => {
              setFocused(false);
              setWhole(null);
              event.currentTarget.scrollLeft = 0;
              onBlur?.();
            }}
            className={cx(
              INPUT,
              "block resize-none py-[3px] leading-5 tabular-nums",
              whole ? "field-sizing-content min-h-7 overflow-y-auto [overflow-wrap:anywhere] whitespace-pre-wrap shadow-dialog" : "h-7 overflow-hidden whitespace-pre",
              !focused && "text-ellipsis",
              frameOf({ invalid, readOnly, framed, queued }),
            )}
          />
          {invalid ? <IconAlert size={16} className="pointer-events-none absolute top-1.5 right-2 text-destructive" /> : null}
        </span>
      </span>
    </Tip>
  );
}

/** A text of a cell that is cut with an ellipsis when it is too wide; the full text is in our own tooltip then. */
export function ClippedText({ text, className, testId }: { text: string; className?: string; testId?: string }) {
  const [clipped, setClipped] = useState(false);
  return (
    <Tip label={clipped ? text : ""} fixed align="start" className="w-full min-w-0">
      <span
        data-testid={testId}
        className={cx("block min-w-0 flex-1 truncate", className)}
        onPointerEnter={(event) => setClipped(event.currentTarget.scrollWidth > event.currentTarget.clientWidth)}
      >
        {text}
      </span>
    </Tip>
  );
}

/** A frameless icon button of the action bar. A button that cannot act now says why in its tooltip (it stays focusable, so the keyboard reads it too). */
export function ActionButton({ label, icon, onClick, off, tone, testId }: { label: string; icon: ReactNode; onClick: () => void; off: boolean; tone: string; testId: string }) {
  return (
    <Tip label={label} fixed>
      <button
        type="button"
        aria-label={label}
        aria-disabled={off || undefined}
        data-testid={testId}
        onClick={off ? undefined : onClick}
        className={cx(
          "inline-grid size-9 place-items-center rounded-ctl text-[18px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          off ? "cursor-default text-muted opacity-40" : cx("cursor-pointer hover:bg-surface-2", tone),
        )}
      >
        {icon}
      </button>
    </Tip>
  );
}
