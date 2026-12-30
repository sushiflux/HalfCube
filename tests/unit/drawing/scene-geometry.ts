// What of a finished scene lies on what, read from its marks alone, the way the eye would: a line with an arrow head along it is a dimension line or a leader.
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";
import type { SceneBox, SceneMark, SceneText, SheetScene } from "../../../app/src/drawing/types.ts";
import { measure } from "./sheet-helpers.ts";

type Segment = readonly [FlatPoint, FlatPoint];

export function textBox(t: SceneText): SceneBox {
  const width = measure(t.text, t.height, t.bold);
  const before = t.anchor === "start" ? 0 : t.anchor === "middle" ? width / 2 : width;
  // Upright text reads from below: its width runs up the sheet, its capitals to the left of the base line.
  return t.upright ? { x: t.at.x - t.height, y: t.at.y + before - width, width: t.height, height: width } : { x: t.at.x - before, y: t.at.y - t.height, width, height: t.height };
}

const overlap = (a: SceneBox, b: SceneBox): boolean => a.x < b.x + b.width - 0.05 && b.x < a.x + a.width - 0.05 && a.y < b.y + b.height - 0.05 && b.y < a.y + a.height - 0.05;

function through([p, q]: Segment, box: SceneBox): boolean {
  let from = 0, to = 1;
  for (const [start, delta, low, high] of [[p.x, q.x - p.x, box.x + 0.1, box.x + box.width - 0.1], [p.y, q.y - p.y, box.y + 0.1, box.y + box.height - 0.1]] as const) {
    if (Math.abs(delta) < 1e-12) {
      if (start <= low || start >= high) return false;
      continue;
    }
    from = Math.max(from, Math.min((low - start) / delta, (high - start) / delta));
    to = Math.min(to, Math.max((low - start) / delta, (high - start) / delta));
  }
  return from < to;
}

function crossing([a, b]: Segment, [c, d]: Segment): FlatPoint | null {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const det = rx * sy - ry * sx;
  if (Math.abs(det) < 1e-9 * Math.hypot(rx, ry) * Math.hypot(sx, sy)) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / det, u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / det;
  const inside = (k: number, l: number) => k * l > 0.1 && (1 - k) * l > 0.1;
  return inside(t, Math.hypot(rx, ry)) && inside(u, Math.hypot(sx, sy)) ? { x: a.x + t * rx, y: a.y + t * ry } : null;
}

/** Lying along each other over more than a point. */
function along([a, b]: Segment, [c, d]: Segment): boolean {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const way = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const off = (p: FlatPoint) => Math.abs((p.x - a.x) * way.y - (p.y - a.y) * way.x);
  const on = (p: FlatPoint) => (p.x - a.x) * way.x + (p.y - a.y) * way.y;
  return off(c) < 0.1 && off(d) < 0.1 && Math.min(length, Math.max(on(c), on(d))) - Math.max(0, Math.min(on(c), on(d))) > 0.1;
}

function onStretch([a, b]: Segment, p: FlatPoint): boolean {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) < 0.5;
}

interface Drawn {
  readonly id: string;
  readonly lines: Segment[];
  readonly extensions: Segment[];
  readonly tips: FlatPoint[];
  readonly texts: SceneBox[];
  linear: boolean;
}

const segmentsOf = (m: SceneMark): Segment[] => (m.kind === "stroke" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []);

const distance = ([a, b]: Segment, p: FlatPoint): number => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);

function dimensionsOf(scene: SheetScene): Drawn[] {
  const found = new Map<string, { drawn: Drawn; segments: Segment[]; arrows: { tip: FlatPoint; way: FlatPoint }[] }>();
  for (const m of scene.marks) {
    if (m.owner.kind !== "dimension") continue;
    let one = found.get(m.owner.id);
    if (!one) found.set(m.owner.id, (one = { drawn: { id: m.owner.id, lines: [], extensions: [], tips: [], texts: [], linear: false }, segments: [], arrows: [] }));
    if (m.kind === "text") one.drawn.texts.push(textBox(m));
    if (m.kind === "stroke") one.segments.push(...segmentsOf(m));
    if (m.kind === "fill") {
      const [tip, b, c] = m.points as [FlatPoint, FlatPoint, FlatPoint];
      const length = Math.hypot(tip.x - (b.x + c.x) / 2, tip.y - (b.y + c.y) / 2);
      one.arrows.push({ tip, way: { x: (tip.x - (b.x + c.x) / 2) / length, y: (tip.y - (b.y + c.y) / 2) / length } });
    }
  }
  return [...found.values()].map(({ drawn, segments, arrows }) => {
    const carries = (s: Segment) => {
      const length = Math.hypot(s[1].x - s[0].x, s[1].y - s[0].y) || 1;
      const way = { x: (s[1].x - s[0].x) / length, y: (s[1].y - s[0].y) / length };
      return arrows.some((a) => distance(s, a.tip) < 0.05 && Math.abs(way.x * a.way.y - way.y * a.way.x) < 0.01);
    };
    for (const s of segments) (carries(s) ? drawn.lines : drawn.extensions).push(s);
    drawn.tips.push(...arrows.map((a) => a.tip));
    drawn.linear = arrows.length === 2;
    // The shelf under the text of a leader has no arrow of its own.
    if (arrows.length === 1) drawn.lines.push(...drawn.extensions.splice(0));
    return drawn;
  });
}

/** Circles as pieces too, for what is drawn of a view: its edges, centre lines and arrows. */
const roundSegments = (m: SceneMark): Segment[] =>
  m.kind !== "stroke"
    ? []
    : m.curves.flatMap((c): Segment[] => {
        if (c.kind === "line") return [[c.start, c.end]];
        if (c.kind !== "circle") return [];
        const at = (i: number): FlatPoint => ({ x: c.center.x + c.radius * Math.cos((i / 36) * Math.PI), y: c.center.y + c.radius * Math.sin((i / 36) * Math.PI) });
        return Array.from({ length: 72 }, (_, i): Segment => [at(i), at(i + 1)]);
      });

/** The centre lines of a scene: what a view draws that is no edge of the part, thin and lying level or upright. */
export const centreSegments = (scene: SheetScene): Segment[] =>
  scene.marks.flatMap((m) =>
    m.owner.kind === "view" && m.kind === "stroke" && m.width === 0.25 && m.curves.length === 1
      ? segmentsOf(m).filter(([p, q]) => Math.abs(p.x - q.x) < 1e-6 || Math.abs(p.y - q.y) < 1e-6)
      : [],
  );

/**
 * Everything that lies on something else where it must not; empty for a clean sheet. `crossings` collects apart where an extension line runs across a dimension
 * line, which a sheet takes only where it cannot be helped.
 */
export function clashes(scene: SheetScene, crossings: string[] = []): string[] {
  const out: string[] = [];
  const dimensions = dimensionsOf(scene);
  const texts = scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind !== "table" && m.owner.kind !== "title" ? [{ owner: m.owner, text: m.text, box: textBox(m) }] : []));
  const outlines = scene.marks.flatMap((m) => (m.owner.kind === "line" || (m.owner.kind === "frame" && m.kind === "stroke") ? segmentsOf(m) : []));
  const name = (t: (typeof texts)[number]) => `${t.owner.kind} "${t.text}"`;
  const ofViews = scene.marks.flatMap((m) => (m.owner.kind === "line" || m.owner.kind === "view" ? roundSegments(m) : []));
  for (const t of texts) if (ofViews.some((s) => through(s, t.box))) out.push(`${name(t)} on a line of a view`);
  // At least a millimetre of paper between a word, its letters below the line included, and an edge of the part.
  const edges = scene.marks.flatMap((m) => (m.owner.kind === "line" ? roundSegments(m) : []));
  for (const m of scene.marks) {
    if (m.kind !== "text" || m.owner.kind === "title") continue;
    const box = textBox(m);
    const [below, left] = m.upright ? [0, m.height * 0.25] : [m.height * 0.25, 0];
    // `through` itself forgives a tenth of a millimetre.
    const clear = { x: box.x - 1, y: box.y - 1, width: box.width + left + 2, height: box.height + below + 2 };
    if (edges.some((s) => through(s, clear))) out.push(`${m.owner.kind} "${m.text}" within a millimetre of an edge`);
  }
  const centres = centreSegments(scene);
  for (const d of dimensions) if (d.extensions.some((s) => centres.some((c) => along(s, c)))) out.push(`an extension line of ${d.id} over a centre line`);
  for (let i = 0; i < texts.length; i++) {
    const t = texts[i]!;
    for (let k = i + 1; k < texts.length; k++) if (overlap(t.box, texts[k]!.box)) out.push(`${name(t)} on ${name(texts[k]!)}`);
    if (t.owner.kind === "dimension" && outlines.some((s) => through(s, t.box))) out.push(`${name(t)} on a line of the part`);
    for (const d of dimensions) {
      if (t.owner.kind === "dimension" && t.owner.id === d.id) continue;
      if ([...d.lines, ...d.extensions].some((s) => through(s, t.box))) out.push(`a line of ${d.id} through ${name(t)}`);
    }
  }
  for (let i = 0; i < dimensions.length; i++) {
    const p = dimensions[i]!;
    for (let k = i + 1; k < dimensions.length; k++) {
      const q = dimensions[k]!;
      if (p.lines.some((s) => q.lines.some((t) => crossing(s, t) || along(s, t)))) out.push(`dimension lines of ${p.id} and ${q.id}`);
      for (const [leader, other] of [[p, q], [q, p]] as const)
        if (!leader.linear && other.tips.some((tip) => leader.lines.some((s) => onStretch(s, tip)))) out.push(`the leader of ${leader.id} runs through an arrow of ${other.id}`);
      for (const [one, other] of [[p, q], [q, p]] as const) {
        if (!one.linear) continue;
        const cut = one.lines.some((s) => other.extensions.some((t) => crossing(s, t) && !one.tips.some((tip) => distance(t, tip) < 0.05)));
        if (cut) crossings.push(`an extension line of ${other.id} across the dimension line of ${one.id}`);
      }
    }
  }
  return out;
}

/** Whether every mark stays inside the frame; the zones around it belong to the frame and only have to stay on the paper. */
export function outsideFrame(scene: SheetScene): string[] {
  const within = (left: number, other: number) => (p: FlatPoint) => p.x > left && p.x < scene.width - other && p.y > other && p.y < scene.height - other;
  const inFrame = within(19.9, 9.9), onPaper = within(0, 0);
  return scene.marks.flatMap((m) => {
    const points =
      m.kind === "text" ? [textBox(m)].flatMap((b) => [{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }])
      : m.kind === "fill" ? m.points
      : m.kind === "stroke" ? m.curves.flatMap((c) => (c.kind === "line" ? [c.start, c.end] : c.kind === "circle" ? [c.center] : "start" in c ? [c.start, c.end] : []))
      : [];
    return points.every(m.owner.kind === "frame" ? onPaper : inFrame) ? [] : [`${m.owner.kind} ${m.kind}`];
  });
}
