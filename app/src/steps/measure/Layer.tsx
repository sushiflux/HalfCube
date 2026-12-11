// The measure tool over the 3D view: an SVG layer with the measured line, its foot points, the arc of the angle and the value on it (viewport/measure-view.ts
// works out where everything goes), and the panel of the chosen look. The layer asks the view where the points of the world are on the screen after every
// camera change and when its own size changes, so what it draws follows the model while the user turns and zooms. It ignores the pointer (clicks and
// drags reach the view); only the panel takes it. It draws in the coordinates of the active view; with several views open the other ones show the
// panel and the picked things marked, but not the line. The card of the leader look is placed here, once it is drawn and its height is known: beside the
// leader line where it covers none of the line, its marks, the bars and panels over the view and, where the view has room, none of the measured bodies
// (their bounds on the screen), and inside the view (card-place.ts).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import type { Vec3 } from "../../engine/generated/protocol.ts";
import type { MeasureLook } from "../../prefs/settings.ts";
import { layoutMeasure, ARROW_PX, type MeasureDrawing, type MeasureDrawInput } from "../../viewport/measure-view.ts";
import type { Viewport } from "../../viewport/types.ts";
import { AVOID_PAD, CARD_MARGIN, nearestOnCard, placeCard, projectedBox, type Pt, type Rect } from "./card-place.ts";
import { CARD_FALLBACK, CARD_WIDTH, hasMeasureWords, MeasureCard, MeasurePalette, MeasureStrip, type MeasurePanelProps } from "./Panel.tsx";

export interface MeasureLayerProps {
  viewport: Pick<Viewport, "worldToClient" | "on">;
  look: MeasureLook;
  drawing: Pick<MeasureDrawInput, "pair" | "places">;
  /** The bounds (in the world) of the bodies that are picked or measured; the card of the leader look keeps off their place on the screen. */
  bodies?: readonly { min: Vec3; max: Vec3 }[];
  /** The same for the other bodies of the view (the next pick may be one of them). */
  others?: readonly { min: Vec3; max: Vec3 }[];
  panel: Omit<MeasurePanelProps, "look">;
}

/** The colours of a look: the line and what is drawn on it, the text, and the ground of the chip. */
const INK: Record<MeasureLook, { line: string; text: string; ground: string; halo: string; width: number }> = {
  ruler: { line: "var(--c-text)", text: "var(--c-text)", ground: "var(--c-surface)", halo: "var(--c-viewport)", width: 1.6 },
  dimension: { line: "var(--c-dim-line)", text: "var(--c-dim-text)", ground: "var(--c-viewport)", halo: "var(--c-viewport)", width: 1.1 },
  leader: { line: "var(--c-accent-2)", text: "var(--c-text)", ground: "var(--c-surface)", halo: "var(--c-viewport)", width: 1.2 },
};

const FOOT_R = 3.6;
/** The width of a character of the value on the line, for the plate behind it (the font is monospaced). */
const CHAR_PX = 6.8;

function Chip({ at, text, look, testId }: { at: { x: number; y: number }; text: string; look: MeasureLook; testId: string }) {
  const ink = INK[look];
  const w = text.length * CHAR_PX + 12;
  return (
    <g data-testid={testId}>
      <rect x={at.x - w / 2} y={at.y - 10} width={w} height={20} rx={4} fill={ink.ground} stroke={look === "ruler" ? "var(--c-line-strong)" : ink.line} strokeWidth={look === "dimension" ? 0 : 1} fillOpacity={look === "dimension" ? 0.88 : 1} />
      <text x={at.x} y={at.y + 4} textAnchor="middle" className="mono" fontSize={12} fontWeight={600} fill={ink.text}>
        {text}
      </text>
    </g>
  );
}

function Arrow({ tip, dir, colour }: { tip: { x: number; y: number }; dir: { x: number; y: number }; colour: string }) {
  // The filled tip: its point at `tip`, its back ARROW_PX behind it, a third as wide.
  const back = { x: tip.x - dir.x * ARROW_PX, y: tip.y - dir.y * ARROW_PX };
  const w = ARROW_PX / 3;
  const points = `${tip.x},${tip.y} ${back.x - dir.y * w},${back.y + dir.x * w} ${back.x + dir.y * w},${back.y - dir.x * w}`;
  return <polygon points={points} fill={colour} />;
}

function Drawn({ drawing, look }: { drawing: MeasureDrawing; look: MeasureLook }) {
  const ink = INK[look];
  return (
    <svg className="absolute inset-0 h-full w-full overflow-hidden" data-testid="measure-drawing" aria-hidden="true">
      {drawing.lines.map((l, i) => (
        <g key={i}>
          <line x1={l.a.x} y1={l.a.y} x2={l.b.x} y2={l.b.y} stroke={ink.halo} strokeOpacity={0.7} strokeWidth={ink.width + 3} strokeLinecap="round" />
          <line
            x1={l.a.x}
            y1={l.a.y}
            x2={l.b.x}
            y2={l.b.y}
            stroke={ink.line}
            strokeWidth={l.role === "extension" ? 0.8 : ink.width}
            strokeDasharray={l.role === "leg" ? "4 3" : undefined}
            strokeLinecap="round"
            data-role={l.role}
          />
        </g>
      ))}
      {drawing.arc ? (
        <g data-testid="measure-arc">
          <path d={drawing.arc.d} fill="none" stroke={ink.halo} strokeOpacity={0.7} strokeWidth={ink.width + 3} />
          <path d={drawing.arc.d} fill="none" stroke={ink.line} strokeWidth={ink.width} />
          <text x={drawing.arc.label.x} y={drawing.arc.label.y + 4} textAnchor="middle" className="mono" fontSize={12} fontWeight={600} fill={ink.text} stroke={ink.halo} strokeWidth={3} paintOrder="stroke">
            {drawing.arc.text}
          </text>
        </g>
      ) : null}
      {drawing.arrows.map((a, i) => (
        <Arrow key={i} tip={a.tip} dir={a.dir} colour={ink.line} />
      ))}
      {drawing.feet.map((f, i) =>
        f.hollow ? (
          <circle key={i} cx={f.at.x} cy={f.at.y} r={FOOT_R} fill="var(--c-viewport)" stroke={ink.line} strokeWidth={1.6} data-testid="measure-foot" />
        ) : (
          <circle key={i} cx={f.at.x} cy={f.at.y} r={FOOT_R} fill={ink.line} stroke="var(--c-viewport)" strokeWidth={1.6} data-testid="measure-foot" />
        ),
      )}
      {drawing.places.map((p, i) => (
        <g key={i} data-testid="measure-place">
          <circle cx={p.x} cy={p.y} r={FOOT_R + 2} fill="none" stroke={ink.line} strokeWidth={1.4} />
          <circle cx={p.x} cy={p.y} r={1.6} fill={ink.line} />
        </g>
      ))}
      {drawing.chip ? <Chip at={drawing.chip.at} text={drawing.chip.text} look={look} testId="measure-chip" /> : null}
    </svg>
  );
}

/** The drawing with its leader line ending on the card (and one made for a picked place, which has no line of its own). */
function withLeader(drawing: MeasureDrawing, anchor: Pt, card: Rect): MeasureDrawing {
  const end = nearestOnCard(card, { w: card.w, h: card.h }, anchor);
  const lines = drawing.lines.some((l) => l.role === "leader")
    ? drawing.lines.map((l) => (l.role === "leader" ? { ...l, b: end } : l))
    : [...drawing.lines, { a: anchor, b: end, role: "leader" as const }];
  return { ...drawing, lines };
}

/** What the card belongs to: the middle of the measured line (where its leader starts), else the one picked place, else a foot point. */
function anchorOf(drawing: MeasureDrawing): Pt | null {
  const leader = drawing.lines.find((l) => l.role === "leader");
  return leader?.a ?? drawing.places[0] ?? drawing.feet[0]?.at ?? null;
}

/** The boxes and lines of the view the card keeps off: the marks of the drawing and every bar, panel and control that lies over the view. */
function avoidedBy(host: HTMLElement, card: HTMLElement, drawing: MeasureDrawing): { rects: Rect[]; segments: { a: Pt; b: Pt }[] } {
  const box = host.getBoundingClientRect();
  const rects: Rect[] = [];
  const area = host.closest("[data-view-area]") ?? host.parentElement;
  for (const el of area?.querySelectorAll("[data-overlay], [data-testid='axis-navigator'], [data-testid='measure-hint'], [data-testid^='view-controls-']") ?? []) {
    if (el === card || card.contains(el) || host.contains(el) || el.closest("[data-testid^='origin-axis']")) continue;
    const r = el.getBoundingClientRect();
    // Something as big as the view itself is a layer, not a card.
    if (r.width === 0 || r.height === 0 || (r.width > box.width * 0.6 && r.height > box.height * 0.6)) continue;
    const at = { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
    // The hint bar lies over the card (it is above the card in the stack), so covering it hides words of the card: it counts three times.
    const weight = el.matches("[data-testid='measure-hint']") ? 3 : 1;
    for (let i = 0; i < weight; i++) rects.push(at);
  }
  const mark = (at: Pt, r: number) => rects.push({ x: at.x - r, y: at.y - r, w: 2 * r, h: 2 * r });
  for (const f of drawing.feet) mark(f.at, AVOID_PAD + 4);
  for (const p of drawing.places) mark(p, AVOID_PAD + 4);
  if (drawing.chip) mark(drawing.chip.at, 22);
  if (drawing.arc) mark(drawing.arc.label, 22);
  const arc = host.querySelector<SVGGraphicsElement>("[data-testid='measure-arc'] path");
  if (arc) {
    // The arc is sampled along its length: its box would reach far over the free corner it bends around.
    const path = arc as unknown as SVGGeometryElement;
    const length = path.getTotalLength?.() ?? 0;
    for (let at = 0; at <= length; at += 12) {
      const q = path.getPointAtLength(at);
      mark({ x: q.x, y: q.y }, AVOID_PAD);
    }
  }
  const segments = drawing.lines.filter((l) => l.role !== "leader").map((l) => ({ a: l.a, b: l.b }));
  return { rects, segments };
}

const NO_BODIES: readonly { min: Vec3; max: Vec3 }[] = [];

export function MeasureLayer({ viewport, look, drawing: input, bodies = NO_BODIES, others = NO_BODIES, panel }: MeasureLayerProps) {
  const host = useRef<HTMLDivElement>(null);
  const cardEl = useRef<HTMLDivElement>(null);
  const [drawing, setDrawing] = useState<MeasureDrawing | null>(null);
  // Where the measured bodies are on the screen (their bounds), for the card to keep off.
  const [boxes, setBoxes] = useState<{ picked: Rect[]; others: Rect[] }>({ picked: [], others: [] });
  // Where the card stands (null: no place of the drawing to put it near: it stands where the palette would).
  const [placed, setPlaced] = useState<Rect | null>(null);
  const last = useRef<Pt | null>(null);
  // The tallest the card may be: the view below the hint bar (a card in a small window scrolls its words instead of reaching under the bar).
  const [maxHeight, setMaxHeight] = useState<number | null>(null);
  const pair = input.pair;
  const places = input.places;
  const showCard = look === "leader" && hasMeasureWords(panel.view);
  const anchor = drawing ? anchorOf(drawing) : null;

  const update = useCallback(() => {
    const el = host.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const project: MeasureDrawInput["project"] = (p) => {
      const c = viewport.worldToClient([p.x, p.y, p.z]);
      return c ? { x: c.x - box.left, y: c.y - box.top } : null;
    };
    setDrawing(layoutMeasure({ look, project, size: { width: box.width, height: box.height }, places, ...(pair ? { pair } : {}) }));
    const view = { width: box.width, height: box.height };
    const boxOf = (list: readonly { min: Vec3; max: Vec3 }[]) => (look === "leader" ? list.flatMap((b) => projectedBox(project, b, view) ?? []) : []);
    setBoxes({ picked: boxOf(bodies), others: boxOf(others) });
  }, [viewport, look, pair, places, bodies, others]);

  // Place everything after every camera change, and when the layer's size changes (a resize moves no camera).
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

  // The card is placed after every drawing and every change of its own height; what it keeps off is read from the page, so it follows bars that come and go.
  const reflow = useCallback(() => {
    const el = host.current;
    const card = cardEl.current;
    if (!el || !card || !drawing || !anchor) {
      setPlaced(null);
      return;
    }
    const box = el.getBoundingClientRect();
    const area = el.closest("[data-view-area]") ?? el.parentElement;
    const hint = area?.querySelector("[data-testid='measure-hint']")?.getBoundingClientRect();
    const bar = area?.querySelector("[data-testid='navbar']")?.getBoundingClientRect();
    // The room between the hint bar and the navigation bar; a card that is taller than that scrolls its words.
    const top = hint && hint.height > 0 ? hint.bottom - box.top + AVOID_PAD : CARD_MARGIN;
    const bottom = bar && bar.height > 0 ? bar.top - box.top - AVOID_PAD : box.height - CARD_MARGIN;
    const room = Math.round(Math.max(150, bottom - top));
    setMaxHeight((old) => (old === room ? old : room));
    const { rects, segments } = avoidedBy(el, card, drawing);
    const size = { w: card.offsetWidth, h: card.offsetHeight };
    const at = placeCard({ view: { width: box.width, height: box.height }, size, anchor, rects, segments, bodies: boxes.picked, others: boxes.others, previous: last.current ?? undefined });
    last.current = at;
    setPlaced((old) => (old?.x === at.x && old?.y === at.y && old.w === size.w && old.h === size.h ? old : { ...at, ...size }));
  }, [drawing, anchor, boxes]);
  useLayoutEffect(() => {
    if (!showCard) {
      last.current = null;
      return;
    }
    reflow();
    const card = cardEl.current;
    const observer = card ? new ResizeObserver(reflow) : null;
    if (card) observer?.observe(card);
    // The hint bar changes its height with its words (and with the window): the room under it, and the places the card may take, change with it.
    const hint = (host.current?.closest("[data-view-area]") ?? host.current?.parentElement)?.querySelector("[data-testid='measure-hint']");
    if (hint) observer?.observe(hint);
    return () => observer?.disconnect();
  }, [showCard, reflow, panel.view]);

  // The line to the card ends on the card's edge, wherever the card stands; a single picked place gets a line to its card too.
  const shown = drawing && placed && showCard && anchor ? withLeader(drawing, anchor, placed) : drawing;
  const cardStyle: CSSProperties = {
    ...(placed ? { left: placed.x, top: placed.y } : { top: CARD_FALLBACK.top, right: CARD_FALLBACK.right }),
    width: CARD_WIDTH,
    ...(maxHeight === null ? {} : { maxHeight }),
  };

  const props: MeasurePanelProps = { ...panel, look };
  return (
    <>
      <div ref={host} className="pointer-events-none absolute inset-0 z-[2] overflow-hidden" data-testid="measure-layer" data-look={look}>
        {shown ? <Drawn drawing={shown} look={look} /> : null}
        {showCard ? <MeasureCard {...props} cardRef={cardEl} style={cardStyle} /> : null}
      </div>
      {look === "ruler" ? <MeasurePalette {...props} /> : null}
      {look === "dimension" ? <MeasureStrip {...props} /> : null}
    </>
  );
}
