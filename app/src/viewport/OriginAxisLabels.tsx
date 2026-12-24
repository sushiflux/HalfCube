// Labels at the ends of the origin axes in the 3D view: small tags framed in the axis colour that
// say where each axis points, "Rechts", "Hinten", "Oben" by default, or X, Y, Z in a ring with the axis-label setting. The tag's
// word is in the text colour (axis colours reach only about 3:1 on the view, too little for small text). A DOM layer over the
// view: it asks the viewport where the axis ends are on the screen (worldToClient) after every camera change and places the tags
// there, so the view itself draws nothing for them. The layer ignores the pointer (clicks and drags reach the view); the
// tooltip ("X-Achse · zeigt nach rechts") comes from the pointer position over the view, which this component reads from the
// host element, so the axis hover of the view keeps working under a tag.
//
// Shown only while the origin axes are drawn (the host passes `visible`: grid on, no sketch open). A tag that would sit on the
// axis navigator, on another overlay of the work area (the layer sits under those in the stacking order already) or on a text card of the view is hidden,
// and so is the tag of an axis that points almost straight at the camera (its end is then on the origin). A tag never lies over a body: where
// the end of the solid axis is on a body (or behind it, on the screen), the tag moves outward along the axis to the first place that is clear of every
// body, as far as the axis is still drawn; with no such place the tag is left out. This looks at the bodies through viewport.surfaceAt, a few points per place.
import { useEffect, useRef, useState } from "react";
import { useT } from "../i18n/runtime.ts";
import type { MessageKey } from "../i18n/types.ts";
import { cx } from "../ui/cx.ts";
import { axisNames, boxSamples, boxesOverlap, firstClearTag, insideLayer, placeTag, reachAtStep, type AxisName, type OriginLabelMode, type TagBox } from "../ui/axis-label-placement.ts";
import type { Vec3 } from "./math.ts";
import { watchOverlays } from "./overlay-watch.ts";
import type { SceneId } from "./scene-id.ts";
import type { PaneViewport } from "./types.ts";

const axisDirection: Record<AxisName, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

const wordKey: Record<AxisName, MessageKey> = { x: "viewport.originAxis.x", y: "viewport.originAxis.y", z: "viewport.originAxis.z" };
const tipKey: Record<AxisName, MessageKey> = { x: "viewport.originAxis.xTip", y: "viewport.originAxis.yTip", z: "viewport.originAxis.zTip" };

interface PlacedTag {
  axis: AxisName;
  box: TagBox;
}

function sameTags(a: readonly PlacedTag[], b: readonly PlacedTag[]): boolean {
  return a.length === b.length && a.every((p, i) => p.axis === b[i]!.axis && p.box.cx === b[i]!.box.cx && p.box.cy === b[i]!.box.cy && p.box.w === b[i]!.box.w && p.box.h === b[i]!.box.h);
}

export interface OriginAxisLabelsProps {
  viewport: PaneViewport<SceneId>;
  /** Direction words or X, Y, Z (the settings dialog's "Beschriftung der Achsen"). */
  labels: OriginLabelMode;
  /** False while the axes are not drawn (grid off, a sketch plane, the origin hidden): then the layer shows nothing. */
  visible: boolean;
  /** The eye of each axis in the browser tree: the tag of an axis that is hidden is not shown (absent: all shown). */
  axes?: Readonly<Record<AxisName, boolean>> | undefined;
}

export function OriginAxisLabels({ viewport, labels, visible, axes }: OriginAxisLabelsProps) {
  const t = useT();
  const layer = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<readonly PlacedTag[]>([]);
  const [extent, setExtent] = useState({ width: 0, height: 0 });
  const [hovered, setHovered] = useState<AxisName | null>(null);
  const placedRef = useRef(placed);
  useEffect(() => {
    placedRef.current = placed;
  }, [placed]);
  const wordOf = (axis: AxisName): string => (labels === "xyz" ? axis.toUpperCase() : t(wordKey[axis]));

  // Place the tags after every camera change, and when the layer's size changes (a resize moves no camera).
  useEffect(() => {
    const el = layer.current;
    if (!el || !visible) {
      setPlaced([]);
      return;
    }
    const update = () => {
      const box = el.getBoundingClientRect();
      setExtent((e) => (e.width === box.width && e.height === box.height ? e : { width: box.width, height: box.height }));
      const origin = viewport.worldToClient([0, 0, 0]);
      if (!origin || box.width === 0) {
        setPlaced([]);
        return;
      }
      const distance = viewport.getView().distance;
      // What the tags must stay clear of: the axis navigator and every overlay of the work area, in the layer's coordinates. In one
      // cell of the multi-view the work area is the whole view area (data-view-area), so the bars over the views count too.
      const scope = el.closest("[data-view-area]") ?? el.parentElement;
      const blockers = Array.from(scope?.querySelectorAll("[data-testid='axis-navigator'],[data-overlay]") ?? []).map((node) => {
        const r = node.getBoundingClientRect();
        return { left: r.left - box.left, top: r.top - box.top, right: r.right - box.left, bottom: r.bottom - box.top };
      });
      // The text cards the view draws itself (a centre of mass) lie on its canvas, which is as large as this layer.
      blockers.push(...viewport.overlayMarks().cards);
      const next: PlacedTag[] = [];
      for (const axis of axisNames) {
        if (axes && !axes[axis]) continue;
        const d = axisDirection[axis];
        const word = labels === "xyz" ? axis.toUpperCase() : t(wordKey[axis]);
        // The tag sits at the end of the solid part of its axis; where a body is there, it moves outward along the axis until it lies over no body.
        const candidate = (step: number): TagBox | null => {
          const reach = distance * reachAtStep(step);
          const tip = viewport.worldToClient([d[0] * reach, d[1] * reach, d[2] * reach]);
          if (!tip) return null;
          return placeTag({ x: origin.x - box.left, y: origin.y - box.top }, { x: tip.x - box.left, y: tip.y - box.top }, labels === "xyz" ? "ring" : "tag", word.length);
        };
        const overBody = (tagBox: TagBox): boolean => boxSamples(tagBox).some((p) => viewport.surfaceAt(p.x + box.left, p.y + box.top) !== null);
        const tag = firstClearTag(candidate, overBody);
        if (!tag || !insideLayer(tag, box.width, box.height)) continue;
        const rect = { x: tag.cx - tag.w / 2, y: tag.cy - tag.h / 2, w: tag.w, h: tag.h };
        if (blockers.some((b) => boxesOverlap(rect, b))) continue;
        next.push({ axis, box: tag });
      }
      // Keep the old array when nothing moved, so a re-check without a change renders nothing.
      setPlaced((old) => (sameTags(old, next) ? old : next));
    };
    update();
    const off = viewport.on("view", update);
    const offCards = viewport.onOverlayMarks(update);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    // An overlay that comes, goes, moves or changes size changes where a tag may stand, with no camera event; place the tags again then.
    const scope = el.closest("[data-view-area]") ?? el.parentElement;
    const stopWatch = scope ? watchOverlays({ scope, selector: "[data-testid='axis-navigator'],[data-overlay]", ignore: el, onChange: update }) : () => {};
    return () => {
      off();
      offCards();
      observer.disconnect();
      stopWatch();
    };
  }, [viewport, visible, labels, t, axes]);

  // The tooltip: which tag the pointer is over, read from the host (the layer itself takes no pointer events).
  useEffect(() => {
    const host = layer.current?.parentElement;
    const el = layer.current;
    if (!host || !el) return;
    const onMove = (event: PointerEvent) => {
      const box = el.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      const over = placedRef.current.find((p) => Math.abs(x - p.box.cx) <= p.box.w / 2 && Math.abs(y - p.box.cy) <= p.box.h / 2);
      setHovered(over ? over.axis : null);
    };
    const onLeave = () => setHovered(null);
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointerdown", onLeave);
    return () => {
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onLeave);
    };
  }, []);

  const hoveredTag = hovered ? placed.find((p) => p.axis === hovered) : undefined;
  const tipText = hoveredTag ? t(tipKey[hoveredTag.axis]) : "";
  // The tooltip sits under its tag (above it in the lower half of the view) and stays inside the view.
  const tipHalf = Math.min(130, (tipText.length * 6.4 + 20) / 2);
  const tipLeft = hoveredTag ? Math.min(Math.max(hoveredTag.box.cx, tipHalf), Math.max(tipHalf, extent.width - tipHalf)) : 0;
  const tipBelow = hoveredTag ? hoveredTag.box.cy < extent.height / 2 : true;
  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" data-testid="origin-axis-labels" data-labels={labels}>
      {placed.map(({ axis, box }) => (
        <span
          key={axis}
          role="img"
          aria-label={t(tipKey[axis])}
          data-testid={`origin-axis-${axis}`}
          data-axis={axis}
          className={cx(
            "absolute grid place-items-center border-2 bg-surface text-[12px] leading-none font-semibold text-fg select-none",
            labels === "xyz" ? "rounded-full font-bold" : "rounded-[4px]",
          )}
          style={{ left: box.cx - box.w / 2, top: box.cy - box.h / 2, width: box.w, height: box.h, borderColor: `var(--c-axis-${axis})` }}
        >
          {wordOf(axis)}
        </span>
      ))}
      {hoveredTag ? (
        <div
          role="tooltip"
          data-testid="origin-axis-tip"
          className="absolute z-10 w-max max-w-[260px] rounded-[4px] border border-line-strong bg-surface px-[9px] py-[5px] text-[12px] leading-[1.35] font-medium text-fg shadow-[0_4px_14px_rgb(0_0_0/0.16)]"
          style={{
            left: tipLeft,
            ...(tipBelow ? { top: hoveredTag.box.cy + hoveredTag.box.h / 2 + 6 } : { bottom: extent.height - (hoveredTag.box.cy - hoveredTag.box.h / 2) + 6 }),
            transform: "translateX(-50%)",
          }}
        >
          {tipText}
        </div>
      ) : null}
    </div>
  );
}
