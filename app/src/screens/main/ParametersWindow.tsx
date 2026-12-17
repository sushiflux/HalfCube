// The frame of "Parameter ändern": a narrow window over the left of the view, without a veil and without a lock: the model beside it can be orbited, selected
// and changed while it is open. Its title is the handle to move it (or the grip with the arrow keys); it never leaves the view, and its place is kept, also for the
// next start. When it opens, the model is fitted once into the part of the view it leaves free; later changes do not move the view.
// One rule keeps windows from lying over each other: while a function with its own panel is open (an extrusion, a new component), this window steps aside: it is
// hidden with everything typed in it and comes back to the same place when that panel closes.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useI18n } from "../../i18n/runtime.ts";
import { chordOf } from "../../keys/chord.ts";
import { FIXED_CHORD } from "../../keys/keymap-schema.ts";
import { preferences } from "../../prefs/preferences.ts";
import { PARAMETERS_WINDOW_KEY } from "../../prefs/setting-keys.ts";
import { CornerTabFrame, CornerTabHeader } from "../../ui/CornerTabFrame.tsx";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import type { Viewport } from "../../viewport/types.ts";
import { formatWindowPlace, movedPlace, parseWindowPlace, type WindowPlace } from "./parameters-window-place.ts";

export interface ParametersWindowProps {
  title: string;
  /** Another panel owns the left of the view: the window is hidden and keeps its state. */
  aside: boolean;
  viewport: Viewport | null;
  /** Fit the model beside the window when it appears (not after a reload of the page, which keeps the view it had). */
  fit: boolean;
  onClose: () => void;
  onUndo: () => void;
  onRedo: () => void;
  children: ReactNode;
}

/** Pixels one press of an arrow key moves the window; with Shift ten times as far. */
const KEY_STEP = 10;
/** A field with a typed text that is not applied keeps Ctrl+Z for its own text. */
export const UNAPPLIED = "data-unapplied";

export function ParametersWindow({ title, aside, viewport, fit, onClose, onUndo, onRedo, children }: ParametersWindowProps) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<WindowPlace | null>(() => parseWindowPlace(preferences.get(PARAMETERS_WINDOW_KEY)));
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

  // The window takes the keyboard when it opens and gives it back when it closes.
  useEffect(() => {
    const before = document.activeElement;
    if (!box.current?.contains(before)) box.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  const fitted = useRef(!fit);
  useLayoutEffect(() => {
    if (fitted.current || aside || !viewport || !box.current) return;
    fitted.current = true;
    viewport.fitBeside(box.current.getBoundingClientRect());
  }, [viewport, aside]);

  /** Where the window stands in the view, its edges as the browser drew them. */
  const now = (): { box: DOMRect; area: DOMRect } | null => {
    const area = box.current?.offsetParent;
    return box.current && area ? { box: box.current.getBoundingClientRect(), area: area.getBoundingClientRect() } : null;
  };
  const keep = (next: WindowPlace | null) => {
    setPlace(next);
    if (next) preferences.set(PARAMETERS_WINDOW_KEY, formatWindowPlace(next));
    else preferences.remove(PARAMETERS_WINDOW_KEY);
  };
  const moveTo = (left: number, top: number, store: boolean) => {
    const r = now();
    if (!r) return;
    const next = movedPlace({ left, top }, r.box.width, { width: r.area.width, height: r.area.height });
    if (store) keep(next);
    else setPlace(next);
  };

  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("button:not([data-window-grip])")) return;
    const r = now();
    if (!r) return;
    drag.current = { id: event.pointerId, dx: event.clientX - r.box.left, dy: event.clientY - r.box.top };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const r = now();
    if (!d || d.id !== event.pointerId || !r) return;
    moveTo(event.clientX - d.dx - r.area.left, event.clientY - d.dy - r.area.top, false);
  };
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    if (place) keep(place);
  };
  const onGrip = (event: KeyboardEvent) => {
    const step = KEY_STEP * (event.shiftKey ? 10 : 1);
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    const r = now();
    if (event.key === "Home") keep(null);
    else if (by && r) moveTo(r.box.left - r.area.left + by[0]!, r.box.top - r.area.top + by[1]!, true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      return onClose();
    }
    const chord = chordOf(event.nativeEvent);
    const undo = chord === FIXED_CHORD.undo;
    if (!undo && chord !== FIXED_CHORD.redo && chord !== FIXED_CHORD.redoAlt) return;
    // A text that is being typed is undone by the field itself; otherwise the keys undo the steps of the document, as beside the window.
    if ((event.target as Element).closest(`[${UNAPPLIED}]`)) return;
    event.preventDefault();
    if (undo) onUndo();
    else onRedo();
  };

  return (
    <CornerTabFrame
      ref={box}
      role="dialog"
      aria-label={title}
      tabIndex={-1}
      data-overlay=""
      data-testid="parameters-window"
      data-aside={aside || undefined}
      onKeyDown={onKeyDown}
      // Left and top stay inside the view when it gets smaller; the height ends above the navigation bar and shrinks while the window is moved down.
      // (The position stands here because the frame brings its own position class.)
      style={{
        position: "absolute",
        display: aside ? "none" : undefined,
        ["--pw-top" as string]: place ? `min(${place.top}px, calc(100% - 306px))` : "calc(var(--view-top, 0px) + var(--badge-clear, 2.5rem) + var(--back-clear, 0px))",
        top: "max(0px, var(--pw-top))",
        left: place ? `max(0px, min(${place.left}px, calc(100% - min(480px, 100% - 28px))))` : 14,
        width: "min(480px, calc(100% - 28px))",
        height: "max(240px, min(820px, calc(100% - max(0px, var(--pw-top)) - 62px)))",
      }}
      className="pointer-events-auto z-[4] flex flex-col outline-none"
    >
      <CornerTabHeader
        line
        action={{ kind: "close", label: t("main.parameters.close"), onClick: onClose, testId: "param-close" }}
        className="cursor-move touch-none select-none"
        contentClassName="gap-1 pl-1.5"
        data-testid="param-window-title"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <Tip label={t("main.parameters.moveWindow")} fixed align="start">
          <button
            type="button"
            data-window-grip=""
            data-testid="param-window-grip"
            aria-label={t("main.parameters.moveWindow")}
            onKeyDown={onGrip}
            className="inline-grid size-8 cursor-move place-items-center rounded-ctl text-[16px] text-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <Glyph name="grip" />
          </button>
        </Tip>
        <h2 className="min-w-0 flex-1 text-[15px] font-semibold">{title}</h2>
      </CornerTabHeader>
      <div className="flex min-h-0 flex-1 flex-col px-3 pb-2.5">{children}</div>
    </CornerTabFrame>
  );
}
