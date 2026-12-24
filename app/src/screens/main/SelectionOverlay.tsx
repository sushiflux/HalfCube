// What the selection draws over the 3D view: the frame, the freehand loop or the brush stroke while the pointer drags, the tag next to the
// pointer that names the mode and the result so far, and the badge with the arrows for "Durch auswählen". All of it is page content over the
// canvas (never drawn into it), so it is sharp and does not jitter with the rest image of the view; the badge is the only part that takes
// the pointer. Colours come from the theme (the selection colour); the way a frame looks follows its direction, not just its colour: a solid
// line with a light fill encloses, a dashed line with hatching also touches.
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../../i18n/runtime.ts";
import { cx } from "../../ui/cx.ts";
import { Glyph } from "../../ui/Glyph.tsx";
import { Tip } from "../../ui/Tip.tsx";
import { documentRefOf, type SceneId } from "../../viewport/scene-id.ts";
import type { HitStackInfo } from "../../viewport/types.ts";
import { describeRef, summarizeSelection, type SelectNames } from "./select-labels.ts";
import { polylineD, tagKey, tagPlacement } from "./select-region-model.ts";
import type { RegionDragView, ValueStore } from "./use-selection.ts";
import type { SelectTool } from "./select-bar-model.ts";

export interface SelectionOverlayProps {
  dragStore: ValueStore<RegionDragView | null>;
  hitStore: ValueStore<HitStackInfo<SceneId> | null>;
  names: SelectNames;
  onCycleHit: (delta: number) => void;
}

const SELECTION = "var(--c-selection)";
const TAG_MARGIN = 14;

export function SelectionOverlay({ dragStore, hitStore, names, onCycleHit }: SelectionOverlayProps) {
  const drag = useSyncExternalStore(dragStore.subscribe, dragStore.get);
  const hit = useSyncExternalStore(hitStore.subscribe, hitStore.get);
  const root = useRef<HTMLDivElement>(null);
  const hatchId = useId();
  // The size of the view, for keeping the tag and the badge inside it.
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={root} data-testid="select-overlay" className="pointer-events-none absolute inset-0 overflow-hidden">
      {drag ? <DragShape drag={drag} hatchId={hatchId} size={size} names={names} /> : null}
      {hit && !drag ? <HitBadge hit={hit} size={size} names={names} onCycle={onCycleHit} /> : null}
    </div>
  );
}

function DragShape({ drag, hatchId, size, names }: { drag: RegionDragView; hatchId: string; size: { width: number; height: number }; names: SelectNames }) {
  const t = useT();
  const { path, look, region } = drag;
  const touch = look === "touch";
  const tool: SelectTool = path.tool;
  const first = path.points[0]!;
  const last = path.points[path.points.length - 1]!;
  const dash = touch ? "7 4" : undefined;
  const fill = touch ? `url(#${hatchId})` : SELECTION;
  const fillOpacity = touch ? 1 : 0.07;
  const lineStyle = { fill: "none", stroke: SELECTION, strokeWidth: 1.6, strokeDasharray: dash, strokeLinejoin: "round" as const, strokeLinecap: "round" as const };

  const result = drag.counts === null || drag.counts.total === 0 ? t("main.select.tagNothing") : (summarizeSelection(drag.refs.map(documentRefOf), names, t) ?? t("main.select.tagNothing"));
  const text = t(tagKey(tool, look));
  // The tag sits right and below of the pointer, and left and above of it when that would leave the view.
  // A long result wraps inside the room of that side, so the tag never leaves the view.
  const place = tagPlacement(last, size, TAG_MARGIN);
  const tagStyle = {
    maxWidth: place.maxWidth,
    ...(place.anchorRight ? { right: Math.max(8, size.width - last[0] + TAG_MARGIN) } : { left: last[0] + TAG_MARGIN }),
    ...(place.anchorBottom ? { bottom: Math.max(8, size.height - last[1] + TAG_MARGIN) } : { top: last[1] + TAG_MARGIN + 2 }),
  };

  return (
    <>
      <svg className="absolute inset-0 size-full" data-testid="select-shape" data-tool={tool} data-look={look} aria-hidden="true">
        <defs>
          <pattern id={hatchId} patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(45)">
            <rect width="7" height="7" style={{ fill: SELECTION, fillOpacity: 0.05 }} />
            <line x1="0" y1="0" x2="0" y2="7" style={{ stroke: SELECTION, strokeWidth: 1.2 }} />
          </pattern>
        </defs>
        {tool === "window" && region?.kind === "rect" ? (
          <rect
            data-testid="select-frame"
            x={region.minX}
            y={region.minY}
            width={region.maxX - region.minX}
            height={region.maxY - region.minY}
            style={{ ...lineStyle, fill, fillOpacity }}
          />
        ) : null}
        {tool === "freehand" && path.points.length > 1 ? (
          <>
            <path data-testid="select-loop" d={polylineD(path.points, true)} style={{ fill, fillOpacity, stroke: "none" }} />
            <path d={polylineD(path.points)} style={{ ...lineStyle, strokeWidth: 1.9 }} />
            <line x1={last[0]} y1={last[1]} x2={first[0]} y2={first[1]} style={{ stroke: SELECTION, strokeWidth: 1, strokeDasharray: "1.5 3.5", strokeLinecap: "round" }} />
            <circle cx={first[0]} cy={first[1]} r={3} style={{ fill: SELECTION }} />
          </>
        ) : null}
        {tool === "paint" ? (
          <>
            <path d={polylineD(path.points.length === 1 ? [first, first] : path.points)} style={{ fill: "none", stroke: SELECTION, strokeOpacity: 0.4, strokeWidth: drag.radius * 2, strokeLinecap: "round", strokeLinejoin: "round" }} />
            <path data-testid="select-trace" d={polylineD(path.points.length === 1 ? [first, first] : path.points)} style={{ fill: "none", stroke: SELECTION, strokeWidth: 1.4, strokeDasharray: "1 5", strokeLinecap: "round" }} />
            <circle data-testid="select-brush" cx={last[0]} cy={last[1]} r={drag.radius} style={{ fill: SELECTION, fillOpacity: 0.2, stroke: SELECTION, strokeWidth: 2 }} />
            <circle cx={last[0]} cy={last[1]} r={1.5} style={{ fill: SELECTION }} />
          </>
        ) : null}
      </svg>
      <div
        data-testid="select-tag"
        className="absolute flex w-max items-center gap-2 rounded-ctl border border-primary bg-surface px-2.5 py-1 text-[12px] text-fg shadow-card"
        style={tagStyle}
      >
        <span className="flex-none text-[16px] text-primary">
          <Glyph name={tool === "window" ? "selWindow" : tool === "freehand" ? "selFreehand" : "selPaint"} />
        </span>
        <span className="font-semibold">{text}</span>
        <span aria-hidden="true" className="h-3.5 w-px flex-none bg-line-strong" />
        <b data-testid="select-tag-result">{result}</b>
        {tool === "paint" ? (
          <>
            <span aria-hidden="true" className="h-3.5 w-px flex-none bg-line-strong" />
            <kbd className="mono flex-none rounded-sm border border-line-strong px-1 text-[10.5px] text-muted">[</kbd>
            <kbd className="mono flex-none rounded-sm border border-line-strong px-1 text-[10.5px] text-muted">]</kbd>
            <span className="text-muted">{t("main.select.brushKeys")}</span>
          </>
        ) : null}
      </div>
    </>
  );
}

function HitBadge({ hit, size, names, onCycle }: { hit: HitStackInfo<SceneId>; size: { width: number; height: number }; names: SelectNames; onCycle: (delta: number) => void }) {
  const t = useT();
  const many = hit.count > 1;
  const nearRight = size.width > 0 && hit.x > size.width - 420;
  const nearBottom = size.height > 0 && hit.y > size.height - 90;
  const style = {
    ...(nearRight ? { right: Math.max(8, size.width - hit.x + TAG_MARGIN) } : { left: hit.x + TAG_MARGIN }),
    ...(nearBottom ? { bottom: Math.max(8, size.height - hit.y + 10) } : { top: hit.y + 12 }),
  };
  const what = describeRef(documentRefOf(hit.entry.ref), names, t);
  const arrow = "pointer-events-auto grid size-6 cursor-pointer place-items-center rounded-ctl text-[16px] text-muted hover:bg-surface-2 hover:text-fg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary aria-disabled:cursor-default aria-disabled:opacity-40";
  return (
    <div
      data-overlay=""
      data-hit-badge=""
      data-testid="select-hit"
      data-index={hit.index + 1}
      data-count={hit.count}
      data-hidden={hit.entry.hidden}
      className="pointer-events-auto absolute flex items-center gap-2 rounded-ctl border border-primary bg-surface px-2.5 py-1.5 text-[12px] whitespace-nowrap text-fg shadow-card"
      style={style}
    >
      <span className="text-[18px] text-primary">
        <Glyph name="selThrough" />
      </span>
      <span className="flex flex-col leading-tight">
        <b data-testid="select-hit-title">{t("main.select.hitTitle", { index: hit.index + 1, count: hit.count })}</b>
        <span className="text-muted" data-testid="select-hit-what">
          {what}
          {hit.entry.hidden ? ` · ${t("main.select.hitHidden")}` : ""}
        </span>
      </span>
      <span aria-hidden="true" className="h-5 w-px bg-line-strong" />
      <Tip label={t("main.select.hitPrevious")} side="top">
        <button type="button" aria-label={t("main.select.hitPrevious")} aria-disabled={!many} data-testid="select-hit-prev" className={cx(arrow, "rotate-180")} onClick={() => many && onCycle(-1)}>
          <Glyph name="chevronRight" />
        </button>
      </Tip>
      <Tip label={t("main.select.hitNext")} side="top">
        <button type="button" aria-label={t("main.select.hitNext")} aria-disabled={!many} data-testid="select-hit-next" className={arrow} onClick={() => many && onCycle(1)}>
          <Glyph name="chevronRight" />
        </button>
      </Tip>
      <span aria-hidden="true" className="h-5 w-px bg-line-strong" />
      <span className="flex items-center gap-1 text-muted">
        <kbd className="mono rounded-sm border border-line-strong px-1 text-[10.5px]">Alt</kbd>
        {t("main.select.hitKeys")}
      </span>
    </div>
  );
}
