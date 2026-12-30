// What the commands need to put the numbers of parts beside the views of a sheet: the parts as they are now, and places for the numbers that have none. Nothing here changes
// the document.
import { isPlainView } from "../document/drawings.ts";
import type { Drawing, DrawingBalloon, DrawingSheet } from "../document/types.ts";
import type { DrawingSpot } from "../engine/generated/protocol.ts";
import { isLoneExploded } from "../drawing/auto.ts";
import { placeBalloons, spotsWanted, type BalloonView, type Unnumbered } from "../drawing/balloons.ts";
import { frameOf, spotsInPicture } from "../drawing/frames.ts";
import { roomOf } from "../drawing/layout.ts";
import { partsAsk, shownIn } from "../drawing/needs.ts";
import { listRows, type EqualBody, type PartBody } from "../drawing/parts.ts";
import { entryOf } from "../drawing/requests.ts";
import { DrawingUnavailable } from "../drawing/service.ts";
import { leftOutRefs } from "../drawing/shown.ts";
import type { ShownBody } from "../drawing/types.ts";
import { withSheet } from "../model/drawing-edit.ts";
import { serviceOf, unavailable } from "./builtin-drawing-common.ts";
import type { CommandContext } from "./registry.ts";

export interface MeasuredParts {
  readonly bodies: readonly PartBody[];
  readonly equal: ReadonlyMap<string, EqualBody>;
}

export async function partsOf(ctx: CommandContext, drawing: Drawing, signal?: AbortSignal): Promise<MeasuredParts> {
  const doc = ctx.store.getSnapshot();
  try {
    return await serviceOf(ctx).measureParts((view, nameOf) => partsAsk({ doc, drawing, view, nameOf }), signal);
  } catch (error) {
    return unavailable(error);
  }
}

/** So often the sheet is laid out again because a number went to a view that had no room for one yet. */
const MOST_ROUNDS = 3;

/**
 * Numbers for the parts of a sheet that have none yet; those it has stay where they are. The sheet has to be calculated for that: a number stands beside its view and its
 * line ends on the part. `drawing` holds the parts, and need not be in the document. `only`: the parts that had
 * one before: no other gets one, and each keeps its number also while nothing of it is seen. Throws DrawingUnavailable.
 */
export async function numbersFor(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, { bodies, equal }: MeasuredParts, signal?: AbortSignal, only?: ReadonlySet<string>): Promise<{ balloons: DrawingBalloon[]; unplaced: readonly Unnumbered[] }> {
  const service = serviceOf(ctx);
  const kept = sheet.balloons ?? [];
  const views = sheet.views.filter((v) => isPlainView(v) && !v.off).sort((a, b) => Number(b.kind === "pictorial") - Number(a.kind === "pictorial"));
  const [first] = drawing.parts ?? [];
  if (!views.length || !first) return { balloons: [], unplaced: [] };
  const target = await service.targetOf(drawing, sheet, signal), leftOut = leftOutRefs(sheet);
  const all = listRows({ parts: drawing.parts!, bodies, equal }).rows.filter((r) => !only || (r.part !== undefined && only.has(r.part)));
  // On a sheet with nothing but an exploded view the scale goes by how many numbers there are.
  const lone = isLoneExploded(sheet);
  let count = lone ? all.filter((r) => r.number !== undefined && !r.off && !kept.some((b) => b.part === r.part)).length : 1;
  // The views the sheet has to keep room beside, because a number stands there.
  const beside = new Set<string>([views[0]!.id]);
  for (let round = 1; ; round++) {
    // Something that takes the room of a number without being one: the scale has to be the one the sheet has afterwards.
    const holders = [...beside].flatMap((view) => Array.from({ length: count }, () => view)).map((view, i): DrawingBalloon => ({ id: `room${i}`, view, part: first.id, at: { body: first.bodies[0]! }, tip: { u: 0.5, v: 0.5 }, place: { side: "left", offset: 0, shift: 0 } }));
    const { input, pages } = await service.sheetAhead(drawing, { ...sheet, balloons: [...kept, ...holders] }, signal);
    const scene = pages[0]!;
    const shown: readonly ShownBody[] = input.answers.bodies;
    const rows = all.filter((r) => shown.some((b) => r.bodies.includes(b.body)));
    const wanted = spotsWanted(rows, shown);
    const seen = new Set<number>();
    const asked: BalloonView[] = [];
    for (const view of views) {
      // One place of a part that is seen is enough, so the other views are asked only for what the ones before do not show.
      const open = wanted.filter((entry) => !rows.some((r) => r.bodies.includes(shown[entry]!.body) && [...seen].some((e) => r.bodies.includes(shown[e]!.body))));
      const spots: Map<number, DrawingSpot> = open.length && isPlainView(view) ? await service.measureSpots(target, leftOut, { view: view.kind, among: shownIn(view, sheet.views, input.answers.bodies), explode: view.explode }, open, signal) : new Map();
      const frame = frameOf(input, scene, view.id);
      if (!frame) continue;
      const omitted = new Set(view.omitted.flatMap((l) => (l.kind === "body" ? (entryOf(l.at, shown) ?? []) : [])));
      for (const [entry, spot] of spots) if (spot.state === "seen") seen.add(entry);
      asked.push({ id: view.id, paper: frame.papers.lines, lines: frame.lines, spots: spotsInPicture(frame, spots) ?? spots, omitted });
    }
    const own = new Set(holders.map((h) => h.id));
    const placed = placeBalloons({
      rows,
      bodies: shown,
      views: asked,
      scene: { marks: scene.marks.filter((m) => !(m.owner.kind === "table" && own.has(m.owner.id))), views: scene.views },
      room: roomOf(sheet.paper, sheet.landscape, 0, 0, { size: sheet.size, title: sheet.title, revisions: drawing.revisions }),
      measure: input.measure,
      kept,
      had: only,
      newId: () => ctx.store.newId("z"),
    });
    const more = placed.balloons.filter((b) => !beside.has(b.view));
    const other = lone && placed.balloons.length !== count;
    if ((more.length === 0 && !other) || round >= MOST_ROUNDS) return { balloons: [...placed.balloons], unplaced: placed.unplaced };
    for (const b of more) beside.add(b.view);
    if (lone) count = placed.balloons.length;
  }
}

/** The numbers, or none with the reason where the sheet cannot be calculated: the list is worth having without them. A cancel and a changed model end the command. */
export async function numbersIfPossible(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, parts: MeasuredParts, signal?: AbortSignal, only?: ReadonlySet<string>): Promise<{ balloons: DrawingBalloon[]; unplaced: readonly Unnumbered[]; problem?: string }> {
  try {
    return await numbersFor(ctx, drawing, sheet, parts, signal, only);
  } catch (error) {
    if (!(error instanceof DrawingUnavailable) || error.problem.code === "cancelled" || error.problem.code === "model_busy" || error.problem.code === "engine_crashed") return unavailable(error);
    return { balloons: [], unplaced: [], problem: error.problem.cause };
  }
}

/**
 * The sheet with more numbers. Its automatic dimensions stay as they are; a number needs room, so the scale can become a smaller one.
 */
export const withNumbers = (sheet: DrawingSheet, more: readonly DrawingBalloon[]): DrawingSheet => (more.length ? { ...sheet, balloons: [...(sheet.balloons ?? []), ...more] } : sheet);

/**
 * The sheet after the parts of one of its views went to other places: the numbers the program set beside it find new ones, those the user moved stay as they are. No number
 * is lost: one without a free place keeps the one it had, and a sheet that cannot be calculated keeps them all.
 */
export async function renumbered(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: string, signal?: AbortSignal): Promise<DrawingSheet> {
  const set = new Map((sheet.balloons ?? []).flatMap((b) => (b.view === view && b.automatic ? [[b.part, b] as const] : [])));
  if (set.size === 0 || !drawing.parts) return sheet;
  const rest: DrawingSheet = { ...sheet, balloons: sheet.balloons!.filter((b) => !set.has(b.part) || b !== set.get(b.part)) };
  const { balloons } = await numbersIfPossible(ctx, withSheet(drawing, rest), rest, await partsOf(ctx, drawing, signal), signal, new Set(set.keys()));
  const now = new Map(balloons.filter((b) => b.view === view).map((b) => [b.part, b]));
  return { ...sheet, balloons: sheet.balloons!.map((b) => (set.get(b.part) === b && now.has(b.part) ? { ...now.get(b.part)!, id: b.id } : b)) };
}
