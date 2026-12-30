// What can be taken of sections and details on the sheet: the cut faces (to leave a body whole), the pieces and steps of a cutting line and the circle of a detail with
// its rim. Drawn inside of the edit layer of the sheet (edit/SheetEditLayer.tsx), in mm of paper; only hover, focus and the handle of a chosen circle can be seen.
import { useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { hatchPattern } from "../../../../drawing/hatch.ts";
import type { FlatPoint, SceneBox, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import { CLICK_SLOP_PX } from "../../../../keys/mouse-input.ts";
import { viewTitle } from "../drawing-words.ts";
import type { DrawingEdit, EditSelection } from "../edit/use-drawing-edit.ts";
import { arrowWay } from "../edit/sheet-geometry.ts";
import { sheetPath } from "../sheet-paths.ts";
import { SHEET_COLOURS } from "../SheetSvg.tsx";

/** How wide the invisible lines are that take the pointer, and the handle of the rim, in pixels. */
const HIT = 12;
const HANDLE = 9;

const glow = "stroke-transparent group-hover:stroke-[rgb(31_117_174/0.25)] group-focus-visible:stroke-[rgb(31_117_174/0.55)]";

interface Drag {
  readonly move: (delta: FlatPoint, pointer: FlatPoint) => void;
  readonly end: () => void;
  readonly abort: () => void;
}

export interface SectionHitsProps {
  t: Translate;
  edit: DrawingEdit;
  scene: SheetScene;
  input: SheetInput;
  /** Pixels per mm of paper. */
  k: number;
  /** Panning or zooming with the left button is on: nothing is taken. */
  off: boolean;
  viewName: (id: string) => string;
}

/** The hatching of one body in one view, as one path. */
function faces(scene: SheetScene): Map<string, { view: string; entry: number; path: string }> {
  const found = new Map<string, { view: string; entry: number; path: string }>();
  for (const mark of scene.marks) {
    if (mark.kind !== "stroke" || mark.owner.kind !== "hatch") continue;
    const { view, entry } = mark.owner, key = `${view} ${entry}`;
    const d = sheetPath(mark.curves).d, known = found.get(key);
    found.set(key, { view, entry, path: known ? known.path + d : d });
  }
  return found;
}

/** The letters at a line or a circle: they belong to it for the pointer. */
function lettersOf(scene: SheetScene, id: string, width: (text: string, height: number, bold: boolean) => number): SceneBox[] {
  return scene.marks.flatMap((m) => {
    if (m.kind !== "text" || (m.owner.kind !== "cutLine" && m.owner.kind !== "detailCircle") || m.owner.id !== id) return [];
    const wide = width(m.text, m.height, m.bold);
    return [{ x: m.at.x - (m.anchor === "middle" ? wide / 2 : 0) - 1, y: m.at.y - m.height - 1, width: wide + 2, height: m.height + 2 }];
  });
}

/** The circle as it is drawn, also while its rim is dragged. */
const radiusOf = (scene: SheetScene, id: string): number =>
  scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "detailCircle" && m.owner.id === id ? m.curves.flatMap((c) => (c.kind === "circle" ? [c.radius] : [])) : []))[0] ?? 0;

const cursorOf = (way: FlatPoint): string => (Math.abs(way.x) < 1e-6 ? "cursor-ns-resize" : Math.abs(way.y) < 1e-6 ? "cursor-ew-resize" : "cursor-move");

export function SectionHits({ t, edit, scene, input, k, off, viewName }: SectionHitsProps) {
  const { section, selection } = edit;
  const press = useRef<{ pointer: number; x: number; y: number; moving: boolean } | null>(null);
  const hatched = useMemo(() => [...faces(scene)], [scene]);
  const wide = HIT / k;
  const lines = off ? "none" : "stroke";
  const all = off ? "none" : "all";

  /** A press on one of the things: released in place it is chosen, moved it is dragged. */
  const handlers = (choose: EditSelection, drag: Drag) => ({
    onPointerDown: (event: PointerEvent<SVGElement>) => {
      if (event.button !== 0) return;
      event.stopPropagation();
      event.preventDefault();
      // Without the sign of the keyboard focus: the line under the pointer stays readable.
      event.currentTarget.focus({ preventScroll: true, focusVisible: false });
      event.currentTarget.setPointerCapture(event.pointerId);
      press.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, moving: false };
    },
    onPointerMove: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      event.stopPropagation();
      if (!p.moving && Math.hypot(event.clientX - p.x, event.clientY - p.y) <= CLICK_SLOP_PX) return;
      p.moving = true;
      const rect = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
      drag.move({ x: (event.clientX - p.x) / k, y: (event.clientY - p.y) / k }, { x: (event.clientX - rect.left) / k, y: (event.clientY - rect.top) / k });
    },
    onPointerUp: (event: PointerEvent<SVGElement>) => {
      const p = press.current;
      if (!p || p.pointer !== event.pointerId) return;
      event.stopPropagation();
      press.current = null;
      if (p.moving) drag.end();
      else edit.select(choose);
    },
    onPointerCancel: () => {
      if (press.current?.moving) drag.abort();
      press.current = null;
    },
    onKeyDown: (event: KeyboardEvent<SVGElement>) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const chosen = selection !== null && JSON.stringify(selection) === JSON.stringify(choose);
      if (event.key === "Enter" || event.key === " ") edit.select(choose);
      else if (!chosen || !arrowWay(event.key) || !edit.nudge(event.key, event.shiftKey)) return;
      event.preventDefault();
      event.stopPropagation();
    },
  });
  const ends = { end: section.endDrag, abort: section.abortDrag };

  return (
    <>
      {hatched.map(([key, { view, entry, path }]) => {
        const chosen = selection?.kind === "hatch" && selection.view === view && selection.entry === entry;
        const { spacing } = hatchPattern(entry);
        return (
          <g
            key={`hatch ${key}`}
            tabIndex={0}
            role="button"
            aria-label={t("main.drawingEdit.section.face", { name: input.answers.bodies[entry]?.name ?? "", view: viewName(view) })}
            aria-pressed={chosen}
            data-testid={`sheet-hatch-${view}-${entry}`}
            className="group cursor-pointer outline-none"
            // The faces cover most of a section: dragged by one, the view itself moves.
            {...handlers({ kind: "hatch", view, entry }, { move: (delta) => edit.dragView(view, delta), end: edit.endDrag, abort: edit.abortDrag })}
          >
            {/* As wide as the lines are apart, they cover the whole face and nothing beside it. */}
            <path
              d={path}
              fill="none"
              strokeWidth={spacing}
              className="stroke-transparent group-hover:stroke-[rgb(31_117_174/0.08)] group-focus-visible:stroke-[rgb(31_117_174/0.2)]"
              style={{ pointerEvents: lines, ...(chosen ? { stroke: "rgb(31 117 174 / 0.16)" } : {}) }}
            />
          </g>
        );
      })}

      {[...(scene.cuts ?? [])].map(([id, cut]) => {
        const view = input.sheet.views.find((v) => v.id === id);
        if (!view) return null;
        const name = viewTitle(t, view);
        const letters = lettersOf(scene, id, input.measure);
        const lost = cut.states.includes("lost");
        if (view.kind === "detail") {
          const centre = cut.points[0]!;
          const radius = radiusOf(scene, id);
          const chosen = selection?.kind === "detailCircle" && selection.id === id;
          return (
            <g key={id}>
              <g
                tabIndex={0}
                role="button"
                aria-label={t("main.drawingEdit.section.circle", { name })}
                aria-pressed={chosen}
                data-testid={`sheet-circle-${id}`}
                data-lost={lost ? "" : undefined}
                className="group cursor-move outline-none"
                {...handlers({ kind: "detailCircle", id }, { move: (delta) => section.dragCircle(id, delta, k), ...ends })}
              >
                <circle cx={centre.x} cy={centre.y} r={radius} fill="none" strokeWidth={wide * 0.7} className={glow} />
                <circle cx={centre.x} cy={centre.y} r={radius} fill="none" stroke="transparent" strokeWidth={wide} style={{ pointerEvents: lines }} />
                {letters.map((box, i) => (
                  <rect key={i} {...box} fill="transparent" style={{ pointerEvents: all }} />
                ))}
              </g>
              {/* It stays while it is dragged: gone, the circle under it would take the pointer. */}
              {chosen ? (
                <rect
                  data-testid="sheet-circle-rim"
                  x={centre.x + radius - HANDLE / 2 / k}
                  y={centre.y - HANDLE / 2 / k}
                  width={HANDLE / k}
                  height={HANDLE / k}
                  fill="#ffffff"
                  stroke={SHEET_COLOURS.chosen}
                  strokeWidth={1.5}
                  className="cursor-ew-resize [vector-effect:non-scaling-stroke]"
                  style={{ pointerEvents: all }}
                  {...handlers({ kind: "detailCircle", id }, { move: (_, pointer) => section.dragRadius(id, pointer), ...ends })}
                />
              ) : null}
            </g>
          );
        }
        // The arrow that shows from where a slanted face is looked at: it follows the face, so it can only be chosen.
        if (view.kind === "auxiliary") {
          const d = cut.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join("");
          return (
            <g
              key={id}
              tabIndex={0}
              role="button"
              aria-label={name}
              aria-pressed={selection?.kind === "view" && selection.id === id}
              data-testid={`sheet-facing-${id}`}
              data-lost={lost ? "" : undefined}
              className="group cursor-pointer outline-none"
              {...handlers({ kind: "view", id }, { move: () => undefined, end: () => undefined, abort: () => undefined })}
            >
              <path d={d} fill="none" strokeLinecap="round" strokeWidth={wide * 0.7} className={glow} />
              <path d={d} fill="none" stroke="transparent" strokeWidth={wide} style={{ pointerEvents: lines }} />
              {letters.map((box, i) => (
                <rect key={i} {...box} fill="transparent" style={{ pointerEvents: all }} />
              ))}
            </g>
          );
        }
        // Piece, step, piece, step, piece; of a line with a bend the piece before it and the one behind it.
        const bent = view.cut?.bend !== undefined;
        const segments = cut.points.slice(1).map((q, i) => ({ p: cut.points[i]!, q }));
        const pieces = bent ? 1 : Math.ceil(segments.length / 2);
        const chosenLine = selection?.kind === "cutLine" && selection.id === id;
        const corner = bent ? cut.points[1] : undefined, far = bent && chosenLine ? section.bendSpot(id) : null;
        /** A small square that can be dragged, or moved with the arrows once it has the focus. */
        const handle = (what: "corner" | "point", at: FlatPoint) => {
          const choose: EditSelection = { kind: "cutLine", id, piece: what === "point" ? 1 : 0 };
          const own = handlers(choose, { move: (delta) => section.dragBend(id, what, delta, k), ...ends });
          return (
            <rect
              tabIndex={0}
              role="button"
              aria-label={t(what === "corner" ? "main.drawingEdit.section.bar.corner" : "main.drawingEdit.section.bar.far", { name })}
              data-testid={`sheet-cut-${id}-${what === "corner" ? "corner" : "far"}`}
              x={at.x - HANDLE / 2 / k}
              y={at.y - HANDLE / 2 / k}
              width={HANDLE / k}
              height={HANDLE / k}
              fill="#ffffff"
              stroke={SHEET_COLOURS.chosen}
              strokeWidth={1.5}
              className="cursor-move outline-none [vector-effect:non-scaling-stroke] focus-visible:[fill:#1f75ae]"
              style={{ pointerEvents: all }}
              {...own}
              onKeyDown={(event) => {
                if (event.ctrlKey || event.metaKey || event.altKey) return;
                if (!section.nudgeBend(id, what, event.key, event.shiftKey)) return;
                event.preventDefault();
                event.stopPropagation();
              }}
            />
          );
        };
        return (
          <g key={id}>
            {segments.map(({ p, q }, i) => {
              const behind = bent && i > 0, step = !bent && i % 2 === 1, piece = bent ? Math.min(i, 1) : Math.floor(i / 2);
              const length = Math.hypot(q.x - p.x, q.y - p.y) || 1, way = { x: (q.y - p.y) / length, y: (q.x - p.x) / length };
              const chosen = chosenLine && selection.piece === piece && !step;
              const d = `M${p.x} ${p.y}L${q.x} ${q.y}`;
              // Behind the bend the line swings about it.
              const drag = { move: (delta: FlatPoint) => (behind ? section.dragBend(id, "point", delta, k) : step ? section.dragStep(id, piece, delta) : section.dragPiece(id, piece, delta, k)), ...ends };
              const words = behind ? t("main.drawingEdit.section.bar.behind", { name }) : pieces > 1 ? t("main.drawingEdit.section.piece", { name, number: piece + 1 }) : t("main.drawingEdit.section.line", { name });
              return (
                <g
                  key={i}
                  {...(step ? { "aria-hidden": true } : { tabIndex: 0, role: "button", "aria-label": words, "aria-pressed": chosen })}
                  data-testid={step ? `sheet-cut-${id}-step-${piece}` : behind ? `sheet-cut-${id}-bend` : `sheet-cut-${id}-${piece}`}
                  data-lost={lost ? "" : undefined}
                  className={`group outline-none ${behind ? "cursor-move" : cursorOf(way)}`}
                  {...handlers({ kind: "cutLine", id, piece }, drag)}
                >
                  <path d={d} fill="none" strokeLinecap="round" strokeWidth={wide * 0.7} className={glow} />
                  <path d={d} fill="none" stroke="transparent" strokeWidth={wide} style={{ pointerEvents: lines }} />
                  {i === 0 && letters[0] ? <rect {...letters[0]} fill="transparent" style={{ pointerEvents: all }} /> : null}
                  {i === segments.length - 1 && letters[1] ? <rect {...letters[1]} fill="transparent" style={{ pointerEvents: all }} /> : null}
                </g>
              );
            })}
            {corner && chosenLine ? handle("corner", corner) : null}
            {far ? handle("point", far) : null}
          </g>
        );
      })}
    </>
  );
}
