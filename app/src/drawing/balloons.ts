// The numbers of the parts in circles beside a view, each with a straight line that ends with a dot on its part. Where they are set by the program, by fixed rules: first
// each part gets one number, then the number goes to the side of the view nearest to where its line ends, and along that side the numbers stand in the order of those
// places. A circle never lies on another one, on the title block, outside the frame or nearer than EDGE_CLEAR to a line. The line keeps TEXT_CLEAR from every word. It may
// cross a dimension, better clearly than along it; a side where it crosses none only wins over another one that is EQUALLY_NEAR. Once set, a number stays where it is; moving one moves only that one. A part nobody can see gets no
// line and is named instead. Pure functions; all places in mm of paper, y down.
import type { DrawingBalloon } from "../document/types.ts";
import { MAX_DRAWING_BALLOONS, type DrawingBalloonPlace, type DrawingShare, type DrawingSpot } from "../engine/generated/protocol.ts";
import { curvePoints } from "./callouts.ts";
import { textBoxOf } from "./clear.ts";
import type { FlatPoint, ViewLines } from "./curves.ts";
import { EDGE_CLEAR, crosses, crossesBox, type PaperView, type Segment, type Side } from "./dimension.ts";
import { paperCurve } from "./lines.ts";
import { fill, lineCurve, stroke, text } from "./marks.ts";
import type { ListRow } from "./parts.ts";
import { entryOf } from "./requests.ts";
import type { MeasureText, SceneBox, SceneMark, SceneOwner, ShownBody } from "./types.ts";

const RADIUS = 4.8;
const NUMBER_HEIGHT = 4.4;
const CIRCLE_WIDTH = 0.35;
const DOT_RADIUS = 0.9;
const DOT_CORNERS = 16;
/** Between the circles and the outline of their view, before they have to go further out. */
const AWAY = 6;
/** Free between two circles of one side, and at least between any two. */
const SPACE = 3;
const LEAST_SPACE = 1;
const INSIDE_FRAME = 0.5;
const FROM_WORDS = 0.6;
/** Free between a line of a number and every word on the sheet, where there is such a way. */
const TEXT_CLEAR = 1;
/** The name of a view stands freer still, from circles and lines: a number beside it would read as part of it. */
const FROM_NAME = 2.5;
/** A line that comes this near a dimension or extension line without crossing it clearly looks like a part of it. */
const DIMENSION_CLEAR = 1;
/** Crossing at less than 30 degrees is running along, not crossing. */
const LEAST_CROSSING = 0.5;
/** Sides of a view whose edge is at most so much farther from the end of the line than the nearest one count as equally near. */
const EQUALLY_NEAR = 3;
/** A line shorter than this would not be seen beside its circle. */
const SHORTEST_LINE = 2;
const RINGS = 6;
/** So far along a side from its part a number is looked for whose line runs past everything; further out any open place will do. */
const CLEAR_REACH = 60;

/** The room a view with numbers should keep free left and right of itself (Strip of layout.ts). */
export const BALLOON_ROOM = 2 * RADIUS + AWAY;

/** How many columns of circles so many numbers take on the left and the right of a view of this size on paper, with a row above and below it. No side is ever quite full. */
export const ringsFor = (count: number, width: number, height: number): number => Math.min(RINGS, Math.max(1, Math.ceil(((count * (2 * RADIUS + SPACE)) / 0.75 - 2 * width) / (2 * Math.max(height, 1)))));
/** The room that so many columns take on each side of a view. */
export const roomForRings = (rings: number): number => BALLOON_ROOM + (rings - 1) * (2 * RADIUS + LEAST_SPACE);

const SIDES: readonly Side[] = ["left", "right", "above", "below"];

/** A view of the sheet that takes numbers: a side view or the pictorial one. */
export interface BalloonView {
  readonly id: string;
  /** From viewOnPaper (callouts.ts). */
  readonly paper: PaperView | null;
  readonly lines: ViewLines | undefined;
  /** What drawing.spots said for this view, by entry of the shown bodies (spotsByEntry). */
  readonly spots?: ReadonlyMap<number, DrawingSpot>;
  /** Entries the view leaves out: nothing can point at them there. */
  readonly omitted?: ReadonlySet<number>;
}

/** ok: circle, line and dot. The others show the circle on the screen only. */
export type BalloonState = "ok" | "lost" | "hidden" | "unbuilt" | "pending";

export interface Unnumbered {
  readonly part: string;
  readonly number: number;
  /** hidden: nothing of the part is seen; noRoom: the sheet is full; none: no number was set for it. */
  readonly reason: BalloonState | "noRoom" | "none";
}

type Numbered = ListRow & { readonly part: string; readonly number: number };

/** The rows a sheet shows a number for: those on the printed list that have one. */
const numbered = (rows: readonly ListRow[]): Numbered[] => rows.filter((r): r is Numbered => r.part !== undefined && r.number !== undefined && !r.off && r.state !== "lost");

const radiusFor = (rows: readonly ListRow[], measure: MeasureText): number => numbered(rows).reduce((r, row) => Math.max(r, measure(String(row.number), NUMBER_HEIGHT, true) / 2 + 1.2), RADIUS);

const entriesOf = (row: ListRow, bodies: readonly ShownBody[]): number[] => {
  const own = new Set(row.bodies);
  return bodies.flatMap((b, i) => (own.has(b.body) ? [i] : []));
};

/**
 * The entries to ask drawing.spots for: one place of every part first, then a second one and so on, up to what one request takes. A part with very many places is seen
 * at one of the first of them or is named as hidden.
 */
export function spotsWanted(rows: readonly ListRow[], bodies: readonly ShownBody[], most: number = MAX_DRAWING_BALLOONS): number[] {
  const lists = numbered(rows).map((r) => entriesOf(r, bodies));
  const out: number[] = [];
  for (let i = 0; out.length < most && lists.some((l) => l.length > i); i++) for (const list of lists) if (list.length > i && out.length < most) out.push(list[i]!);
  return out;
}

export const spotsByEntry = (of: readonly number[], spots: readonly DrawingSpot[]): Map<number, DrawingSpot> => new Map(of.flatMap((entry, i) => (spots[i] ? [[entry, spots[i]] as const] : [])));

/** The outline of a body as the view draws it; null when it has no line there. */
export function bodyBox(lines: ViewLines, paper: PaperView, entry: number): SceneBox | null {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const line of lines.lines) {
    if (line.entry !== entry) continue;
    const curve = paperCurve(paper, line.curve);
    for (const p of curve ? curvePoints(curve) : []) {
      left = Math.min(left, p.x);
      top = Math.min(top, p.y);
      right = Math.max(right, p.x);
      bottom = Math.max(bottom, p.y);
    }
  }
  return left <= right ? { x: left, y: top, width: right - left, height: bottom - top } : null;
}

const round = (n: number): number => Math.round(n * 1000) / 1000 || 0;
const share = (n: number): number => Math.min(1, Math.max(0, Math.round(n * 10_000) / 10_000));

/** The end of a line as a share of the outline of its body, for dragging it. */
export const tipShare = (box: SceneBox, point: FlatPoint): DrawingShare => ({
  u: box.width > 0 ? share((point.x - box.x) / box.width) : 0.5,
  v: box.height > 0 ? share((box.y + box.height - point.y) / box.height) : 0.5,
});

const tipPoint = (box: SceneBox, tip: DrawingShare): FlatPoint => ({ x: box.x + tip.u * box.width, y: box.y + (1 - tip.v) * box.height });

/** The middle of a number that stands at `place` beside a view. */
export function centreOfPlace(view: SceneBox, place: DrawingBalloonPlace): FlatPoint {
  const across = view.x + view.width / 2 + place.shift, down = view.y + view.height / 2 + place.shift;
  switch (place.side) {
    case "left":
      return { x: view.x - place.offset, y: down };
    case "right":
      return { x: view.x + view.width + place.offset, y: down };
    case "above":
      return { x: across, y: view.y - place.offset };
    case "below":
      return { x: across, y: view.y + view.height + place.offset };
  }
}

/** The place for a number whose middle is at `point`, for dragging it: beside the side it lies furthest out of, unless one is named. */
export function placeAt(view: SceneBox, point: FlatPoint, side?: Side): DrawingBalloonPlace {
  const out: Record<Side, number> = { left: view.x - point.x, right: point.x - view.x - view.width, above: view.y - point.y, below: point.y - view.y - view.height };
  const chosen = side ?? SIDES.reduce((a, b) => (out[b] > out[a] ? b : a));
  const upright = chosen === "left" || chosen === "right";
  return { side: chosen, offset: round(out[chosen]), shift: round(upright ? point.y - view.y - view.height / 2 : point.x - view.x - view.width / 2) };
}

interface Resolved {
  readonly row: Numbered;
  readonly state: BalloonState;
  readonly centre: FlatPoint;
  /** Where the line ends, when it can be said. */
  readonly tip?: FlatPoint;
}

/** Where a stored number and the end of its line are now. Null: it is not drawn (its view is off, or its row is left out of the list). */
function resolve(b: DrawingBalloon, rows: readonly ListRow[], bodies: readonly ShownBody[], views: ReadonlyMap<string, BalloonView>): Resolved | null {
  const row = rows.find((r) => r.part === b.part);
  const view = views.get(b.view);
  if (!row || row.part === undefined || row.number === undefined || row.off || !view?.paper || !view.lines) return null;
  const at = { row: row as Numbered, centre: centreOfPlace(view.paper, b.place) };
  const entry = entryOf(b.at, bodies);
  if (entry === undefined || row.state === "lost" || !row.bodies.includes(b.at.body)) return { ...at, state: "lost" };
  if (view.omitted?.has(entry)) return { ...at, state: "hidden" };
  if (b.tip) {
    const box = bodyBox(view.lines, view.paper, entry);
    return box ? { ...at, state: "ok", tip: tipPoint(box, b.tip) } : { ...at, state: "hidden" };
  }
  const spot = view.spots?.get(entry);
  if (!spot) return { ...at, state: "pending" };
  if (spot.state !== "seen") return { ...at, state: spot.state === "hidden" ? "hidden" : "unbuilt" };
  return { ...at, state: "ok", tip: view.paper.at(spot.u, spot.v) };
}

/** The line from the edge of a circle to where it ends; null when the end lies in or right beside the circle. */
function leaderOf(centre: FlatPoint, tip: FlatPoint, radius: number): Segment | null {
  const d = Math.hypot(tip.x - centre.x, tip.y - centre.y);
  return d < radius + SHORTEST_LINE ? null : [{ x: centre.x + ((tip.x - centre.x) * radius) / d, y: centre.y + ((tip.y - centre.y) * radius) / d }, tip];
}

// ------------------------------------------------------------------------------------------------ what is in the way

const toSegment = ([a, b]: Segment, p: FlatPoint): number => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
};

const grown = (b: SceneBox, by: number): SceneBox => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });

const toBox = (box: SceneBox, p: FlatPoint): number => Math.hypot(Math.max(box.x - p.x, 0, p.x - box.x - box.width), Math.max(box.y - p.y, 0, p.y - box.y - box.height));

const SQUARE = 12;

/** Things filed by the squares of the paper they reach, so that a circle is only held against what is near it. */
class Grid<T> {
  private readonly squares = new Map<number, T[]>();

  private static keys(x0: number, y0: number, x1: number, y1: number): number[] {
    const keys: number[] = [];
    // Far beyond any paper nothing can be in the way of a circle, which stays inside the frame.
    const cell = (n: number) => Math.floor(Math.min(2000, Math.max(-500, n)) / SQUARE);
    for (let x = cell(x0); x <= cell(x1); x++) for (let y = cell(y0); y <= cell(y1); y++) keys.push(x * 4096 + y);
    return keys;
  }

  add(x0: number, y0: number, x1: number, y1: number, item: T): void {
    for (const key of Grid.keys(x0, y0, x1, y1)) {
      const list = this.squares.get(key);
      if (list) list.push(item);
      else this.squares.set(key, [item]);
    }
  }

  /** Whether any item within `reach` of the point, or somewhat further, passes the test. */
  near(p: FlatPoint, reach: number, test: (item: T) => boolean): boolean {
    return Grid.keys(p.x - reach, p.y - reach, p.x + reach, p.y + reach).some((key) => this.squares.get(key)?.some(test) === true);
  }
}

const addSegment = (grid: Grid<Segment>, s: Segment): void => grid.add(Math.min(s[0].x, s[1].x), Math.min(s[0].y, s[1].y), Math.max(s[0].x, s[1].x), Math.max(s[0].y, s[1].y), s);

interface Placed {
  readonly centre: FlatPoint;
  readonly leader: Segment | null;
}

// ------------------------------------------------------------------------------------------------ setting the numbers

export interface PlaceInput {
  readonly rows: readonly ListRow[];
  readonly bodies: readonly ShownBody[];
  /** The views that take numbers, the preferred one first (the pictorial one). A part gets its number in the first view it is seen in. */
  readonly views: readonly BalloonView[];
  /** The marks and view boxes of the finished sheet without numbers: everything a circle has to keep off. */
  readonly scene: { readonly marks: readonly SceneMark[]; readonly views: ReadonlyMap<string, SceneBox> };
  /** roomOf(paper, landscape, 0, 0) of layout.ts. */
  readonly room: { readonly frame: SceneBox; readonly title: SceneBox };
  readonly measure: MeasureText;
  /** The numbers of the sheet that stay (set or moved by the user): their parts get no other one, and they are kept clear of. */
  readonly kept: readonly DrawingBalloon[];
  /** Parts that had a number: they get a place also while nothing of them is seen. Without a line it is shown on the screen only, until the part is seen again. */
  readonly had?: ReadonlySet<string> | undefined;
  readonly newId: () => string;
}

export interface PlacedBalloons {
  /** The new numbers, marked automatic. */
  readonly balloons: readonly DrawingBalloon[];
  readonly unplaced: readonly Unnumbered[];
}

/** What the line of a new number keeps off: every other number, line and word, only the words, or nothing. */
type Clear = "all" | "words" | "none";

/** And off the dimensions: it meets none of them (`free`), crosses clearly where it meets one (`clean`), or nothing is asked. */
type Wish = "free" | "clean" | "any";

interface Wanted {
  readonly row: Numbered;
  readonly view: BalloonView & { readonly paper: PaperView };
  readonly entry: number;
  readonly tip: FlatPoint;
  /** Nearest first. */
  readonly sides: readonly Side[];
  /** The nearest one and those EQUALLY_NEAR. */
  readonly equal: readonly Side[];
}

const upright = (side: Side): boolean => side === "left" || side === "right";
const along = (side: Side, p: FlatPoint): number => (upright(side) ? p.y : p.x);

const at = (view: SceneBox, side: Side, offset: number, position: number): FlatPoint => {
  switch (side) {
    case "left":
      return { x: view.x - offset, y: position };
    case "right":
      return { x: view.x + view.width + offset, y: position };
    case "above":
      return { x: position, y: view.y - offset };
    case "below":
      return { x: position, y: view.y + view.height + offset };
  }
};

/** The first view a body of the part is seen in, and there the first such body in the order of the shown ones. */
function wantedFor(row: Numbered, input: PlaceInput): Wanted | Unnumbered {
  const entries = entriesOf(row, input.bodies);
  const states = new Set<string>();
  for (const view of input.views) {
    if (!view.paper || !view.lines) continue;
    for (const entry of entries) {
      const spot = view.spots?.get(entry);
      if (!spot || view.omitted?.has(entry)) continue;
      states.add(spot.state);
      if (spot.state !== "seen") continue;
      const tip = view.paper.at(spot.u, spot.v);
      const { x, y, width, height } = view.paper;
      const away: Record<Side, number> = { left: tip.x - x, right: x + width - tip.x, above: tip.y - y, below: y + height - tip.y };
      const sides = [...SIDES].sort((a, b) => away[a] - away[b]);
      return { row, view: { ...view, paper: view.paper }, entry, tip, sides, equal: sides.filter((s) => away[s] <= away[sides[0]!] + EQUALLY_NEAR) };
    }
  }
  return { part: row.part, number: row.number, reason: states.has("hidden") ? "hidden" : states.has("notBuilt") ? "unbuilt" : "pending" };
}

/** Numbers for every part that has none that stays. The same input gives the same places. */
export function placeBalloons(input: PlaceInput): PlacedBalloons {
  const radius = radiusFor(input.rows, input.measure);
  const { frame, title } = input.room;
  const views = new Map(input.views.map((v) => [v.id, v]));

  const edges = new Grid<Segment>();
  const boxes = new Grid<SceneBox>();
  const words: { readonly box: SceneBox; readonly kept: SceneBox; readonly name?: SceneBox }[] = [{ box: title, kept: title }];
  const dimensions: Segment[] = [];
  const addBox = (box: SceneBox): void => boxes.add(box.x, box.y, box.x + box.width, box.y + box.height, box);
  addBox(title);
  for (const box of input.scene.views.values()) addBox(box);
  for (const mark of input.scene.marks) {
    if (mark.screenOnly) continue;
    if (mark.kind === "stroke") {
      for (const curve of mark.curves) {
        const points = curvePoints(curve);
        for (let i = 1; i < points.length; i++) {
          const piece: Segment = [points[i - 1]!, points[i]!];
          addSegment(edges, piece);
          if (mark.owner.kind === "dimension") dimensions.push(piece);
        }
      }
    } else if (mark.kind === "fill") {
      for (let i = 0; i < mark.points.length; i++) {
        const piece: Segment = [mark.points[i]!, mark.points[(i + 1) % mark.points.length]!];
        addSegment(edges, piece);
        if (mark.owner.kind === "dimension") dimensions.push(piece);
      }
    } else {
      const box = mark.kind === "text" ? textBoxOf(mark, input.measure) : mark, name = mark.kind === "text" && mark.owner.kind === "view" && !mark.owner.sign;
      addBox(name ? grown(box, FROM_NAME - FROM_WORDS) : box);
      if (mark.kind === "text") words.push({ box, kept: grown(box, TEXT_CLEAR), ...(name ? { name: grown(box, FROM_NAME) } : {}) });
    }
  }

  const placed: Placed[] = [];
  const circles = new Grid<FlatPoint>();
  const leaders = new Grid<Segment>();
  const take = (p: Placed): void => {
    placed.push(p);
    circles.add(p.centre.x, p.centre.y, p.centre.x, p.centre.y, p.centre);
    if (p.leader) addSegment(leaders, p.leader);
  };
  const numberedAlready = new Set<string>();
  for (const b of input.kept) {
    const found = resolve(b, input.rows, input.bodies, views);
    if (!found) continue;
    if (found.state === "ok") numberedAlready.add(found.row.part);
    take({ centre: found.centre, leader: found.tip ? leaderOf(found.centre, found.tip, radius) : null });
  }

  const wanted: Wanted[] = [];
  const unplaced: Unnumbered[] = [];
  for (const row of numbered(input.rows)) {
    if (numberedAlready.has(row.part)) continue;
    const found = wantedFor(row, input);
    if ("reason" in found) unplaced.push(found);
    else wanted.push(found);
  }

  const reach = radius + EDGE_CLEAR;
  /** Whether a circle may lie here, whatever its line: inside the frame and off all that is there. Numbers are only added, so a place that is taken stays taken. */
  const open = (centre: FlatPoint): boolean => {
    const { x, y } = centre;
    const edge = radius + INSIDE_FRAME;
    if (x < frame.x + edge || y < frame.y + edge || x > frame.x + frame.width - edge || y > frame.y + frame.height - edge) return false;
    return !(
      edges.near(centre, reach, (s) => toSegment(s, centre) < reach) ||
      boxes.near(centre, reach, (b) => toBox(b, centre) < radius + FROM_WORDS) ||
      circles.near(centre, 2 * radius + LEAST_SPACE, (c) => Math.hypot(c.x - x, c.y - y) < 2 * radius + LEAST_SPACE) ||
      leaders.near(centre, radius + INSIDE_FRAME, (s) => toSegment(s, centre) < radius + INSIDE_FRAME)
    );
  };

  /** A line that ends right beside a word cannot keep away from it, it only must not run through it; one that ends on a word cannot even do that. `wide`: names stand freer. */
  const overWord = (leader: Segment, tip: FlatPoint, wide: boolean): boolean =>
    words.some(({ box, kept, name }) => toBox(box, tip) > 0 && crossesBox(leader, wide && name && toBox(name, tip) > 0 ? name : toBox(kept, tip) > 0 ? kept : box));

  const meets = (leader: Segment, d: Segment): boolean =>
    crosses(leader, d) || Math.min(toSegment(leader, d[0]), toSegment(leader, d[1]), toSegment(d, leader[0]), toSegment(d, leader[1])) < DIMENSION_CLEAR;
  const clearly = (leader: Segment, d: Segment): boolean => {
    const [p, q] = leader, [a, b] = d;
    const turn = Math.abs((q.x - p.x) * (b.y - a.y) - (q.y - p.y) * (b.x - a.x));
    return crosses(leader, d) && toSegment(leader, a) >= DIMENSION_CLEAR && toSegment(leader, b) >= DIMENSION_CLEAR && turn >= LEAST_CROSSING * Math.hypot(q.x - p.x, q.y - p.y) * Math.hypot(b.x - a.x, b.y - a.y);
  };

  /** Whether a number can stand here. `clear`: its line also runs past every other number and line (`all`), or at least past every word (`words`). */
  const fits = (centre: FlatPoint, tip: FlatPoint, clear: Clear, wish: Wish): Placed | null => {
    if (!open(centre)) return null;
    const leader = leaderOf(centre, tip, radius);
    if (!leader) return null;
    if (clear === "all" && placed.some((p) => toSegment(leader, p.centre) < radius + 0.3 || (p.leader && crosses(leader, p.leader)))) return null;
    if (clear !== "none" && overWord(leader, tip, clear === "all")) return null;
    if (wish !== "any" && dimensions.some((d) => meets(leader, d) && (wish === "free" || !clearly(leader, d)))) return null;
    return { centre, leader };
  };

  const ringOffset = (ring: number): number => radius + AWAY + ring * (2 * radius + LEAST_SPACE);

  /**
   * The places tried one after the other when the wanted one is taken: every millimetre along each side and ring of a view, and a mesh over the whole sheet. A place
   * found taken is taken for good and leaves its list, so that a full sheet does not take all day.
   */
  const lists = new Map<string, FlatPoint[]>();
  const listOf = (key: string, make: () => FlatPoint[]): FlatPoint[] => {
    let list = lists.get(key);
    if (!list) lists.set(key, (list = make()));
    return list;
  };
  const lane = (view: Wanted["view"], side: Side, ring: number): FlatPoint[] =>
    listOf(`${view.id} ${side} ${ring}`, () => {
      const [from, size] = upright(side) ? [frame.y, frame.height] : [frame.x, frame.width];
      return Array.from({ length: Math.floor(size) }, (_, i) => at(view.paper, side, ringOffset(ring), from + i));
    });
  const everywhere = (): FlatPoint[] =>
    listOf("sheet", () => {
      const out: FlatPoint[] = [];
      for (let y = frame.y + radius + INSIDE_FRAME; y <= frame.y + frame.height - radius; y += 2) {
        for (let x = frame.x + radius + INSIDE_FRAME; x <= frame.x + frame.width - radius; x += 2) out.push({ x, y });
      }
      return out;
    });
  /** The first place of the list that takes the number, in the order of `rank` (undefined: not this one). */
  const firstOf = (list: FlatPoint[], rank: ((centre: FlatPoint) => number | undefined) | null, tip: FlatPoint, clear: Clear, wish: Wish): Placed | null => {
    const order = rank ? list.flatMap((centre) => {
      const r = rank(centre);
      return r === undefined ? [] : [{ centre, r }];
    }).sort((a, b) => a.r - b.r).map((x) => x.centre) : [...list];
    const taken = new Set<FlatPoint>();
    let found: Placed | null = null;
    for (const centre of order) {
      if (!open(centre)) taken.add(centre);
      else if ((found = fits(centre, tip, clear, wish))) break;
    }
    if (taken.size) list.splice(0, list.length, ...list.filter((c) => !taken.has(c)));
    return found;
  };

  let full = false;
  /** Fixed places tried one after the other; nothing is weighed against anything. */
  const search = (w: Wanted, preferred: number, floor: number): { side: Side; spot: Placed } | null => {
    const side = w.sides[0]!;
    // Outwards from the wanted position, the lower one first: the order of the numbers along the side stays.
    const around = (side: Side, from: number, least: number, reach: number) => (centre: FlatPoint) => {
      const position = along(side, centre);
      return position >= least && Math.abs(position - from) <= reach ? Math.abs(position - from) : undefined;
    };
    const wishes: readonly Wish[] = dimensions.length ? ["free", "clean", "any"] : ["any"];
    // Close to the wanted place on the nearest side. The sides equally near are asked too while something is wished of the dimensions.
    for (const wish of wishes) {
      for (const other of wish === "any" ? [side] : w.equal) {
        const from = other === side ? preferred : along(other, w.tip);
        const least = other === side ? floor : -Infinity;
        for (let ring = 0; ring < RINGS / 2; ring++) {
          const exact = from >= least ? fits(at(w.view.paper, other, ringOffset(ring), from), w.tip, "all", wish) : null;
          const spot = exact ?? firstOf(lane(w.view, other, ring), around(other, from, least, 5 * radius), w.tip, "all", wish);
          if (spot) return { side: other, spot };
        }
      }
    }
    // Then beside the part on any side, further along, and wherever its line may cross another one. The sides are asked nearest first whatever the dimensions; on one
    // side a line that meets none comes first, then one that crosses clearly.
    const beside = (clear: Clear, reach: number): { side: Side; spot: Placed } | null => {
      const further = (other: Side, ring: number, wish: Wish) => firstOf(lane(w.view, other, ring), around(other, along(other, w.tip), -Infinity, reach), w.tip, clear, wish);
      for (const other of w.sides) {
        for (let ring = 0; dimensions.length && ring < RINGS; ring++) {
          const spot = further(other, ring, "free");
          if (spot) return { side: other, spot };
        }
        for (let ring = 0; ring < RINGS; ring++) {
          const spot = (dimensions.length ? further(other, ring, "clean") : null) ?? further(other, ring, "any");
          if (spot) return { side: other, spot };
        }
      }
      return null;
    };
    const anywhere = (clear: Clear): { side: Side; spot: Placed } | null => {
      const spot = firstOf(everywhere(), null, w.tip, clear, "any");
      return spot ? { side, spot } : null;
    };
    // A line over a word is the very last way: anywhere on the sheet, row by row, comes before it.
    return beside("all", 5 * radius) ?? beside("all", CLEAR_REACH) ?? beside("words", Infinity) ?? anywhere("words") ?? beside("none", Infinity) ?? anywhere("none");
  };

  const balloons: DrawingBalloon[] = [];
  for (const view of input.views) {
    for (const side of SIDES) {
      const group = wanted.filter((w) => w.view.id === view.id && w.sides[0] === side).sort((a, b) => along(side, a.tip) - along(side, b.tip) || a.row.number - b.row.number);
      if (!group.length) continue;
      // Beside their places where there is room for that, else pushed apart, and back into the frame at its far end.
      const step = 2 * radius + SPACE;
      const positions: number[] = [];
      for (const w of group) positions.push(Math.max(along(side, w.tip), (positions.at(-1) ?? -Infinity) + step));
      let limit = upright(side) ? frame.y + frame.height - radius - INSIDE_FRAME : frame.x + frame.width - radius - INSIDE_FRAME;
      for (let i = positions.length - 1; i >= 0; i--) {
        positions[i] = Math.min(positions[i]!, limit);
        limit = positions[i]! - step;
      }
      let floor = -Infinity;
      group.forEach((w, i) => {
        const found = full ? null : search(w, positions[i]!, floor);
        if (!found) {
          full = true;
          unplaced.push({ part: w.row.part, number: w.row.number, reason: "noRoom" });
          return;
        }
        take(found.spot);
        if (found.side === side) floor = Math.max(floor, along(side, found.spot.centre) + 2 * radius + LEAST_SPACE);
        const body = input.bodies[w.entry]!;
        balloons.push({
          id: input.newId(),
          view: view.id,
          part: w.row.part,
          at: { body: body.body, ...(body.path.length ? { path: [...body.path] } : {}) },
          place: placeAt(w.view.paper, found.spot.centre, found.side),
          automatic: true,
        });
      });
    }
  }
  const [first] = input.views.filter((v): v is Wanted["view"] => v.paper !== null);
  const left = unplaced.filter((u) => {
    const entry = input.had?.has(u.part) && u.reason !== "noRoom" ? entriesOf(input.rows.find((r) => r.part === u.part) as Numbered, input.bodies)[0] : undefined;
    if (!first || entry === undefined) return true;
    for (let ring = 0; ring < RINGS; ring++) {
      for (const side of SIDES) {
        const centre = lane(first, side, ring).find(open);
        if (!centre) continue;
        take({ centre, leader: null });
        const { body, path } = input.bodies[entry]!;
        balloons.push({ id: input.newId(), view: first.id, part: u.part, at: { body, ...(path.length ? { path: [...path] } : {}) }, place: placeAt(first.paper, centre, side), automatic: true });
        return false;
      }
    }
    return true;
  });
  return { balloons, unplaced: left };
}

// ------------------------------------------------------------------------------------------------ the marks

export interface BalloonInput {
  /** DrawingSheet.balloons. */
  readonly balloons: readonly DrawingBalloon[];
  readonly rows: readonly ListRow[];
  readonly bodies: readonly ShownBody[];
  /** The views that are on the sheet. */
  readonly views: readonly BalloonView[];
  readonly room: { readonly frame: SceneBox; readonly title: SceneBox };
  readonly measure: MeasureText;
}

export interface BalloonDrawing {
  /** Appended to the marks of the sheet. */
  readonly marks: readonly SceneMark[];
  /** Where each circle lies, for clicking and dragging. */
  readonly circles: ReadonlyMap<string, { readonly centre: FlatPoint; readonly radius: number }>;
  readonly states: ReadonlyMap<string, BalloonState>;
  /** Parts of the list whose number is not on the sheet with a line to them: said to the user, never left out silently. */
  readonly unnumbered: readonly Unnumbered[];
  /** Numbers that lie on each other, outside the frame or on the title block, after the model or the sheet changed. */
  readonly crowded: readonly string[];
}

const owner = (id: string): SceneOwner => ({ kind: "table", id });

/** The stored numbers of a sheet as they are drawn now. */
export function balloonMarks(input: BalloonInput): BalloonDrawing {
  const radius = radiusFor(input.rows, input.measure);
  const views = new Map(input.views.map((v) => [v.id, v]));
  const marks: SceneMark[] = [];
  const circles = new Map<string, { centre: FlatPoint; radius: number }>();
  const states = new Map<string, BalloonState>();
  const shown = new Map<string, BalloonState>();
  for (const b of input.balloons) {
    const found = resolve(b, input.rows, input.bodies, views);
    if (!found) continue;
    const { row, state, centre, tip } = found;
    states.set(b.id, state);
    circles.set(b.id, { centre, radius });
    if (shown.get(row.part) !== "ok") shown.set(row.part, state);
    const who = owner(b.id);
    const own: SceneMark[] = [];
    const leader = tip && leaderOf(centre, tip, radius);
    if (leader) own.push(stroke(who, [lineCurve(leader[0].x, leader[0].y, leader[1].x, leader[1].y)]));
    if (tip) {
      own.push(fill(who, Array.from({ length: DOT_CORNERS }, (_, i) => ({ x: tip.x + DOT_RADIUS * Math.cos((i * 2 * Math.PI) / DOT_CORNERS), y: tip.y + DOT_RADIUS * Math.sin((i * 2 * Math.PI) / DOT_CORNERS) }))));
    }
    own.push(stroke(who, [{ kind: "circle", center: centre, radius }], CIRCLE_WIDTH), text(who, String(row.number), centre.x, centre.y + NUMBER_HEIGHT / 2, { height: NUMBER_HEIGHT, anchor: "middle", bold: true }));
    for (const mark of own) marks.push(state === "ok" ? mark : { ...mark, screenOnly: true });
  }

  const unnumbered = numbered(input.rows).flatMap((row): Unnumbered[] => {
    const state = shown.get(row.part);
    return state === "ok" ? [] : [{ part: row.part, number: row.number, reason: state ?? "none" }];
  });

  const { frame, title } = input.room;
  const list = [...circles];
  const crowded = list.flatMap(([id, { centre: c }], i) => {
    const outside = c.x - radius < frame.x || c.y - radius < frame.y || c.x + radius > frame.x + frame.width || c.y + radius > frame.y + frame.height;
    return outside || toBox(title, c) < radius || list.some(([, other], k) => k !== i && Math.hypot(other.centre.x - c.x, other.centre.y - c.y) < 2 * radius) ? [id] : [];
  });
  return { marks, circles, states, unnumbered, crowded };
}
