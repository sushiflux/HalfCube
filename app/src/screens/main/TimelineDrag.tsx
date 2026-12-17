// What is drawn while a step is dragged in the timeline: the ghost that follows the pointer, the insert mark in the gap it would land in (a 3 px line with a
// short cross bar at both ends) and, where the step may not go, the same mark in red with a warning sign and a bubble with the whole sentence. The hole in
// the row is drawn by the row itself (data-lifted). The decisions are in use-timeline-drag.ts; this only draws them.
import { createPortal } from "react-dom";
import { cx } from "../../ui/cx.ts";
import { Glyph, type GlyphName } from "../../ui/Glyph.tsx";
import type { DragView } from "./use-timeline-drag.ts";

/** The insert mark, inside the track (it scrolls with the steps). */
export function InsertMark({ view }: { view: DragView }) {
  if (!view.gap || (view.check?.ok && view.check.same)) return null;
  const refused = view.check !== null && !view.check.ok;
  return (
    <span
      aria-hidden="true"
      data-testid="timeline-insert-mark"
      data-refused={refused || undefined}
      data-position={view.gap.position}
      style={{ left: view.gap.left - 1.5 }}
      className={cx(
        "pointer-events-none absolute top-[2px] z-10 h-7 w-[3px] rounded-[1px]",
        "before:absolute before:-top-px before:-left-[3px] before:h-[3px] before:w-[9px] before:bg-inherit before:content-[''] after:absolute after:-bottom-px after:-left-[3px] after:h-[3px] after:w-[9px] after:bg-inherit after:content-['']",
        refused ? "bg-error" : "bg-primary",
      )}
    />
  );
}

/** The ghost of the lifted step and the bubble of a refusal, over the page. */
export function DragLayer({ view }: { view: DragView }) {
  const refusal = view.check && !view.check.ok ? view.check.text : null;
  const box = view.track;
  const bubbleLeft = view.gap ? Math.max(8, Math.min(box.left + view.gap.left, window.innerWidth - 348)) : 8;
  return createPortal(
    <>
      <div
        aria-hidden="true"
        data-testid="timeline-drag-ghost"
        style={{ left: view.x + 10, top: view.y + 8 }}
        className="pointer-events-none fixed z-[96] inline-flex h-6 items-center gap-1.5 rounded-sm border border-primary bg-surface px-2 text-[12px] font-medium text-fg shadow-dialog"
      >
        <span className="flex text-[15px]">
          <Glyph name={view.glyph as GlyphName} />
        </span>
        <span>{view.label}</span>
      </div>
      {refusal ? (
        <div
          role="alert"
          data-testid="timeline-move-refusal"
          style={{ left: bubbleLeft, bottom: window.innerHeight - box.top + 10 }}
          className="pointer-events-none fixed z-[96] flex w-max max-w-[340px] items-start gap-1.5 rounded-ctl border border-destructive bg-surface px-2 py-1.5 text-[12.5px] leading-[18px] font-medium whitespace-normal text-destructive shadow-dialog"
        >
          <span className="mt-[2px] inline-flex text-sm">
            <Glyph name="warning" />
          </span>
          <span>{refusal}</span>
        </div>
      ) : null}
    </>,
    document.body,
  );
}
