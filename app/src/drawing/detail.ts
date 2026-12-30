// An enlarged detail: the finished lines of a view cut off at a circle and drawn at a larger scale. Nothing is calculated again and no solid is touched; whatever is measured
// in a detail is measured on the whole model, so its numbers are the true sizes. Pure functions.
import type { DrawingCircle, DrawingScale, DrawingView } from "../document/types.ts";
import type { DrawingBox } from "../engine/generated/protocol.ts";
import type { Taken } from "./clear.ts";
import { clipCurve, type Region } from "./clip.ts";
import type { FlatCurve, FlatPoint, ViewLine, ViewLines } from "./curves.ts";
import { EDGE_CLEAR, paperView, type PaperView, type Segment } from "./dimension.ts";
import { stroke, text } from "./marks.ts";
import { SCALES, factorOf } from "./paper.ts";
import { PdfError } from "./pdf/syntax.ts";
import type { MeasureText, SceneBox, SceneMark, SceneOwner, SheetWords } from "./types.ts";

/** The height of the letters at a cutting line and at the circle of a detail, in mm. */
export const LETTER_HEIGHT = 5;

/** The usual scales up to those a detail can need, the smallest first. */
const DETAIL_SCALES: readonly DrawingScale[] = [...SCALES].reverse().concat([{ paper: 20, model: 1 }, { paper: 50, model: 1 }, { paper: 100, model: 1 }]);

/** The scale of a new detail: the next usual one from twice that of the view it is taken from. */
export const detailScale = (of: DrawingScale): DrawingScale => DETAIL_SCALES.find((s) => factorOf(s) >= 2 * factorOf(of) - 1e-9) ?? DETAIL_SCALES.at(-1)!;

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ".split("");

/**
 * The letter of a new section, from A on, or of a new detail, from Z back; none of the sheet twice. I and O are left out, they read as numbers. Null when all of one and
 * two letters are taken.
 */
export function nextLetter(kind: "section" | "detail", views: readonly Pick<DrawingView, "letter">[]): string | null {
  const taken = new Set(views.map((v) => v.letter));
  const row = kind === "section" ? LETTERS : LETTERS.toReversed();
  return [...row, ...row.flatMap((a) => row.map((b) => a + b))].find((letter) => !taken.has(letter)) ?? null;
}

/** "Einzelheit Z, 2 : 1" */
export const detailLabel = (words: Pick<SheetWords, "views">, letter: string, scale: DrawingScale): string => `${words.views.detail} ${letter}, ${scale.paper} : ${scale.model}`;

export const detailRegion = (circle: Pick<DrawingCircle, "u" | "v" | "radius">): Region => ({ kind: "circle", center: { x: circle.u, y: circle.v }, radius: circle.radius });

/** The outline of a detail in the coordinates of its view: the square around the circle, whatever lies in it, so the detail keeps its size when the part changes. */
export const detailBox = ({ u, v, radius }: Pick<DrawingCircle, "u" | "v" | "radius">): DrawingBox => ({ minU: u - radius, minV: v - radius, maxU: u + radius, maxV: v + radius });

/** The detail on the sheet, its upper left corner at x and y: a place of the model lies where the enlarged picture shows it, so dimensions are drawn as in any view. */
export const detailPaper = (circle: Pick<DrawingCircle, "u" | "v" | "radius">, x: number, y: number, scale: DrawingScale): PaperView => paperView(detailBox(circle), x, y, factorOf(scale));

/**
 * The lines of a view after every curve went through `change`, which gives what is left of it. A curve that cannot be read is left out and told as a doubt, like one the
 * engine could not project.
 */
export function changeLines(lines: ViewLines, box: DrawingBox, change: (curve: FlatCurve) => readonly FlatCurve[]): ViewLines {
  const out: ViewLine[] = [];
  const lost: ViewLine[] = [];
  for (const line of lines.lines) {
    try {
      for (const curve of change(line.curve)) out.push(curve === line.curve ? line : { ...line, curve });
    } catch (error) {
      if (!(error instanceof PdfError)) throw error;
      lost.push(line);
    }
  }
  const { trust, doubts, leftOut } = lines;
  if (lost.length === 0) return { trust, doubts, leftOut, box, lines: out };
  return { trust: trust === "none" ? "none" : "doubtful", doubts: [...doubts, { reason: "lineLost", count: lost.length, entries: [...new Set(lost.map((l) => l.entry))].sort((a, b) => a - b) }], leftOut, box, lines: out };
}

/** What a detail shows: the lines of the whole view it is taken from, cut off at the circle. The hatching is cut there by hatchAreas (HatchOptions.within). */
export function detailLines(of: ViewLines, circle: Pick<DrawingCircle, "u" | "v" | "radius">): ViewLines {
  const region = detailRegion(circle);
  return changeLines(of, detailBox(circle), (curve) => clipCurve(curve, region));
}

/** Whether a detail shows a place, given in the coordinates of its view: a dimension to one outside would end beside the picture. */
export const inDetail = (circle: Pick<DrawingCircle, "u" | "v" | "radius">, u: number, v: number): boolean => Math.hypot(u - circle.u, v - circle.v) <= circle.radius + 1e-6;

const circleStroke = (owner: SceneOwner, paper: PaperView, circle: Pick<DrawingCircle, "u" | "v" | "radius">): SceneMark =>
  stroke(owner, [{ kind: "circle", center: paper.at(circle.u, circle.v), radius: circle.radius * paper.factor }]);

/** The circle around the enlarged picture, where its lines end. */
export const detailBorder = circleStroke;

const grown = (b: SceneBox, by: number): SceneBox => ({ x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by });

/** What letters keep clear of: what is drawn there already, and the frame they stay inside of. */
export interface LetterRoom {
  readonly taken: Taken;
  readonly frame?: SceneBox | undefined;
  /** The lines that point at something or measure it: an arrow beside one of them would read as part of it. */
  readonly signs?: readonly Segment[];
}

/**
 * The first of the places for a letter that is 1 mm clear of every line and every other text. `places`: the usual ones. When a dimension or an edge leaves none of them
 * free, `more` gives those further off, and the one nearest to the usual place is taken: the letter gives way, never what stands there. If there is still none it is
 * `crowded`: then the first one no line runs through, or else the usual one, and whoever shows the sheet has to say so.
 */
export function letterPlace(places: readonly SceneBox[], more: () => SceneBox[], taken: readonly Taken[], frame?: SceneBox): { box: SceneBox; crowded: boolean } {
  const usual = places[0]!;
  const inside = (b: SceneBox) => !frame || (b.x > frame.x + EDGE_CLEAR && b.y > frame.y + EDGE_CLEAR && b.x + b.width < frame.x + frame.width - EDGE_CLEAR && b.y + b.height < frame.y + frame.height - EDGE_CLEAR);
  const first = (list: readonly SceneBox[], by: number) => list.find((box) => inside(box) && taken.every((t) => t.isFree(grown(box, by), EDGE_CLEAR)));
  const near = first(places, 0);
  if (near) return { box: near, crowded: false };
  const off = (b: SceneBox) => Math.hypot(b.x - usual.x, b.y - usual.y);
  const further = first(more().sort((a, b) => off(a) - off(b)), 0);
  if (further) return { box: further, crowded: false };
  // Taken.isFree itself keeps the distance (EDGE_CLEAR); a box this much smaller only keeps lines out of the letter.
  return { box: first(places, 0.1 - EDGE_CLEAR) ?? usual, crowded: true };
}

/** Numbers from `low` to `high` in even steps. */
export const range = (low: number, high: number, step: number): number[] => Array.from({ length: Math.floor((high - low) / step + 1e-9) + 1 }, (_, i) => low + i * step);

/** Where the letter of a circle is tried: above it on the left as usual, then ever further round on both sides, in steps of 7.5°. */
const LETTER_WAYS: readonly FlatPoint[] = Array.from({ length: 48 }, (_, i) => {
  const angle = -0.75 * Math.PI + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 24);
  return { x: Math.cos(angle), y: Math.sin(angle) };
});
/** Between the circle and its letter, in mm: as near as it gets, and never so far that it no longer belongs to it. */
const LETTER_GAPS = [1.05, 2, 3, 4] as const;
/** Where the letter goes when a dimension stands there: up to beyond its line and its number. */
const LETTER_FURTHER = range(1.05, 14, 0.5);

export interface DetailCircle {
  readonly marks: readonly SceneMark[];
  /** Around the letter, so that the hatching (HatchOptions.clear) and other texts make way for it. */
  readonly letterBox: SceneBox;
  /** No place at the circle is free: the letter is nearer than 1 mm to a line or a text. */
  readonly crowded: boolean;
  readonly box: SceneBox;
}

/** The circle a detail is taken from, on the view it lies on, with its letter beside it where there is room. `room`: what is drawn there already, without the hatching. */
export function detailCircle(owner: SceneOwner, paper: PaperView, circle: Pick<DrawingCircle, "u" | "v" | "radius">, letter: string, measure: MeasureText, room?: LetterRoom): DetailCircle {
  const center = paper.at(circle.u, circle.v), radius = circle.radius * paper.factor;
  const width = measure(letter, LETTER_HEIGHT, true);
  const placesAt = (gaps: readonly number[]) => gaps.flatMap((gap) =>
    LETTER_WAYS.map((way): SceneBox => {
      // The corner or side of the letter that is nearest to the circle stands off it by the gap.
      const at = { x: center.x + way.x * (radius + gap), y: center.y + way.y * (radius + gap) };
      const [side, up] = [Math.sign(Math.round(way.x * 100)), Math.sign(Math.round(way.y * 100))];
      return { x: at.x + ((side - 1) / 2) * width, y: at.y + ((up - 1) / 2) * LETTER_HEIGHT, width, height: LETTER_HEIGHT };
    }),
  );
  const { box: letterBox, crowded } = letterPlace(placesAt(LETTER_GAPS), () => placesAt(LETTER_FURTHER), room ? [room.taken] : [], room?.frame);
  const left = Math.min(center.x - radius, letterBox.x), top = Math.min(center.y - radius, letterBox.y);
  return {
    marks: [circleStroke(owner, paper, circle), text(owner, letter, letterBox.x, letterBox.y + LETTER_HEIGHT, { height: LETTER_HEIGHT, bold: true })],
    letterBox,
    crowded,
    box: { x: left, y: top, width: Math.max(center.x + radius, letterBox.x + width) - left, height: Math.max(center.y + radius, letterBox.y + LETTER_HEIGHT) - top },
  };
}
