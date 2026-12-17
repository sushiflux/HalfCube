// Dragging steps in the timeline to another place. A press on a step that moves more than a few pixels lifts the step (or the chosen steps, or a group)
// out of the row: a hole stays, a ghost follows the pointer, and an insert mark shows the gap it would land in, in the accent colour; where the step may
// not go (it would come before something it builds on) the mark and a bubble are red and say the whole sentence, and letting go changes nothing. Esc
// drops the drag. The rules are in model/timeline-edit.ts (planMove); this only finds the gap under the pointer and asks.
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { MoveCheck, MoveProps } from "./step-edit-props.ts";
import { beforeOfGap, nearestGap, type Gap } from "./timeline-layout.ts";
import { contentOrigin, placeOf } from "./timeline-track-dom.ts";

/** How far the pointer must move before a press becomes a drag: a click that wobbles is still a click. */
export const DRAG_THRESHOLD = 4;

export interface DragView {
  /** The steps that are lifted. */
  ids: readonly string[];
  /** What the ghost shows. */
  glyph: string;
  label: string;
  /** The pointer, for the ghost. */
  x: number;
  y: number;
  /** The gap the pointer is nearest to, with where its insert mark stands in the track (x relative to the track's content). */
  gap: { position: number; left: number } | null;
  check: MoveCheck | null;
  /** Where the track is on the page (left, top), for the bubble of a refusal. */
  track: { left: number; top: number };
}

export interface Dragging {
  view: DragView | null;
  /** The step that blinks once after a refused drop (the one in the way), or null. */
  blink: string | null;
  /** Starts a press that may become a drag. `block` are the steps that would move, in timeline order. */
  press: (event: ReactPointerEvent, block: readonly string[], shown: { glyph: string; label: string }) => void;
  /** True once right after a drag ended: the click that follows the release is not a click on the step. */
  takeClick: () => boolean;
}

interface Pending {
  pointer: number;
  x0: number;
  y0: number;
  block: readonly string[];
  shown: { glyph: string; label: string };
  started: boolean;
  position: number | null;
}

export function useTimelineDrag(options: { track: React.RefObject<HTMLDivElement | null>; ids: readonly string[]; move: MoveProps | undefined }): Dragging {
  const { track, ids, move } = options;
  const [view, setView] = useState<DragView | null>(null);
  const [blink, setBlink] = useState<string | null>(null);
  const pending = useRef<Pending | null>(null);
  const click = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  const latest = useRef({ ids, move });
  useEffect(() => {
    latest.current = { ids, move };
  });
  useEffect(() => () => stop.current?.(), []);

  /** The gaps of the track: before each step, and after the last one. Positions are numbers of steps in front. */
  const gapsOf = useCallback((): { gaps: Gap[]; origin: number; box: { left: number; top: number } } | null => {
    const box = track.current;
    if (!box) return null;
    const origin = contentOrigin(box);
    // A gap is the place the rollback marker would have there: the middle of the space between two steps (timeline-track-dom.ts).
    const gaps: Gap[] = [];
    for (const el of box.querySelectorAll<HTMLElement>("[data-gap-before]")) {
      const position = Number(el.dataset["gapBefore"]);
      const centre = placeOf(box, position);
      if (centre !== null) gaps.push({ position, x: centre + origin });
    }
    if (gaps.length === 0) return null;
    const end = placeOf(box, latest.current.ids.length);
    if (end !== null) gaps.push({ position: latest.current.ids.length, x: end + origin });
    const rect = box.getBoundingClientRect();
    return { gaps, origin, box: { left: rect.left, top: rect.top } };
  }, [track]);

  const press = useCallback(
    (event: ReactPointerEvent, block: readonly string[], shown: { glyph: string; label: string }) => {
      if (event.button !== 0 || !latest.current.move) return;
      pending.current = { pointer: event.pointerId, x0: event.clientX, y0: event.clientY, block, shown, started: false, position: null };

      const update = (e: PointerEvent, p: Pending) => {
        const found = gapsOf();
        const gap = found ? nearestGap(found.gaps, e.clientX) : null;
        const { ids: all, move: m } = latest.current;
        let check: MoveCheck | null = null;
        if (gap && m) {
          const indices = p.block.map((id) => all.indexOf(id)).filter((i) => i >= 0);
          const own = indices.length > 0 && gap.position >= Math.min(...indices) && gap.position <= Math.max(...indices) + 1;
          check = own ? { ok: true, same: true } : m.check(p.block, beforeOfGap(all, gap.position));
          if (p.position !== gap.position) {
            p.position = gap.position;
            m.hover(p.block, beforeOfGap(all, gap.position));
          }
        }
        setView({ ids: p.block, glyph: p.shown.glyph, label: p.shown.label, x: e.clientX, y: e.clientY, gap: gap && found ? { position: gap.position, left: gap.x - found.origin } : null, check, track: found?.box ?? { left: 0, top: 0 } });
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove, true);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onCancel, true);
        window.removeEventListener("keydown", onKey, true);
        pending.current = null;
        stop.current = null;
        setView(null);
      };
      const onMove = (e: PointerEvent) => {
        const p = pending.current;
        if (!p || e.pointerId !== p.pointer) return;
        if (!p.started) {
          if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) <= DRAG_THRESHOLD) return;
          const { move: m } = latest.current;
          // Refused up front (the marker is not at the end, a sketch is open): no drag starts and the reason goes to the status line.
          if (m && m.blocked !== null) {
            m.onBlocked();
            cleanup();
            return;
          }
          p.started = true;
        }
        update(e, p);
      };
      const onUp = (e: PointerEvent) => {
        const p = pending.current;
        if (!p || e.pointerId !== p.pointer) return;
        const dropped = p.started;
        const gap = p.started ? gapsOf() : null;
        const target = gap ? nearestGap(gap.gaps, e.clientX) : null;
        const { ids: all, move: m } = latest.current;
        const block = p.block;
        cleanup();
        if (!dropped) return;
        click.current = true;
        setTimeout(() => {
          click.current = false;
        }, 0);
        if (!target || !m) return;
        const indices = block.map((id) => all.indexOf(id)).filter((i) => i >= 0);
        if (indices.length > 0 && target.position >= Math.min(...indices) && target.position <= Math.max(...indices) + 1) return;
        const before = beforeOfGap(all, target.position);
        const check = m.check(block, before);
        if (check.ok) m.onMove(block, before);
        else {
          // The refusal: nothing changes, the step in the way blinks once, and the sentence stays in the status line.
          if (check.blocker) {
            setBlink(check.blocker);
            setTimeout(() => setBlink(null), 900);
          }
          m.hover(block, before);
        }
      };
      const onCancel = () => cleanup();
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== "Escape" || !pending.current?.started) return;
        e.preventDefault();
        e.stopPropagation();
        cleanup();
      };
      window.addEventListener("pointermove", onMove, true);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onCancel, true);
      window.addEventListener("keydown", onKey, true);
      stop.current = cleanup;
    },
    [gapsOf],
  );

  const takeClick = useCallback(() => {
    const was = click.current;
    click.current = false;
    return was;
  }, []);

  return { view, blink, press, takeClick };
}
