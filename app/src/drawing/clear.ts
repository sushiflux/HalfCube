// Whether a word fits somewhere on the finished sheet without touching anything: no line, no other text, no arrow head. Pure functions.
import { pointsAlong } from "./clip.ts";
import type { FlatCurve, FlatPoint } from "./curves.ts";
import { EDGE_CLEAR, SHELF_CLEAR, SHELF_LEVEL, apart, boxesOverlap, crossesBox, drawLeader, paperView, readsOn, type Segment } from "./dimension.ts";
import { paperCurve } from "./lines.ts";
import { DESCENT } from "./paper.ts";
import { PdfError } from "./pdf/syntax.ts";
import type { MeasureText, SceneBox, SceneMark, SceneText } from "./types.ts";

/** The room a text takes, its descenders included. */
export function textBoxOf(t: SceneText, measure: MeasureText): SceneBox {
  const width = measure(t.text, t.height, t.bold);
  const before = t.anchor === "start" ? 0 : t.anchor === "middle" ? width / 2 : width;
  const deep = t.height * (1 + DESCENT);
  // Upright text reads from below: its width runs up the sheet, its capitals to the left of the base line.
  return t.upright ? { x: t.at.x - t.height, y: t.at.y + before - width, width: deep, height: width } : { x: t.at.x - before, y: t.at.y - t.height, width, height: deep };
}

/** How far the straight pieces of a curve may leave it, in mm. */
const NEAR = 0.01;
/** Turns the y coordinate over: on the paper it points down, and pointsAlong follows arcs the way round they have in a view. */
const TURNED = paperView({ minU: 0, minV: 0, maxU: 0, maxV: 0 }, 0, 0, 1);

/** A curve of the paper as straight pieces along it. */
function pieces(c: FlatCurve): Segment[] {
  if (c.kind === "point") return [];
  if (c.kind === "line") return [[c.start, c.end]];
  const chain = (points: readonly FlatPoint[]): Segment[] => points.slice(1).map((p, i): Segment => [points[i]!, p]);
  try {
    return chain(pointsAlong(paperCurve(TURNED, c)!, NEAR).map((p) => TURNED.at(p.x, p.y)));
  } catch (error) {
    // Nobody can say where a broken spline runs: its control points are the best there is.
    if (error instanceof PdfError && c.kind === "spline") return chain(c.poles);
    throw error;
  }
}

/** Kept free around a word. */
const MARGIN = 0.6;
/** Around the box of a word when it is held against lines, so that EDGE_CLEAR is a whole one: crossesBox lets a line 0.05 mm into the box, and curves are followed to NEAR. */
const LINES_CLEAR = EDGE_CLEAR + 0.05 + NEAR;

/** The paper in squares of this size, so that a word is only held against what is near it: a sheet has thousands of lines and many words look for a place. */
const SQUARE = 20;
/** Far beyond any paper: what lies out there is not filed by squares. */
const MOST_SQUARES = 100;

class Grid<T> {
  private readonly squares = new Map<string, T[]>();
  private readonly everywhere: T[] = [];

  private keys(box: SceneBox, most = MOST_SQUARES): string[] | null {
    const x0 = Math.floor(box.x / SQUARE), x1 = Math.floor((box.x + box.width) / SQUARE);
    const y0 = Math.floor(box.y / SQUARE), y1 = Math.floor((box.y + box.height) / SQUARE);
    if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= most)) return null;
    const keys: string[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) keys.push(`${x} ${y}`);
    return keys;
  }

  add(box: SceneBox, item: T): void {
    const keys = this.keys(box);
    if (!keys) this.everywhere.push(item);
    for (const key of keys ?? []) {
      const list = this.squares.get(key);
      if (list) list.push(item);
      else this.squares.set(key, [item]);
    }
  }

  /** An item near the box that passes the test. */
  find(box: SceneBox, test: (item: T) => boolean): T | undefined {
    const far = this.everywhere.find(test);
    if (far !== undefined) return far;
    // A large box, such as that of a table, looks into its own squares too, unless fewer than that are in use at all.
    const keys = this.keys(box, Math.max(MOST_SQUARES, this.squares.size));
    for (const list of keys ? keys.map((key) => this.squares.get(key)) : this.squares.values()) {
      const found = list?.find(test);
      if (found !== undefined) return found;
    }
    return undefined;
  }

  some(box: SceneBox, test: (item: T) => boolean): boolean {
    return this.find(box, test) !== undefined;
  }
}

const around = ([p, q]: Segment): SceneBox => ({ x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), width: Math.abs(q.x - p.x), height: Math.abs(q.y - p.y) });

function boxOf(points: readonly FlatPoint[]): SceneBox {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of points) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** A box the curve does not leave. */
function reach(c: FlatCurve): SceneBox {
  switch (c.kind) {
    case "point":
      return { ...c.at, width: 0, height: 0 };
    case "line":
      return around([c.start, c.end]);
    case "spline":
      return boxOf(c.poles);
    case "circle":
    case "arc":
    case "ellipse":
    case "ellipseArc": {
      const by = c.kind === "circle" || c.kind === "arc" ? c.radius : c.longRadius;
      return { x: c.center.x - by, y: c.center.y - by, width: 2 * by, height: 2 * by };
    }
  }
}

/** So many pieces of a curve share one box: a large circle has hundreds of them, and only a few are near a word. */
const RUN = 24;

interface Run {
  readonly box: SceneBox;
  readonly pieces: readonly Segment[];
}

const runsOf = (pieces: readonly Segment[]): Run[] =>
  Array.from({ length: Math.ceil(pieces.length / RUN) }, (_, i) => {
    const own = pieces.slice(i * RUN, (i + 1) * RUN);
    return { box: boxOf(own.flat()), pieces: own };
  });

/** A drawn curve. Its pieces are only worked out when a word comes near it: most curves of a sheet never see one. */
class Drawn {
  private own: readonly Segment[] | undefined;
  private runs: readonly Run[] | undefined;
  private readonly curve: FlatCurve;
  readonly reach: SceneBox;

  constructor(curve: FlatCurve) {
    this.curve = curve;
    this.reach = reach(curve);
  }

  get pieces(): readonly Segment[] {
    return (this.own ??= pieces(this.curve));
  }

  runsThrough(box: SceneBox): boolean {
    if (!boxesOverlap(this.reach, box, 0)) return false;
    return (this.runs ??= runsOf(this.pieces)).some((run) => boxesOverlap(run.box, box, 0) && run.pieces.some((s) => crossesBox(s, box)));
  }
}

export class Taken {
  private readonly curves = new Grid<Drawn>();
  private readonly boxes = new Grid<SceneBox>();
  private readonly measure: MeasureText;
  /** What was last in the way. The next place that is tried is mostly right beside, where the same thing is in the way again. */
  private lastBox: SceneBox | undefined;
  private lastCurve: Drawn | undefined;

  constructor(measure: MeasureText, marks: readonly SceneMark[]) {
    this.measure = measure;
    for (const mark of marks) this.add(mark);
  }

  add(mark: SceneMark): void {
    if (mark.kind === "stroke") {
      for (const c of mark.curves) {
        const drawn = new Drawn(c);
        this.curves.add(drawn.reach, drawn);
      }
      return;
    }
    let box: SceneBox;
    if (mark.kind === "text") box = textBoxOf(mark, this.measure);
    else if (mark.kind === "fill") {
      box = boxOf(mark.points);
    } else box = mark;
    this.boxes.add(box, box);
  }

  /** Whether a line would run through a word. */
  crossesWord(line: Segment): boolean {
    return this.boxes.some(around(line), (b) => crossesBox(line, b));
  }

  /** Whether a shelf would read as one with a line that is already there. */
  runsOn(shelf: Segment): boolean {
    const near = around(shelf);
    // Only what is straight all the way counts, not the short pieces of a curve.
    return this.curves.some({ x: near.x - SHELF_CLEAR, y: near.y - SHELF_LEVEL, width: near.width + 2 * SHELF_CLEAR, height: 2 * SHELF_LEVEL }, (c) => c.pieces.length === 1 && readsOn(shelf, c.pieces[0]!));
  }

  /** Whether a word has room: EDGE_CLEAR to every line, `margin` to every other word. */
  isFree(box: SceneBox, margin = MARGIN): boolean {
    const around = (by: number) => ({ x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by });
    const wide = around(margin), edges = around(LINES_CLEAR);
    const onWord = (b: SceneBox): boolean => boxesOverlap(wide, b, 0), onLine = (c: Drawn): boolean => c.runsThrough(edges);
    if ((this.lastBox && onWord(this.lastBox)) || (this.lastCurve && onLine(this.lastCurve))) return false;
    const word = this.boxes.find(wide, onWord);
    if (word) this.lastBox = word;
    const line = word ? undefined : this.curves.find(edges, onLine);
    if (line) this.lastCurve = line;
    return !word && !line;
  }
}

/** How far off the text of a new leader may stand, the nearest first, in mm. */
const LEADER_REACH = [10, 15, 21, 28] as const;
/** A leader this near to the direction of the edge it points at would read as part of it. */
const ALONG = Math.sin((15 * Math.PI) / 180);
/** From here on its line keeps so far away from an arrow that shows how another view looks, or the two would read as one sign. */
const FROM_TOUCH = 4;
const ARROW_CLEAR = 2.5;

/**
 * Where the text of a new leader goes that points at the middle of a straight edge: into free paper, as near as it can and rather away from `inside`, the middle of the view.
 * With no such place its line may cross a word or come near an arrow, and without room for the text it goes straight out. `arrows`: those that show how a view looks. `edge`: the ends of the edge on the paper, `room`: the frame of the sheet, `allowed`: whether a leader that goes this way points at this edge.
 */
export function leaderPlace(taken: Taken, edge: Segment, inside: FlatPoint, width: number, room: SceneBox, arrows: readonly Segment[] = [], allowed: (way: FlatPoint) => boolean = () => true): FlatPoint {
  const [a, b] = edge, touch = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const across = { x: (a.y - b.y) / length, y: (b.x - a.x) / length };
  const out = across.x * (touch.x - inside.x) + across.y * (touch.y - inside.y) < 0 ? { x: -across.x, y: -across.y } : across;
  const ways = [45, 135, 225, 315, 60, 120, 240, 300, 30, 150, 210, 330]
    .map((degrees) => ({ x: Math.cos((degrees * Math.PI) / 180), y: Math.sin((degrees * Math.PI) / 180) }))
    .map((way) => ({ way, off: way.x * out.x + way.y * out.y }))
    .filter(({ way, off }) => off > ALONG && allowed(way))
    .sort((p, q) => q.off - p.off);
  let crossing: FlatPoint | undefined;
  for (const reach of LEADER_REACH)
    for (const { way } of ways) {
      const to = { x: way.x * reach, y: way.y * reach }, { textBox, bounds, lines } = drawLeader(touch, to, "", width);
      const onSheet = bounds.x > room.x && bounds.y > room.y && bounds.x + bounds.width < room.x + room.width && bounds.y + bounds.height < room.y + room.height;
      if (!onSheet || !taken.isFree(textBox)) continue;
      const beyond: Segment = [{ x: touch.x + way.x * FROM_TOUCH, y: touch.y + way.y * FROM_TOUCH }, lines[0]![1]];
      if (!lines.some((line) => taken.crossesWord(line)) && !arrows.some((a) => apart(beyond, a) < ARROW_CLEAR || apart(lines[1]!, a) < ARROW_CLEAR)) return to;
      crossing ??= to;
    }
  return crossing ?? { x: out.x * LEADER_REACH[0], y: out.y * LEADER_REACH[0] };
}
