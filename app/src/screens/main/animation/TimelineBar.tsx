// One bar of the timeline: the movement of a thing from a moment for a while. Dragging the middle moves it, dragging an end makes it longer or shorter; the view
// follows while it is dragged, letting go writes it (one undo step), Esc puts it back. A click or Enter chooses it. A warning is drawn on it (colour, sign and
// words), its sentence is in its tooltip and its accessible name.
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import type { AnimationMove } from "../../../document/types.ts";
import { cx } from "../../../ui/cx.ts";
import { Glyph } from "../../../ui/Glyph.tsx";
import { Tip } from "../../../ui/Tip.tsx";
import type { Room, Timing } from "./timeline-model.ts";

export type BarGrip = "move" | "start" | "end";

export interface TimelineBarProps {
  move: AnimationMove;
  /** The few words on it. */
  words: string;
  /** Its accessible name and tooltip. */
  label: string;
  /** The line colour of its part. */
  colour: string;
  /** Position and length on the scale, as fractions of the width. */
  left: number;
  width: number;
  lane: number;
  lanes: number;
  selected: boolean;
  lost: boolean;
  warned: boolean;
  /** The joint holds nothing at the moment: the bar is pale. */
  pale: boolean;
  /** Where the bar may be, asked when a drag begins. */
  room: () => Room;
  /** The timing for a drag of `ms` from how the bar was when the drag began. */
  dragged: (grip: BarGrip, start: Pick<AnimationMove, "start" | "duration">, room: Room, ms: number) => Timing;
  /** Milliseconds of one CSS pixel of the scale. */
  msPerPixel: () => number;
  onPreview: (timing: Timing, room: Room) => void;
  onCommit: (timing: Timing) => void;
  onCancel: () => void;
  onSelect: () => void;
}

/** A pointer that moved less than this is a click. */
const CLICK_SLOP = 3;
const ROW_INSET = 3;
const BAR_HEIGHT = 22;

interface Drag {
  grip: BarGrip;
  x: number;
  start: Pick<AnimationMove, "start" | "duration">;
  room: Room;
  timing: Timing | null;
  cancelled: boolean;
}

/** The body of a bar: a gentle one swells at its beginning and fades at its end, an even one is a plain block. */
function Hill({ gentle }: { gentle: boolean }) {
  const fill = "color-mix(in oklab, var(--bar) 24%, var(--c-surface))";
  const ramp = (d: string) => (
    <svg aria-hidden="true" viewBox="0 0 10 10" preserveAspectRatio="none" className="h-full min-w-0 flex-[0_1_26px]">
      <path d={d} style={{ fill }} />
    </svg>
  );
  return (
    <span aria-hidden="true" data-hill={gentle ? "gentle" : "even"} className="absolute inset-0 flex overflow-hidden">
      {gentle ? ramp("M0 10C6 10 4 0 10 0V10Z") : null}
      <i className="min-w-0 flex-1" style={{ background: fill }} />
      {gentle ? ramp("M10 10C4 10 6 0 0 0V10Z") : null}
    </span>
  );
}

export function TimelineBar({ move, words, label, colour, left, width, lane, lanes, selected, lost, warned, pale, room, dragged, msPerPixel, onPreview, onCommit, onCancel, onSelect }: TimelineBarProps) {
  const drag = useRef<Drag | null>(null);
  const [dragging, setDragging] = useState(false);
  const cancel = useRef(onCancel);
  useEffect(() => {
    cancel.current = onCancel;
  });

  // Esc during a drag puts the bar back; the release then writes nothing.
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !drag.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      drag.current.cancelled = true;
      cancel.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [dragging]);

  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    const side = (e.target as HTMLElement).closest("[data-grip]")?.getAttribute("data-grip") as BarGrip | null;
    drag.current = { grip: side ?? "move", x: e.clientX, start: { start: move.start, duration: move.duration }, room: room(), timing: null, cancelled: false };
    setDragging(true);
  };
  const moved = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.cancelled) return;
    const dx = e.clientX - d.x;
    if (!d.timing && Math.abs(dx) < CLICK_SLOP) return;
    const timing = dragged(d.grip, d.start, d.room, dx * msPerPixel());
    if (d.timing && d.timing.start === timing.start && d.timing.duration === timing.duration) return;
    d.timing = timing;
    onPreview(timing, d.room);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (!d || d.cancelled) return;
    if (d.timing) onCommit(d.timing);
    else onSelect();
  };
  // The system took the pointer away: the bar goes back like with Esc, nothing is written.
  const taken = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (d?.timing && !d.cancelled) onCancel();
  };

  const lineColour = lost ? "var(--c-error)" : colour;
  const height = lanes > 1 ? Math.floor(BAR_HEIGHT / lanes) : BAR_HEIGHT;
  const style = {
    left: `${left * 100}%`,
    width: `${width * 100}%`,
    top: ROW_INSET + lane * height,
    height,
    "--bar": lineColour,
  } as CSSProperties;

  return (
    // The position is on a box of its own; the tooltip and the bar fill it.
    <div className={cx("absolute min-w-[6px]", dragging && "z-[2]")} style={style}>
    <Tip label={label} fixed side="top" align="start" className="size-full">
      <div
        role="button"
        tabIndex={0}
        data-testid="animation-bar"
        data-move={move.id}
        data-dragging={dragging ? "" : undefined}
        data-warned={warned ? "" : undefined}
        aria-label={label}
        aria-pressed={selected}
        onPointerDown={down}
        onPointerMove={moved}
        onPointerUp={up}
        onPointerCancel={taken}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          onSelect();
        }}
        className={cx(
          "@container group/bar relative block size-full touch-none rounded-[3px] outline-offset-1 select-none focus-visible:outline-2 focus-visible:outline-primary",
          dragging ? "cursor-grabbing" : "cursor-grab",
          selected && "shadow-[0_0_0_2px_var(--c-primary)]",
        )}
      >
        <span className={cx("absolute inset-0 overflow-hidden rounded-[3px]", pale && "opacity-50")} style={{ background: "color-mix(in oklab, var(--bar) 12%, var(--c-surface))" }}>
          <Hill gentle={!move.even} />
          <i aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: "var(--bar)" }} />
        </span>
        {lost ? <span aria-hidden="true" className="absolute inset-0 rounded-[3px] border border-dashed border-error" /> : null}
        {lanes === 1 ? (
          <span aria-hidden="true" className={cx("pointer-events-none relative flex h-[19px] items-center gap-1 overflow-hidden px-2 text-[12px] leading-none font-medium whitespace-nowrap", lost ? "text-error" : "text-fg", pale && "text-muted")}>
            {warned ? (
              <span className={cx("flex flex-none text-[13px]", lost ? "text-error" : "text-warning")}>
                <Glyph name="warning" />
              </span>
            ) : null}
            {/* A bar too short for a few letters shows none; its tooltip has them. */}
            <span className="min-w-0 truncate @max-[44px]:hidden">{words}</span>
          </span>
        ) : null}
        {(["start", "end"] as const).map((side) => (
          <i key={side} aria-hidden="true" data-grip={side} className={cx("absolute inset-y-0 z-[1] w-2 cursor-ew-resize", side === "start" ? "left-0" : "right-0")}>
            <i
              className={cx("absolute top-[5px] bottom-[7px] left-[3px] w-[2px] group-hover/bar:opacity-100", selected ? "opacity-100" : "opacity-0")}
              style={{ background: "var(--bar)" }}
            />
          </i>
        ))}
      </div>
    </Tip>
    </div>
  );
}
