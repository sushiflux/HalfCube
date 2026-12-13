// The place that sets the largest value, marked in the 3D view (roadmap 3.4, Konzept E151): a ring at the point the engine named (the middle of
// the limiting edge, a point on the limiting face), a short leader and a card "Kante 3 begrenzt / hier liegt die Grenze". Warning colour while
// the value is allowed, error colour while it is too large. The layer asks the view where the point is after every camera change and when its own
// size changes, so the mark follows the model while the user turns and zooms; it ignores the pointer (clicks and drags reach the view).
import { useCallback, useEffect, useRef, useState } from "react";
import type { Vec3 } from "../../engine/generated/protocol.ts";
import type { Viewport } from "../../viewport/types.ts";

export interface LimitMarkProps {
  viewport: Pick<Viewport, "worldToClient" | "on">;
  point: Vec3;
  title: string;
  sub: string;
  /** The value is too large: the mark is drawn in the error colour. */
  over: boolean;
  testId?: string;
}

const RING_R = 9;
/** Where the card stands from the ring (down and to the right, as in the chosen look). */
const CARD_DX = 56;
const CARD_DY = 52;
/** The width the card is expected to need at most, to decide its side. */
const CARD_ROOM = 200;

export function LimitMark({ viewport, point, title, sub, over, testId = "limit-mark" }: LimitMarkProps) {
  const host = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const update = useCallback(() => {
    const el = host.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const c = viewport.worldToClient([point.x, point.y, point.z]);
    setAt(c ? { x: c.x - box.left, y: c.y - box.top, w: box.width, h: box.height } : null);
  }, [viewport, point]);
  useEffect(() => {
    update();
    const off = viewport.on("view", update);
    const el = host.current;
    const resize = el ? new ResizeObserver(update) : null;
    if (el) resize?.observe(el);
    return () => {
      off();
      resize?.disconnect();
    };
  }, [viewport, update]);

  const tone = over ? "var(--c-error)" : "var(--c-warning)";
  // The card stays inside the view: near the right or lower edge it goes to the other side of the ring (its room: CARD_ROOM wide, two lines high).
  const flip = at !== null && at.x + CARD_DX + CARD_ROOM > at.w;
  const end = at ? (flip ? at.x - CARD_DX : at.x + CARD_DX) : 0;
  const top = at ? (at.y + CARD_DY + 24 > at.h ? at.y - CARD_DY : at.y + CARD_DY) : 0;
  return (
    <div ref={host} className="pointer-events-none absolute inset-0" data-overlay="" aria-hidden="true">
      {at ? (
        <>
          <svg className="absolute inset-0 size-full overflow-visible">
            <circle cx={at.x} cy={at.y} r={RING_R} fill="none" stroke="var(--c-surface)" strokeWidth={5.4} />
            <circle cx={at.x} cy={at.y} r={RING_R} fill="none" stroke={tone} strokeWidth={2.4} />
            <path d={`M${at.x} ${at.y + (top > at.y ? RING_R : -RING_R)}L${end} ${top}`} stroke={tone} strokeWidth={1.5} fill="none" />
          </svg>
          <div
            data-testid={testId}
            data-over={over ? "" : undefined}
            className="absolute z-[5] -translate-y-1/2 rounded-ctl border border-line-strong bg-surface py-1 pr-2.5 pl-3 text-[12px] font-medium whitespace-nowrap"
            style={{ ...(flip ? { right: at.w - end } : { left: end }), top, boxShadow: `inset 3px 0 0 ${tone}, 0 2px 8px rgb(0 0 0 / 0.14)`, color: over ? "var(--c-error)" : undefined }}
          >
            <b className="block font-semibold">{title}</b>
            <span className="block text-[11.5px] font-medium" style={{ color: over ? "var(--c-error)" : "var(--c-muted)" }}>
              {sub}
            </span>
          </div>
        </>
      ) : null}
    </div>
  );
}
