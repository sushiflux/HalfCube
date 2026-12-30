// A small window with fields under a button or beside a place of the sheet. It takes the focus and keeps Tab inside, Esc and a press outside close it, and nothing
// else on the screen moves. Keys and presses in it are its own: the sheet under it does not pan or zoom with them.
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { chordOf } from "../../../../keys/chord.ts";
import { FIXED_CHORD } from "../../../../keys/keymap-schema.ts";
import { cx } from "../../../../ui/cx.ts";
import { isApplied } from "../../../../ui/typing-target.ts";
import { useFocusTrap } from "../../../../ui/useFocusTrap.ts";

const GAP = 6;
const MARGIN = 8;

export interface PopoverProps {
  /** The button it hangs under, or the place on the sheet. */
  anchor: () => DOMRect | null;
  /** A press on it is left to the button itself, which opens and closes. */
  button?: Element | null | undefined;
  label: string;
  width: number;
  testId: string;
  /** `focusBack`: Esc or a choice was made, the focus goes back to where it was opened from. */
  onClose: (focusBack: boolean) => void;
  children: ReactNode;
}

export function Popover({ anchor, button, label, width, testId, onClose, children }: PopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ anchor, onClose, button });
  useLayoutEffect(() => {
    latest.current = { anchor, onClose, button };
  });

  // Set on the element itself, so that it stands in its place when the focus moves in.
  const put = () => {
    const element = box.current, at = latest.current.anchor();
    if (!element || !at) return;
    const below = at.bottom + GAP, fits = below + element.offsetHeight <= window.innerHeight - MARGIN;
    const top = fits ? below : Math.max(MARGIN, Math.min(at.top - GAP - element.offsetHeight, window.innerHeight - MARGIN - element.offsetHeight));
    element.style.left = `${Math.max(MARGIN, Math.min(at.left, window.innerWidth - element.offsetWidth - MARGIN))}px`;
    element.style.top = `${top}px`;
  };
  useLayoutEffect(put);
  useLayoutEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(put);
    observer.observe(element);
    window.addEventListener("resize", put);
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!element.contains(target) && !latest.current.button?.contains(target)) latest.current.onClose(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", put);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, []);
  useFocusTrap(box, true);

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      data-testid={testId}
      className={cx("fixed z-50 flex max-h-[calc(100vh-16px)] flex-col gap-2.5 overflow-y-auto rounded-card border border-line-strong bg-surface p-3 text-[13px] text-fg shadow-dialog")}
      style={{ width }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        // Undo and redo at a field that shows what is applied go on to the window, which takes them for the document.
        const chord = chordOf(event.nativeEvent);
        if (!isApplied(event.target) || (chord !== FIXED_CHORD.undo && chord !== FIXED_CHORD.redo && chord !== FIXED_CHORD.redoAlt)) event.stopPropagation();
        if (event.key !== "Escape") return;
        event.preventDefault();
        onClose(true);
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** One field with its caption; `invalid` turns it red. The words about it stand in a row the window keeps for them. */
export const fieldClass = (invalid: boolean): string =>
  cx("h-8 min-w-0 rounded-ctl border bg-surface px-2 text-[13px] text-fg tabular-nums outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary", invalid ? "border-destructive" : "border-line-strong");

export const headingClass = "m-0 text-[12px] font-semibold text-muted";
export const separatorClass = "h-px flex-none bg-line";
