// The tooltip of the origin plane or axis under the pointer in the 3D view ("XZ-Ebene · Vorne", "Z-Achse · zeigt nach oben"). The view says
// which one the pointer is on (event originHover); this layer says it in words, in our own tooltip next to the pointer. A DOM layer over
// the view that takes no pointer events: the position comes from the pointer over the host element, so the clicks and drags that reach
// the view are not disturbed. The tooltip goes away while a button is pressed (a drag) and when the pointer leaves.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n/runtime.ts";
import type { MessageKey } from "../i18n/types.ts";
import type { SceneId } from "./scene-id.ts";
import type { OriginHover, Viewport } from "./types.ts";

const planeTip: Record<"xy" | "xz" | "yz", MessageKey> = { xy: "viewport.originPlane.xyTip", xz: "viewport.originPlane.xzTip", yz: "viewport.originPlane.yzTip" };
const axisTip: Record<"x" | "y" | "z", MessageKey> = { x: "viewport.originAxis.xTip", y: "viewport.originAxis.yTip", z: "viewport.originAxis.zTip" };

/** The tooltip sits this far right of and below the pointer, so the pointer's own shape does not cover it. */
const OFFSET_X = 14;
const OFFSET_Y = 20;

export interface OriginHoverTipProps {
  viewport: Viewport<SceneId>;
}

export function OriginHoverTip({ viewport }: OriginHoverTipProps) {
  const t = useT();
  const layer = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<OriginHover | null>(null);
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const [extent, setExtent] = useState({ width: 0, height: 0 });

  useEffect(() => viewport.on("originHover", setHover), [viewport]);

  // Where the pointer is, read from the host (the layer itself takes no pointer events).
  useEffect(() => {
    const el = layer.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const onMove = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      setExtent((e) => (e.width === box.width && e.height === box.height ? e : { width: box.width, height: box.height }));
      // A pressed button is a drag (orbit, pan): no tooltip then.
      setAt(event.buttons === 0 ? { x: event.clientX - box.left, y: event.clientY - box.top } : null);
    };
    const onGone = () => setAt(null);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onGone);
    host.addEventListener("pointerdown", onGone);
    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onGone);
      host.removeEventListener("pointerdown", onGone);
    };
  }, []);

  const text = hover ? t(hover.kind === "plane" ? planeTip[hover.plane] : axisTip[hover.axis]) : "";
  const shown = hover !== null && at !== null;
  const width = Math.min(260, text.length * 6.4 + 20);
  // Right of the pointer; left of it near the right edge, above it near the bottom edge.
  const left = at ? (at.x + OFFSET_X + width > extent.width ? Math.max(4, at.x - OFFSET_X - width) : at.x + OFFSET_X) : 0;
  const top = at ? (at.y + OFFSET_Y + 30 > extent.height ? Math.max(4, at.y - OFFSET_Y - 20) : at.y + OFFSET_Y) : 0;
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="origin-hover-layer">
      {shown ? (
        <div
          role="tooltip"
          data-testid="origin-hover-tip"
          data-origin={hover.kind === "plane" ? `plane:${hover.plane}` : `axis:${hover.axis}`}
          className="absolute z-10 w-max max-w-[260px] rounded-[4px] border border-line-strong bg-surface px-[9px] py-[5px] text-[12px] leading-[1.35] font-medium text-fg shadow-[0_4px_14px_rgb(0_0_0/0.16)]"
          style={{ left, top }}
        >
          {text}
        </div>
      ) : null}
    </div>
  );
}
