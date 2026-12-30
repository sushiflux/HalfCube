// Over the sheet, in millimetres of paper: drawing lines, rectangles and circles, picking for centre lines and chain dimensions, and choosing, moving and sizing what
// was drawn or placed. The tools that count from an origin, the pitch circle, tables of holes and signs at changed places come from coordinates/. It draws only
// previews and the choice; the sheet itself is drawn underneath (SheetSvg.tsx).
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { DrawingAnchor, DrawingSheet } from "../../../../document/types.ts";
import { LEAST_PICTURE_WIDTH, pictureBox, pictureWidth } from "../../../../drawing/by-hand/picture.ts";
import { dragShape, makeShape, moveShape, shapeCurves, shapeHandles, type NewShape, type ShapeKind } from "../../../../drawing/by-hand/shapes.ts";
import { chainPlaceAt } from "../../../../drawing/by-hand/chain.ts";
import { isLinearPlace, type LinearPlace } from "../../../../drawing/dimension.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { ViewPoint } from "../../../../drawing/viewspace.ts";
import { useI18n } from "../../../../i18n/runtime.ts";
import { usesDecimalComma } from "../../../../i18n/registry.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import type { BodyView } from "../../../../model/editors.ts";
import { isCoordinateTool, pickTargets, SheetThings, targetAt, ToolMarks } from "../coordinates/index.ts";
import { Checkbox } from "../../../../ui/Checkbox.tsx";
import { cx } from "../../../../ui/cx.ts";
import { Glyph } from "../../../../ui/Glyph.tsx";
import { Segmented } from "../../../../ui/Segmented.tsx";
import { applyingField } from "../../../../ui/typing-target.ts";
import { anchorOfEdge, arrowWay, bodyEdgeOf, cornersOf, edgeShape, edgesOfScene, measuredBy, viewOnPaper, type PaperEdge, type PickContext } from "../edit/sheet-geometry.ts";
import { sheetPath } from "../sheet-paths.ts";
import type { SheetPens } from "../sheet-pens.ts";
import { barButton, barSeparator, FloatBar } from "../small/FloatBar.tsx";
import { fieldClass } from "../sheet-setup/Popover.tsx";
import { CarrierLayer } from "../sketch/CarrierLayer.tsx";
import { SketchThings } from "../sketch/SketchThings.tsx";
import { chainPreview, handSnap, pointAhead, PREVIEW_TEXT_GAP, previewAxes, previewTextSize, type Snapped } from "./geometry.ts";
import { MOST_CHAIN_POINTS, type ByHand, type HandPoint } from "./use-by-hand.ts";

const ACCENT = "#1f75ae";
const HIT = 10;
/** The arrows move the pointer of the keyboard by this much, with Shift by ten times as much, in mm of paper. */
const KEY_STEP = 1;

const hitClass = "fill-transparent stroke-transparent outline-none [vector-effect:non-scaling-stroke] hover:stroke-[rgb(31_117_174/0.45)] focus-visible:stroke-[#1f75ae] focus-visible:[stroke-width:2.5]";
const isShapeTool = (tool: string | null): tool is ShapeKind => tool === "line" || tool === "rectangle" || tool === "circle";

export interface ByHandLayerProps {
  byHand: ByHand;
  scene: SheetScene;
  sheet: DrawingSheet;
  input: SheetInput;
  bodies: readonly BodyView[];
  /** Pixels per mm of paper. */
  k: number;
  /** The sheet font, for numbers as large as those on the sheet. */
  pens: SheetPens;
  /** Panning or zooming with the left button is on: nothing on the sheet is taken. */
  off: boolean;
  viewName: (id: string) => string;
}

interface Drag {
  readonly pointer: number;
  readonly x: number;
  readonly y: number;
  /** A handle of a shape, "move", or the corner of a picture. */
  readonly part: number | "move" | "corner";
  moving: boolean;
  by: FlatPoint;
}

/** The corners of straight edges and the middles of circles of the plain views: what a chain of dimensions can start and end at. */
function cornerPoints(context: PickContext): HandPoint[] {
  const found = new Map<string, HandPoint>();
  const add = (view: string, p: FlatPoint, anchor: DrawingAnchor, at: ViewPoint) => {
    const key = `${view}:${p.x.toFixed(2)}:${p.y.toFixed(2)}`;
    if (!found.has(key)) found.set(key, { key, view, x: p.x, y: p.y, anchor, at });
  };
  for (const edge of context.edges) {
    if (edge.cut || edge.outline) continue;
    const circle = edge.curves.find((c) => c.kind === "circle");
    if (circle?.kind === "circle") {
      const anchor = anchorOfEdge(edge, context), at = context.paper(edge.view)?.from(circle.center);
      if (anchor && at) add(edge.view, circle.center, anchor, at);
      continue;
    }
    if (edgeShape(edge, bodyEdgeOf(edge, context)?.curve) !== "straight") continue;
    const picked = measuredBy([edge], context), corners = cornersOf(edge, context);
    if (!("kind" in picked) || picked.a.kind !== "vertex" || picked.b?.kind !== "vertex" || !corners) continue;
    // The two corners come left to right, then top to bottom; so do the ends of the line.
    const ends = edge.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : [])).sort((p, q) => (Math.abs(p.x - q.x) > 1e-6 ? p.x - q.x : p.y - q.y));
    if (ends.length < 2) continue;
    add(edge.view, ends[0]!, picked.a, corners[0].at);
    add(edge.view, ends.at(-1)!, picked.b, corners[1].at);
  }
  return [...found.values()];
}

/** A point on the edge that stands for it with the keyboard. */
function middleOf(edge: PaperEdge): FlatPoint {
  const c = edge.curves[0]!;
  if (c.kind === "line") return { x: (c.start.x + c.end.x) / 2, y: (c.start.y + c.end.y) / 2 };
  if (c.kind === "circle") return { x: c.center.x + c.radius, y: c.center.y };
  if (c.kind === "arc" || c.kind === "ellipseArc") return c.start;
  if (c.kind === "ellipse") return c.center;
  if (c.kind === "point") return c.at;
  const found = /M\s*(-?[\d.]+)[ ,](-?[\d.]+)/.exec(sheetPath(edge.curves).d);
  return { x: Number(found?.[1] ?? 0), y: Number(found?.[2] ?? 0) };
}

export function ByHandLayer({ byHand, scene, sheet, input, bodies, pens, k, off, viewName }: ByHandLayerProps) {
  const { t, language } = useI18n();
  const comma = usesDecimalComma(language);
  const svg = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<Snapped | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<Drag | null>(null);
  const down = useRef<{ pointer: number; x: number; y: number } | null>(null);
  const { tool, choice, points } = byHand;

  const edges = useMemo(() => edgesOfScene(scene), [scene]);
  const context = useMemo<PickContext>(
    () => ({ views: input.sheet.views, shown: input.answers.bodies, bodies, edges, paper: (view) => viewOnPaper(scene, input, view) }),
    [scene, input, bodies, edges],
  );
  const corners = useMemo(() => (tool === "chain" || tool === "baseline" ? cornerPoints(context) : []), [tool, context]);
  const coordinate = isCoordinateTool(tool) ? tool : null;
  const targets = useMemo(() => (coordinate && coordinate !== "mark" ? pickTargets(context) : []), [coordinate, context]);
  const usable = targets.filter((x) => byHand.coordinates.wanted(x));
  const curves = useMemo(() => edges.flatMap((e) => e.curves), [edges]);
  const centreMarks = useMemo(() => {
    const found = new Map<string, string>();
    for (const mark of scene.marks) if (mark.kind === "stroke" && mark.owner.kind === "centre") found.set(mark.owner.id, (found.get(mark.owner.id) ?? "") + sheetPath(mark.curves).d);
    return found;
  }, [scene]);

  // A tool that is switched on takes the keyboard, so it can be used without the mouse.
  useEffect(() => {
    if (tool) svg.current?.focus({ preventScroll: true });
  }, [tool]);

  const number = (mm: number) => {
    const text = String(Math.round(mm * 10) / 10);
    return comma ? text.replace(".", ",") : text;
  };
  const at = (event: { clientX: number; clientY: number }): FlatPoint => {
    const rect = svg.current!.getBoundingClientRect();
    return { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k };
  };
  const snap = (p: FlatPoint, without?: string): Snapped => handSnap(p, sheet.shapes ?? [], curves, k, without);

  // ---------------------------------------------------------------------------------------------- the tools

  const first = points[0];
  const chainTool = tool === "chain" || tool === "baseline";
  const cornerAt = (p: FlatPoint): HandPoint | undefined => {
    let best: HandPoint | undefined;
    for (const c of corners) {
      if (first && c.view !== first.view) continue;
      const away = Math.hypot(c.x - p.x, c.y - p.y);
      if (away <= HIT / k && (!best || away < Math.hypot(best.x - p.x, best.y - p.y))) best = c;
    }
    return best;
  };

  /** Where the line of the set would stand for the pointer, with what it would say. */
  const placing = (() => {
    if (!chainTool || points.length < 2 || !cursor || cornerAt(cursor.point)) return null;
    const view = first!.view!, box = scene.views.get(view);
    if (!box) return null;
    const refs = points.flatMap(({ x, y, at }) => (at ? [{ x, y, at }] : []));
    const others = { horizontal: [] as LinearPlace[], vertical: [] as LinearPlace[] };
    for (const d of sheet.dimensions) if (d.view === view && isLinearPlace(d.place)) others[d.place.side === "above" || d.place.side === "below" ? "horizontal" : "vertical"].push(d.place);
    const found = chainPlaceAt(box, cursor.point, previewAxes(refs), others);
    return found ? { ...found, view, lines: chainPreview(tool, refs, found.axis, found.place, box) } : null;
  })();

  const click = (p: FlatPoint) => {
    if (coordinate === "mark") byHand.coordinates.placeMark(p);
    else if (coordinate) {
      const target = targetAt(usable, p, HIT / k);
      if (target) byHand.coordinates.pick(target);
    } else if (isShapeTool(tool)) {
      const hit = snap(p).point;
      if (!first) return byHand.setPoints([{ key: "from", ...hit }]);
      if (!makeShape(tool, first, hit)) return;
      byHand.setPoints([]);
      void byHand.run("drawing.shape.add", { kind: tool, from: { x: first.x, y: first.y }, to: hit });
    } else if (chainTool) {
      const corner = cornerAt(p);
      if (corner) {
        const rest = points.filter((x) => x.key !== corner.key);
        if (rest.length < points.length) return byHand.setPoints(rest);
        if (points.length < MOST_CHAIN_POINTS) byHand.setPoints([...points, corner]);
      } else if (placing) {
        const refs = points.map((x) => x.anchor!);
        byHand.setPoints([]);
        void byHand.run(tool === "chain" ? "drawing.dimension.addChain" : "drawing.dimension.addBaseline", { view: placing.view, refs, axis: placing.axis, place: placing.place });
      }
    }
  };

  const pickEdge = (edge: PaperEdge) => {
    const anchor = anchorOfEdge(edge, context);
    if (!anchor) return;
    if (first) {
      if (edge.view !== first.view || edge.key === first.key) return byHand.setPoints([]);
      byHand.setPoints([]);
      void byHand.run("drawing.centre.add", { view: edge.view, a: first.anchor, b: anchor });
      return;
    }
    const shape = edge.outline ? "outline" : edgeShape(edge, bodyEdgeOf(edge, context)?.curve);
    if (shape === "straight") return byHand.setPoints([{ key: edge.key, view: edge.view, anchor, ...middleOf(edge) }]);
    // One round thing has its mark by itself.
    void byHand.run("drawing.centre.add", { view: edge.view, a: anchor });
  };

  const onToolKey = (event: KeyboardEvent<SVGSVGElement>) => {
    if (!tool || event.ctrlKey || event.metaKey || event.altKey) return;
    const way = arrowWay(event.key);
    const here = cursor?.point ?? { x: scene.width / 2, y: scene.height / 2 };
    if (way) {
      const stops: readonly FlatPoint[] = chainTool ? corners.filter((c) => !first || c.view === first.view) : tool === "centre" ? edges.map(middleOf) : usable;
      const ahead = cursor && stops.length && !event.shiftKey ? pointAhead(stops, here, way) : (stops[0] && !cursor ? stops[0] : null);
      const step = event.shiftKey ? 10 * KEY_STEP : KEY_STEP;
      const next = ahead ?? { x: Math.max(0, Math.min(scene.width, here.x + way.x * step)), y: Math.max(0, Math.min(scene.height, here.y + way.y * step)) };
      setCursor({ point: { x: next.x, y: next.y }, on: "none" });
    } else if (event.key === "Enter" || event.key === " ") {
      if (tool === "centre") {
        const near = edges.find((e) => Math.hypot(middleOf(e).x - here.x, middleOf(e).y - here.y) < 0.01);
        if (near) pickEdge(near);
      } else click(here);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  // ---------------------------------------------------------------------------------------------- what is chosen

  const shape = choice?.kind === "shape" ? sheet.shapes?.find((s) => s.id === choice.id) : undefined;
  const picture = choice?.kind === "picture" ? sheet.pictures?.find((p) => p.id === choice.id) : undefined;

  const dragged = (drag: Drag | null): { shape: NewShape | null; box: ReturnType<typeof pictureBox> | null; width: number | null; at: FlatPoint | null; to: FlatPoint | null } => {
    const none = { shape: null, box: null, width: null, at: null, to: null };
    if (!drag?.moving) return none;
    if (shape && typeof drag.part === "number") {
      const handle = shapeHandles(shape)[drag.part]!;
      const to = snap({ x: handle.x + drag.by.x, y: handle.y + drag.by.y }, shape.id).point;
      return { ...none, to, shape: dragShape(shape, drag.part, to) };
    }
    if (shape) return { ...none, shape: moveShape(shape, drag.by) };
    if (!picture) return none;
    if (drag.part === "corner") {
      const width = pictureWidth(picture.picture, picture.width + drag.by.x);
      return { ...none, width, box: pictureBox({ ...picture, width }) };
    }
    const to = { x: picture.at.x + drag.by.x, y: picture.at.y + drag.by.y };
    return { ...none, at: to, box: pictureBox({ ...picture, at: to }) };
  };
  const moved = dragged(drag);

  const handlers = (part: Drag["part"]) => ({
    onPointerDown: (event: PointerEvent<SVGElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, part, moving: false, by: { x: 0, y: 0 } };
      setDrag(press.current);
    },
    onPointerMove: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
      press.current = { ...p, moving: true, by: { x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k } };
      setDrag(press.current);
    },
    onPointerUp: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      event.stopPropagation();
      press.current = null;
      setDrag(null);
      if (!p.moving) return;
      const moved = dragged(p);
      if (shape && typeof p.part === "number" && moved.to) void byHand.run("drawing.shape.set", { shape: shape.id, drag: { handle: p.part, to: moved.to } });
      else if (shape) void byHand.run("drawing.shape.set", { shape: shape.id, by: p.by });
      else if (picture && moved.width !== null) void byHand.run("drawing.picture.set", { picture: picture.id, width: moved.width });
      else if (picture && moved.at) void byHand.run("drawing.picture.set", { picture: picture.id, at: moved.at });
    },
    onPointerCancel: () => {
      press.current = null;
      setDrag(null);
    },
  });

  /** Keys on a thing: Enter chooses it, the arrows move it once it is chosen. */
  const thingKeys = (kind: "shape" | "picture" | "centre", id: string) => (event: KeyboardEvent<SVGElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const chosen = choice?.kind === kind && choice.id === id;
    const way = arrowWay(event.key);
    if (event.key === "Enter" || event.key === " ") byHand.choose({ kind, id });
    else if (way && chosen && kind !== "centre") {
      const step = event.shiftKey ? 10 * KEY_STEP : KEY_STEP;
      const by = { x: way.x * step, y: way.y * step };
      if (kind === "shape") void byHand.run("drawing.shape.set", { shape: id, by });
      else if (picture) void byHand.run("drawing.picture.set", { picture: id, at: { x: picture.at.x + by.x, y: picture.at.y + by.y } });
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const thing = (kind: "shape" | "picture" | "centre", id: string, label: string) => ({
    tabIndex: off ? -1 : 0,
    role: "button",
    "aria-label": label,
    "aria-pressed": choice?.kind === kind && choice.id === id,
    "data-testid": `sheet-hand-${kind}`,
    onKeyDown: thingKeys(kind, id),
    onClick: () => byHand.choose({ kind, id }),
  });

  // ---------------------------------------------------------------------------------------------- live values

  const cursorShape = isShapeTool(tool) && first && cursor ? makeShape(tool, first, cursor.point) : null;
  const liveShape = cursorShape ?? moved.shape;
  const live =
    liveShape ?
      // Lengths on the paper, always in mm.
      liveShape.kind === "circle" ? `⌀ ${number(2 * liveShape.radius)} mm`
      : liveShape.kind === "line" ? `${number(Math.hypot(liveShape.b.x - liveShape.a.x, liveShape.b.y - liveShape.a.y))} mm`
      : `${number(Math.abs(liveShape.b.x - liveShape.a.x))} × ${number(Math.abs(liveShape.b.y - liveShape.a.y))} mm`
    : moved.width !== null ? t("main.drawingSheetSetup.live.width", { value: number(moved.width) })
    : null;
  const liveAt = cursorShape ? cursor!.point : moved.shape?.kind === "circle" ? moved.shape.centre : moved.shape ? moved.shape.b : moved.box ? { x: moved.box.x + moved.box.width, y: moved.box.y + moved.box.height } : null;

  const events = off ? "none" : "all";
  const lines = off ? "none" : "stroke";
  const handle = (p: FlatPoint, part: number | "corner", label: string, shown: number) => (
    <circle
      key={shown}
      cx={p.x}
      cy={p.y}
      r={5 / k}
      tabIndex={-1}
      aria-label={label}
      data-testid="sheet-hand-handle"
      fill="#ffffff"
      stroke={ACCENT}
      strokeWidth={1.5}
      className="[vector-effect:non-scaling-stroke]"
      style={{ pointerEvents: events, cursor: part === "corner" ? "nwse-resize" : "crosshair" }}
      {...handlers(part)}
    />
  );
  const preview = (s: NewShape) => <path d={sheetPath(shapeCurves(s)).d} fill="none" stroke={ACCENT} strokeWidth={1.5} strokeDasharray="6 4" className="[vector-effect:non-scaling-stroke]" />;
  const shapeBox = (s: NewShape) => {
    const p = shapeHandles(s);
    const x = Math.min(...p.map((q) => q.x)), y = Math.min(...p.map((q) => q.y));
    return { x, y, width: Math.max(...p.map((q) => q.x)) - x, height: Math.max(...p.map((q) => q.y)) - y };
  };

  const centre = choice?.kind === "centre" ? sheet.centres?.find((c) => c.id === choice.id) : undefined;
  const name = shape ? t(`main.drawingSheetSetup.name.${shape.kind}`) : t(`main.drawingSheetSetup.name.${picture ? "picture" : centre?.more ? "pitch" : "centre"}`);

  if (tool === "sketch") return <CarrierLayer byHand={byHand} scene={scene} sheet={sheet} k={k} off={off} />;
  return (
    <>
      <SheetThings byHand={byHand} scene={scene} sheet={sheet} k={k} off={off} />
      <svg
        ref={svg}
        data-testid="sheet-hand"
        data-tool={tool ?? undefined}
        width={scene.width * k}
        height={scene.height * k}
        viewBox={`0 0 ${scene.width} ${scene.height}`}
        role="group"
        aria-label={coordinate ? t("main.drawingSheetSetup.name.pickCanvas") : tool ? t("main.drawingSheetSetup.name.canvas") : t("main.drawingSheetSetup.name.layer")}
        tabIndex={tool ? 0 : -1}
        onKeyDown={onToolKey}
        onContextMenu={(e) => {
          if (!tool) return;
          e.preventDefault();
          e.stopPropagation();
          byHand.cancel(true);
        }}
        // The cross of the pointer shows where the keyboard is; a ring around the whole sheet would say less.
        onFocus={() => {
          if (tool && !cursor) setCursor({ point: { x: scene.width / 2, y: scene.height / 2 }, on: "none" });
        }}
        className={cx("absolute top-0 left-0 overflow-visible outline-none select-none", tool && !off && "cursor-crosshair")}
        style={{ pointerEvents: "none" }}
      >
        {!tool ? (
          <>
            {(sheet.pictures ?? []).map((p) => {
              const box = pictureBox(p);
              return <rect key={p.id} {...box} {...thing("picture", p.id, t("main.drawingSheetSetup.name.picture"))} {...(choice?.id === p.id ? handlers("move") : {})} onPointerDown={choice?.id === p.id ? handlers("move").onPointerDown : (e) => e.stopPropagation()} className={cx(hitClass, "cursor-pointer")} style={{ pointerEvents: events }} />;
            })}
            {(sheet.shapes ?? []).map((s) => (
              <path
                key={s.id}
                d={sheetPath(shapeCurves(s)).d}
                {...thing("shape", s.id, t(`main.drawingSheetSetup.name.${s.kind}`))}
                {...(choice?.id === s.id ? handlers("move") : {})}
                onPointerDown={choice?.id === s.id ? handlers("move").onPointerDown : (e) => e.stopPropagation()}
                className={cx(hitClass, "cursor-pointer")}
                strokeWidth={HIT / k}
                style={{ pointerEvents: lines, vectorEffect: "none" }}
              />
            ))}
            {[...centreMarks].map(([id, d]) => (
              <path key={id} d={d} {...thing("centre", id, t("main.drawingSheetSetup.name.centre"))} onPointerDown={(e) => e.stopPropagation()} className={cx(hitClass, "cursor-pointer")} strokeWidth={HIT / k} style={{ pointerEvents: lines, vectorEffect: "none" }} />
            ))}
          </>
        ) : (
          <rect
            data-testid="sheet-hand-canvas"
            x={0}
            y={0}
            width={scene.width}
            height={scene.height}
            fill="transparent"
            style={{ pointerEvents: events }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              e.preventDefault();
              svg.current!.focus({ preventScroll: true });
              down.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY };
            }}
            onPointerMove={(e) => setCursor(isShapeTool(tool) ? snap(at(e)) : { point: at(e), on: "none" })}
            // The sign that follows the pointer does not stay behind when the pointer has left.
            onPointerLeave={() => coordinate === "mark" && setCursor(null)}
            onPointerUp={(e) => {
              if (down.current?.pointer !== e.pointerId) return;
              down.current = null;
              e.stopPropagation();
              click(at(e));
            }}
          />
        )}

        {tool === "centre"
          ? edges.map((edge, i) => (
              <path
                key={edge.key}
                d={sheetPath(edge.curves).d}
                data-testid="sheet-hand-edge"
                role="button"
                aria-label={t("main.drawingSheetSetup.name.edge", { number: i + 1, view: viewName(edge.view) })}
                tabIndex={-1}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  if (e.button === 0) pickEdge(edge);
                }}
                className={cx(hitClass, "cursor-pointer")}
                strokeWidth={HIT / k}
                // The edge that was taken first stays marked.
                style={{ pointerEvents: lines, vectorEffect: "none", ...(first?.key === edge.key ? { stroke: "rgb(31 117 174 / 0.7)" } : {}) }}
              />
            ))
          : null}

        {chainTool
          ? points.map((p) => <circle key={p.key} data-testid="sheet-hand-picked" cx={p.x} cy={p.y} r={4 / k} fill={ACCENT} />)
          : null}
        {chainTool && cursor && cornerAt(cursor.point) ? <circle data-testid="sheet-hand-snap" cx={cornerAt(cursor.point)!.x} cy={cornerAt(cursor.point)!.y} r={7 / k} fill="none" stroke={ACCENT} strokeWidth={1.5 / k} /> : null}
        {placing?.lines.map((line, i) => {
          const upright = placing.axis === "vertical";
          const x = (line.from.x + line.to.x) / 2, y = (line.from.y + line.to.y) / 2;
          return (
            <g key={i} data-testid="sheet-hand-preview" stroke={ACCENT} strokeWidth={1 / k}>
              <path d={`M${line.a.x} ${line.a.y}L${line.from.x} ${line.from.y}L${line.to.x} ${line.to.y}L${line.b.x} ${line.b.y}`} fill="none" />
              <text x={x} y={y - PREVIEW_TEXT_GAP} textAnchor="middle" transform={upright ? `rotate(-90 ${x} ${y})` : undefined} fontSize={previewTextSize(k, pens)} fontFamily="Geist, system-ui, sans-serif" fill={ACCENT} stroke="#ffffff" strokeWidth={3 / k} paintOrder="stroke">
                {input.words.number(line.length)}
              </text>
            </g>
          );
        })}

        {coordinate ? <ToolMarks tool={coordinate} tools={byHand.coordinates} targets={targets} cursor={cursor?.point ?? null} reach={HIT / k} k={k} /> : null}

        {isShapeTool(tool) && first ? <circle cx={first.x} cy={first.y} r={3.5 / k} fill={ACCENT} /> : null}
        {cursorShape ? preview(cursorShape) : null}
        {moved.shape ? preview(moved.shape) : null}
        {tool && tool !== "mark" && cursor ? (
          <g data-testid="sheet-hand-cursor" data-on={cursor.on} stroke={ACCENT} strokeWidth={1.5 / k} fill="none" transform={`translate(${cursor.point.x} ${cursor.point.y})`}>
            {cursor.on === "end" ? <rect x={-5 / k} y={-5 / k} width={10 / k} height={10 / k} /> : cursor.on === "middle" ? <path d={`M0 ${-6 / k}L${6 / k} ${5 / k}L${-6 / k} ${5 / k}Z`} /> : <path d={`M${-6 / k} 0H${6 / k}M0 ${-6 / k}V${6 / k}`} />}
          </g>
        ) : null}

        {shape ? (
          <>
            {shapeHandles(shape).map((p, i) => handle(moved.shape ? shapeHandles(moved.shape)[i]! : p, i, t("main.drawingSheetSetup.name.handle", { number: i + 1 }), i))}
          </>
        ) : null}
        {picture ? (
          <>
            <rect {...(moved.box ?? pictureBox(picture))} fill="none" stroke={ACCENT} strokeWidth={1.5 / k} strokeDasharray={moved.box ? `${6 / k} ${4 / k}` : undefined} />
            {handle({ x: (moved.box ?? pictureBox(picture)).x + (moved.box ?? pictureBox(picture)).width, y: (moved.box ?? pictureBox(picture)).y + (moved.box ?? pictureBox(picture)).height }, "corner", t("main.drawingSheetSetup.name.corner"), 0)}
          </>
        ) : null}
      </svg>

      {tool ? null : <SketchThings byHand={byHand} scene={scene} sheet={sheet} input={input} k={k} off={off} />}

      {live && liveAt ? (
        <div data-testid="sheet-hand-live" role="status" className="pointer-events-none absolute z-10 rounded-ctl border border-line-strong bg-surface px-2 py-0.5 text-[12px] whitespace-nowrap text-fg tabular-nums" style={{ left: liveAt.x * k + 14, top: liveAt.y * k + 14 }}>
          {live}
        </div>
      ) : null}

      {!tool && !drag?.moving && choice && (shape || picture || centre) ? (
        // The bar lies in the table, which would pan or zoom with its presses and keys. The shortcuts of the window, such as undo, still go through.
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
          }}
        >
          <FloatBar
            key={choice.id}
            box={shape ? shapeBox(shape) : picture ? pictureBox(picture) : (boxOfMarks(scene, choice.id) ?? { x: 0, y: 0, width: 0, height: 0 })}
            place={{ x: 0, y: 0, k }}
            size={{ width: scene.width * k, height: scene.height * k }}
            label={name}
            testId="sheet-hand-bar"
          >
            <b className="font-semibold">{name}</b>
            {centre?.more ? <span className="text-muted">{t("main.drawingSheetSetup.name.holes", { count: centre.more.length + 1 })}</span> : null}
            {shape ? (
              <>
                <Segmented
                  label={t("main.drawingSheetSetup.bar.weight")}
                  size="sm"
                  orientation="horizontal"
                  value={shape.wide ? "wide" : "thin"}
                  onChange={(value) => void byHand.run("drawing.shape.set", { shape: shape.id, wide: value === "wide" })}
                  options={[
                    { value: "thin", label: t("main.drawingSheetSetup.bar.thin") },
                    { value: "wide", label: t("main.drawingSheetSetup.bar.wide") },
                  ]}
                />
                <Checkbox tone="text" checked={shape.dashed === true} onChange={(dashed) => void byHand.run("drawing.shape.set", { shape: shape.id, dashed })} label={t("main.drawingSheetSetup.bar.dashed")} data-testid="sheet-hand-dashed" />
              </>
            ) : null}
            {picture ? <WidthField key={picture.id} width={picture.width} comma={comma} onSet={(width) => void byHand.run("drawing.picture.set", { picture: picture.id, width })} /> : null}
            {barSeparator}
            <button type="button" aria-label={t("main.drawingSheetSetup.bar.delete")} data-testid="sheet-hand-delete" onClick={() => byHand.remove(true)} className={cx(barButton, "text-destructive hover:bg-surface-2")}>
              <Glyph name="trash" />
            </button>
          </FloatBar>
        </div>
      ) : null}
    </>
  );
}

/** The box around the strokes of a centre line; good enough to place a bar. */
function boxOfMarks(scene: SheetScene, id: string): { x: number; y: number; width: number; height: number } | null {
  const found = scene.marks.flatMap((m) =>
    m.kind === "stroke" && m.owner.kind === "centre" && m.owner.id === id
      ? m.curves.flatMap((c): FlatPoint[] =>
          c.kind === "line" || c.kind === "arc" ? [c.start, c.end] : c.kind === "circle" ? [{ x: c.center.x - c.radius, y: c.center.y - c.radius }, { x: c.center.x + c.radius, y: c.center.y + c.radius }] : [],
        )
      : [],
  );
  if (!found.length) return null;
  const x = Math.min(...found.map((p) => p.x)), y = Math.min(...found.map((p) => p.y));
  return { x, y, width: Math.max(...found.map((p) => p.x)) - x, height: Math.max(...found.map((p) => p.y)) - y };
}

/** The width of a picture, typed; Enter or leaving the field takes it. */
function WidthField({ width, comma, onSet }: { width: number; comma: boolean; onSet: (width: number) => void }) {
  const { t } = useI18n();
  const written = String(width).replace(".", comma ? "," : ".");
  const [draft, setDraft] = useState<string | null>(null);
  // A new width, as after an undo or a drag, takes the place of what was typed; the field itself stays, and with it the focus.
  const [of, setOf] = useState(written);
  if (of !== written) {
    setOf(written);
    setDraft(null);
  }
  const value = draft ?? written;
  const typed = Number(value.trim().replace(",", "."));
  const bad = value.trim() !== "" && !(Number.isFinite(typed) && typed >= LEAST_PICTURE_WIDTH);
  const take = () => {
    if (draft === null || bad) return;
    setDraft(null);
    if (draft.trim() !== "" && draft !== written) onSet(typed);
  };
  return (
    <label className="flex items-center gap-1.5">
      <span className="text-muted">{t("main.drawingSheetSetup.bar.width")}</span>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        aria-invalid={bad}
        aria-describedby="sheet-hand-width-problem"
        data-testid="sheet-hand-width"
        {...applyingField(value !== written)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={take}
        onKeyDown={(e) => {
          if (e.key === "Enter") take();
          else if (e.key === "Escape") setDraft(null);
        }}
        className={cx(fieldClass(bad), "h-7! w-20")}
      />
      <span id="sheet-hand-width-problem" role="status" className="text-destructive empty:hidden">
        {bad ? t("main.drawingSheetSetup.bar.widthRange", { min: LEAST_PICTURE_WIDTH }) : null}
      </span>
    </label>
  );
}
