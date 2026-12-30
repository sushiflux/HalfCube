// The commands for what is taken from a view of a drawing: sections, details and shortened views, and which bodies a section leaves whole. A section is one cutting line,
// put down point by point on a straight view; it and the circle of a detail are stored with the view, never anything that was cut. Each call is one undo step.
import { bodyPlaces } from "../document/drawing-places.ts";
import { anchorsOfView, bendIssue, isPlainView, takesSections } from "../document/drawings.ts";
import type { Drawing, DrawingAnchor, DrawingBend, DrawingBodyRef, DrawingCut, DrawingHold, DrawingLines, DrawingScale, DrawingSheet, DrawingShorten, DrawingView, HalfCubeDocument } from "../document/types.ts";
import { MAX_DRAWING_CUT_LEGS, type DrawingAnchorResult, type DrawingBox } from "../engine/generated/protocol.ts";
import { bentThrough } from "../drawing/bend.ts";
import { detailScale, nextLetter } from "../drawing/detail.ts";
import { halfToMiddle, seamIssue } from "../drawing/half.ts";
import { roomOf } from "../drawing/layout.ts";
import { SCALES, VIEW_MARGIN, factorOf, rowOffset } from "../drawing/paper.ts";
import { acrossOf, behindBend, cutThrough, followCircle, followCut, holdOffset, throughBox } from "../drawing/section.ts";
import { leftOutRefs } from "../drawing/shown.ts";
import { drawnIn } from "../drawing/lines.ts";
import { breakIssue, suggestShorten } from "../drawing/shorten.ts";
import { basisOfView } from "../drawing/view-basis.ts";
import type { ViewBasis, ViewPoint } from "../drawing/viewspace.ts";
import { editDrawing, findSheet, findView, isRefusal, replaceView, sheetOfView, withSheet, type DrawingRefusal } from "../model/drawing-edit.ts";
import { DIRECTIONS, anchorParam, answer, bodyRef, check, done, drawingOf, id, isBent, picturedView, point, refOf, refuse, serviceOf, sheetId, toAnchor, unavailable, unchanged, viewId, withField, withPaths, type AnchorInput } from "./builtin-drawing-common.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

export const mm = number({ description: "mm of the model." });
export const viewPoint = object({ u: mm, v: mm }, { description: "A place in the picture of the view the line or circle lies on, in mm of the model: u to the right, v up." });
export const letterParam = optional(string({ minLength: 1, maxLength: 2, description: "One or two capital letters, not used on this sheet. Default: the next free one." }));
export const scaleParam = object({ paper: number({ integer: true, min: 1, max: 1000 }), model: number({ integer: true, min: 1, max: 1000 }) }, { description: "paper : model, so 2 : 1." });
const leg = number({ integer: true, min: 0, max: MAX_DRAWING_CUT_LEGS - 1, description: "Which piece of the line, from 0 along it." });

export const pictured = (ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: DrawingView) => picturedView(serviceOf(ctx), drawing, sheet, view);

/** The scale the views of a sheet have now. */
export async function scaleOf(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet): Promise<DrawingScale> {
  if (sheet.scale) return sheet.scale;
  const shown = serviceOf(ctx).getState();
  if (shown.drawing === drawing.id && shown.sheet === sheet.id && shown.phase === "ready" && shown.scene) return shown.scene.scale;
  const view = sheet.views.find((v) => isPlainView(v) && !v.off);
  return view ? (await pictured(ctx, drawing, sheet, view)).scene.scale : { paper: 1, model: 1 };
}

/** What the engine says to references now, one answer to each. */
export async function answersTo(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, anchors: readonly DrawingAnchor[]): Promise<readonly DrawingAnchorResult[]> {
  if (anchors.length === 0) return [];
  const service = serviceOf(ctx);
  try {
    return (await service.measureAnchors(await service.targetOf(drawing, sheet), anchors, leftOutRefs(sheet))).results;
  } catch (error) {
    return unavailable(error);
  }
}

/** What makes a place of a view follow a corner, an edge or a face. `at`: the place now. Refuses a reference that is gone or has no place in this view. */
export async function holdAt(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, basis: ViewBasis, reference: AnchorInput, at: ViewPoint): Promise<{ hold: DrawingHold; found: DrawingAnchorResult }> {
  const anchor = withPaths(toAnchor(reference, "hold"), ctx.store.getSnapshot(), drawing, sheet);
  const [result] = await answersTo(ctx, drawing, sheet, [anchor]);
  if (result?.state !== "ok") return fail("refused", "What the line or circle is to hang on is not there.", { reason: "drawing", drawing: result?.state === "lost" ? "lost" : "notBuilt" });
  const offset = holdOffset(basis, result.shape, at);
  return offset ? { hold: { anchor, ...offset }, found: result } : fail("refused", "The reference has no place in this view.", { reason: "drawing", drawing: "noSize" });
}

/** The line with a piece that follows a reference. */
async function heldLeg(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, basis: ViewBasis, cut: DrawingCut, index: number, reference: AnchorInput): Promise<DrawingCut> {
  const piece = cut.legs[index];
  if (!piece) return failParams([{ path: "leg", message: `The line has no piece ${index}.`, code: "leg" }]);
  const across = acrossOf(cut);
  const { hold, found } = await holdAt(ctx, drawing, sheet, basis, reference, { u: across.u * piece.at, v: across.v * piece.at });
  const next = { ...cut, legs: cut.legs.map((l, i) => (i === index ? { ...l, hold } : l)) };
  // A flat face seen from its edge says something across itself only: a line that runs another way cannot follow it.
  const { states } = followCut({ ...next, legs: [next.legs[index]!] }, basis, [found]);
  return states[0] === "ok" ? next : fail("refused", "The line cannot follow this reference: it says nothing across the line.", { reason: "drawing", drawing: "noSize" });
}

/** Where the line turns off, in the picture of the view it lies on. */
const cornerOf = (cut: DrawingCut, bend: Pick<DrawingBend, "at">): ViewPoint => {
  const { along } = cut, across = acrossOf(cut), [{ at }] = cut.legs as [DrawingCut["legs"][number]];
  return { u: along.u * bend.at + across.u * at, v: along.v * bend.at + across.v * at };
};

/** Refuses a bend at which the line, as it lies now, does not turn off or does not begin before it. */
function needsBend(cut: DrawingCut): DrawingCut {
  const issue = cut.bend && bendIssue(cut, cut.bend);
  if (issue) return refuse(issue === "near" ? "bendNear" : "bendStraight");
  return cut.bend && cut.start !== undefined && cut.start >= cut.bend.at ? refuse("bendStart") : cut;
}

/** The line with a bend, or a part behind it, that follows a reference. */
async function heldBend(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, basis: ViewBasis, cut: DrawingCut, key: "hold" | "toHold", reference: AnchorInput): Promise<DrawingCut> {
  const bend = cut.bend!, { hold, found } = await holdAt(ctx, drawing, sheet, basis, reference, key === "hold" ? cornerOf(cut, bend) : bend.to);
  const { half: _half, bend: _bend, ...line } = cut, { hold: _hold, toHold: _toHold, ...own } = bend;
  // What says nothing along the line, such as the edge it runs beside, cannot hold its bend.
  const { states } = followCut({ ...line, legs: [], bend: { ...own, [key]: hold } }, basis, [found]);
  if (states[key === "hold" ? 0 : 1] !== "ok") return fail("refused", "The bend cannot follow this reference: it says nothing along the line.", { reason: "drawing", drawing: "noSize" });
  return { ...cut, bend: { ...bend, [key]: hold } };
}

/** Whether both parts of a line with a bend run through the part from there. */
function crossesBent(cut: DrawingCut, box: DrawingBox): boolean {
  const { along } = cut, corner = cornerOf(cut, cut.bend!), on = behindBend(cut)?.along;
  return !!on && !!throughBox(box, corner, { u: -along.u, v: -along.v }) && !!throughBox(box, corner, on);
}

/** The line through the clicked points: with a bend at the second of three, or with steps. Refuses one that does not cross the part. */
function lineThrough(points: readonly ViewPoint[], box: DrawingBox, bend: boolean | undefined): DrawingCut {
  if (!bend) {
    const line = cutThrough(points, box);
    return line && crossesBox(line, box) ? line : answer({ reason: "bad_line" });
  }
  if (points.length !== 3) return failParams([{ path: "points", message: "A line with a bend goes through three points.", code: "count" }]);
  const line = bentThrough(points, box);
  if (line === "near" || line === "straight") return refuse(line === "near" ? "bendNear" : "bendStraight");
  if (!line) return answer({ reason: "bad_line" });
  return crossesBent(line, box) ? line : answer({ reason: "bad_line" });
}

/** Refuses a bend at a section that has something no bend goes with. */
function takesBend(sheet: DrawingSheet, view: DrawingView): void {
  if (view.cut?.half || view.shorten || sheet.views.some((v) => v.kind === "detail" && v.from === view.id) || sheet.holeTables?.some((t) => t.view === view.id)) refuse("bendBlocked");
}

/** Refuses what a section with a bend does not take: a detail of it, breaks. */
export function needsStraight(view: DrawingView): void {
  if (isBent(view)) refuse("notWithBend");
}

const holdsParam = optional(array(object({ leg, to: anchorParam }), { description: "Pieces that follow a corner, an edge or a face, so the cut stays in the middle of a hole." }));

/** A new section or detail leaves out what every view of the sheet leaves out. */
export const leftOutLines = (sheet: DrawingSheet): DrawingLines[] => leftOutRefs(sheet).map((at) => ({ kind: "body", at }));

export function editOne(ctx: CommandContext, drawingId: string, view: string, change: (v: DrawingView) => DrawingView | DrawingRefusal) {
  const result = editDrawing(ctx.store, drawingId, (d) => {
    const sheet = sheetOfView(d, view);
    if (isRefusal(sheet)) return sheet;
    const found = findView(sheet, view);
    const next = isRefusal(found) ? found : change(found);
    return isRefusal(next) ? next : withSheet(d, replaceView(sheet, next));
  });
  return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
}

export function add(ctx: CommandContext, drawingId: string, sheet: DrawingSheet, view: DrawingView) {
  const result = editDrawing(ctx.store, drawingId, (d) => withSheet(d, { ...sheet, views: [...sheet.views, view] }));
  return result.ok ? { drawing: result.drawing, view: view.id } : answer(result.refusal);
}

/** The view a section or a detail was taken from, and how it looks at the model. */
export function motherIn(sheet: DrawingSheet, view: DrawingView): { mother: DrawingView; basis: ViewBasis } {
  const mother = check(findView(sheet, view.from ?? ""));
  return { mother, basis: basisOfView(mother, sheet.views) ?? answer({ reason: "not_from_here", view: mother.id }) };
}

/**
 * How much of a view the button takes out: so much that it fits at the scale the sheet gets without it, or else at the next larger one. A view that fits already loses a
 * third of its length.
 */
async function suggested(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: DrawingView): Promise<DrawingShorten> {
  const { shorten: _shorten, ...whole } = view;
  const { frame, input } = await pictured(ctx, drawing, replaceView(sheet, whole), whole);
  // A view with a scale of its own keeps it, whatever the sheet does.
  const now = frame.factor, { box, whole: lines } = frame;
  const { views: room } = roomOf(sheet.paper, sheet.landscape, 0, sheet.notes.length, { size: sheet.size, title: sheet.title, revisions: drawing.revisions });
  const drawn = drawnIn(whole, input.answers.bodies);
  const lying = box.maxU - box.minU >= box.maxV - box.minV;
  const free = (lying ? room.width : room.height) - 2 * VIEW_MARGIN - 2 * rowOffset(1);
  const length = lying ? box.maxU - box.minU : box.maxV - box.minV;
  const larger = SCALES.map(factorOf).filter((f) => f > now + 1e-9).at(-1);
  const attempts: [number, number][] = [...(sheet.scale || whole.scale || larger === undefined || length * larger <= free ? [] : [[larger, free] as [number, number]]), ...(length * now > free ? [[now, free] as [number, number]] : []), [now, (length * now * 2) / 3]];
  for (const [factor, place] of attempts) {
    const found = lines && suggestShorten(lines, box, factor, place, drawn);
    if (found) return found;
  }
  return answer({ reason: "nothing_to_shorten" });
}

/** Refuses breaks that would leave nothing out: at the scale the sheet has with them, which is not always the one it has now. */
export async function needsEffect(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: DrawingView, shorten: DrawingShorten): Promise<void> {
  const broken = { ...view, shorten };
  const { frame } = await pictured(ctx, drawing, replaceView(sheet, broken), broken);
  const issue = breakIssue(shorten, frame.box, frame.factor);
  if (issue === "overlap") refuse("breaksOverlap");
  if (issue) answer({ reason: "nothing_to_shorten" });
}

/** The ways of a body from what the drawing shows, for a reference given on a sheet that shows a part of it. */
function placesInDrawing(doc: HalfCubeDocument, drawing: Drawing, ref: DrawingBodyRef): DrawingBodyRef[] {
  const { target } = drawing;
  if (target.kind === "body") return target.body === ref.body ? [{ body: ref.body }] : [];
  const way = ref.path ?? [];
  return bodyPlaces(doc, target.component)
    .filter((p) => p.body.id === ref.body && p.path.length >= way.length && way.every((step, i) => step === p.path[p.path.length - way.length + i]))
    .map((p) => ({ body: ref.body, ...(p.path.length ? { path: [...p.path] } : {}) }));
}

const refKey = (r: DrawingBodyRef): string => `${(r.path ?? []).join("/")}|${r.body}`;

export function defineDrawingViewCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.view.section",
    title: "commands.drawing.view.section",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      points: array(viewPoint, { minItems: 2, maxItems: 2 * MAX_DRAWING_CUT_LEGS, description: "The cutting line, point by point. The first two give its direction; each further one goes on along it or steps across it. With bend: exactly three." }),
      bend: optional(boolean({ description: "The line turns off at the second point and runs on through the third one, in any direction. The section shows both parts beside each other in their true length." })),
      bendHold: optional(anchorParam),
      toHold: optional(anchorParam),
      flip: optional(boolean({ description: "Look to the right of the line instead of to the left." })),
      holds: holdsParam,
      half: optional(boolean({ description: "Cut only as far as the middle of the part; the left or upper half of the picture shows it from outside. Needs a line without steps." })),
      place: optional(point),
      letter: letterParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const mother = check(findView(sheet, p.view));
      if (!takesSections(mother.kind) || !isPlainView(mother)) return answer({ reason: "not_from_here", view: p.view });
      const before = ctx.store.getSnapshot();
      const { frame } = await pictured(ctx, drawing, sheet, mother);
      if (p.half && p.bend) return refuse("bendBlocked");
      if (!p.bend && (p.bendHold || p.toHold)) return failParams([{ path: p.bendHold ? "bendHold" : "toHold", message: "Only a line with a bend has this.", code: "fields" }]);
      const line = lineThrough(p.points, frame.box, p.bend);
      if (p.half && line.legs.length !== 1) return refuse("halfOneLeg");
      let cut: DrawingCut = p.flip ? { ...line, flip: true } : line;
      for (const { leg: index, to } of p.holds ?? []) cut = await heldLeg(ctx, drawing, sheet, frame.basis, cut, index, to);
      if (p.bendHold) cut = await heldBend(ctx, drawing, sheet, frame.basis, cut, "hold", p.bendHold);
      if (p.toHold) cut = await heldBend(ctx, drawing, sheet, frame.basis, cut, "toHold", p.toHold);
      if (p.half) cut = halfToMiddle(mother.kind, cut, frame.box);
      unchanged(ctx.store, before);
      const given = p.letter ?? nextLetter("section", sheet.views);
      if (!given) return answer({ reason: "no_letter" });
      return add(ctx, p.id, sheet, { id: ctx.store.newId("z"), kind: "section", from: mother.id, letter: given, cut, ...(p.place ? { place: p.place } : {}), shown: [], omitted: leftOutLines(sheet), sight: [] });
    },
  });

  registry.define({
    id: "drawing.view.editSection",
    title: "commands.drawing.view.editSection",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      points: optional(array(viewPoint, { minItems: 2, maxItems: 2 * MAX_DRAWING_CUT_LEGS, description: "Draws the whole line anew." })),
      bend: optional(boolean({ description: "With points: the line turns off at the second of exactly three. Default: as the section is now, when three points are given. false without points: the part behind the bend goes, and the dimensions in it." })),
      turn: optional(
        object(
          {
            at: optional(number({ description: "Where it turns off, along the line from the origin of the picture, in mm of the model. It follows nothing any more." })),
            to: optional(viewPoint),
            end: optional(nullable(number({ min: 0.001, description: "How far the drawn line runs on behind the bend, in mm of the model; null: a little beyond the part." }))),
            hold: optional(nullable(anchorParam, { description: "What the bend follows; null: nothing." })),
            toHold: optional(nullable(anchorParam, { description: "What the point behind the bend follows; null: nothing." })),
          },
          { description: "Changes the bend the line has." },
        ),
      ),
      move: optional(object({ leg, at: mm }, { description: "Puts one piece to another distance across the line. It follows nothing any more." })),
      steps: optional(array(mm, { maxItems: MAX_DRAWING_CUT_LEGS - 1, description: "Where the pieces before the last one end, along the line." })),
      start: optional(nullable(mm, { description: "Where the drawn line begins; null: a little outside of the part." })),
      end: optional(nullable(mm)),
      flip: optional(boolean({ description: "Look to the right of the line (true) or to the left." })),
      holds: holdsParam,
      free: optional(array(leg, { description: "Pieces that follow nothing any more." })),
      letter: letterParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = check(findView(sheet, p.view));
      if (view.kind !== "section" || !view.cut) return answer({ reason: "not_from_here", view: p.view });
      const { mother, basis } = motherIn(sheet, view);
      const before = ctx.store.getSnapshot();
      let cut = view.cut;
      const bent = p.points ? (p.bend ?? (isBent(view) && p.points.length === 3)) : isBent(view) && p.bend !== false;
      if (p.bend && !p.points && !isBent(view)) return failParams([{ path: "points", message: "A bend needs its three points.", code: "required" }]);
      if (p.turn && !bent) return failParams([{ path: "turn", message: "The line has no bend.", code: "fields" }]);
      if (p.end && bent) return failParams([{ path: "end", message: "Behind a bend the line has an end of its own (turn.end).", code: "fields" }]);
      if (bent && !isBent(view)) takesBend(sheet, view);
      // A piece that hangs on something else from now on, or on nothing, stays where it is seen, and so does the axis of a line drawn anew: neither may still lie where it
      // was stored.
      const rehung = new Set([...(p.free ?? []), ...(p.holds ?? []).map((h) => h.leg)]);
      const { turn } = p;
      const asks = p.points ? cut.half?.hold : cut.legs.some((l, i) => l.hold && rehung.has(i)) || (turn && (cut.bend?.hold || cut.bend?.toHold));
      const seen = asks ? followCut(cut, basis, await answersTo(ctx, drawing, sheet, anchorsOfView(view))).cut : cut;
      if (p.points) {
        const { frame } = await pictured(ctx, drawing, sheet, mother);
        const line = lineThrough(p.points, frame.box, bent);
        // The axis a half section ends at stays where it is as long as the line runs the same way.
        const { half } = cut, runsAlike = line.along.u * cut.along.u + line.along.v * cut.along.v > 1 - 1e-9;
        cut = { ...line, ...(cut.flip ? { flip: true } : {}), ...(half && runsAlike && line.legs.length === 1 && !seamIssue({ ...line, half: seen.half! }, frame.box) ? { half } : {}) };
      }
      if (!bent) cut = withField(cut, "bend", undefined);
      const dropped = new Set([...(p.free ?? []), ...(p.move ? [p.move.leg] : [])]);
      if ([...dropped].some((i) => i >= cut.legs.length)) return failParams([{ path: "move.leg", message: "The line has no such piece.", code: "leg" }]);
      if (p.steps && p.steps.length !== cut.legs.length - 1) return failParams([{ path: "steps", message: `The line has ${cut.legs.length - 1} steps.`, code: "count" }]);
      cut = {
        ...cut,
        legs: cut.legs.map((l, i) => {
          const { hold, ...own } = l;
          return {
            ...own,
            ...(hold && rehung.has(i) ? { at: seen.legs[i]!.at } : {}),
            ...(p.move?.leg === i ? { at: p.move.at } : {}),
            ...(p.steps && i < p.steps.length ? { to: p.steps[i]! } : {}),
            ...(hold && !dropped.has(i) ? { hold } : {}),
          };
        }),
      };
      if (p.flip !== undefined) cut = withField(cut, "flip", p.flip ? true : undefined);
      if (p.start !== undefined) cut = withField(cut, "start", p.start ?? undefined);
      if (p.end !== undefined) cut = withField(cut, "end", p.end ?? undefined);
      for (const { leg: index, to } of p.holds ?? []) cut = await heldLeg(ctx, drawing, sheet, basis, cut, index, to);
      if (turn && cut.bend) {
        // What is not changed stays where it is seen.
        const { hold, toHold, ...own } = cut.bend, now = p.points ? cut.bend : (seen.bend ?? cut.bend);
        const bend: DrawingBend = {
          ...own,
          at: turn.at ?? (turn.hold === undefined ? own.at : now.at),
          to: turn.to ?? (turn.toHold === undefined ? own.to : now.to),
          ...(hold && turn.at === undefined && turn.hold === undefined ? { hold } : {}),
          ...(toHold && !turn.to && turn.toHold === undefined ? { toHold } : {}),
        };
        cut = needsBend({ ...cut, bend: turn.end === undefined ? bend : withField(bend, "end", turn.end ?? undefined) });
        if (turn.hold) cut = await heldBend(ctx, drawing, sheet, basis, cut, "hold", turn.hold);
        if (turn.toHold) cut = await heldBend(ctx, drawing, sheet, basis, cut, "toHold", turn.toHold);
      }
      if (cut.bend) {
        needsBend(cut);
        // Also where its references have moved it to since it was stored.
        const now = needsBend(followCut(cut, basis, await answersTo(ctx, drawing, sheet, anchorsOfView({ ...view, cut }))).cut);
        if (turn || p.move) {
          const { box } = (await pictured(ctx, drawing, sheet, mother)).frame;
          // As for a line drawn anew. One that has left the part already, because that has changed, is brought back piece by piece.
          if (!crossesBent(now, box) && (p.points || (seen.bend && crossesBent(seen, box)))) return answer({ reason: "bad_line" });
        }
      }
      unchanged(ctx.store, before);
      const next = { ...view, cut, ...(p.letter ? { letter: p.letter } : {}) };
      // Without a bend there is no second part any more that a dimension could belong to.
      const gone = isBent(view) && !cut.bend ? sheet.dimensions.filter((d) => d.view === view.id && d.arm === "second").map((d) => d.id) : [];
      return {
        ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...replaceView(sheet, next), dimensions: gone.length ? sheet.dimensions.filter((x) => !gone.includes(x.id)) : sheet.dimensions }))),
        ...(gone.length ? { removedDimensions: gone.length } : {}),
      };
    },
  });

  registry.define({
    id: "drawing.view.detail",
    title: "commands.drawing.view.detail",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      centre: viewPoint,
      radius: number({ min: 0.001, description: "Of the circle, in mm of the model." }),
      hold: optional(anchorParam),
      scale: optional(scaleParam),
      place: optional(point),
      letter: letterParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const mother = check(findView(sheet, p.view));
      needsStraight(mother);
      const basis = mother.kind === "detail" ? null : basisOfView(mother, sheet.views);
      if (!basis) return answer({ reason: "not_from_here", view: p.view });
      const before = ctx.store.getSnapshot();
      const hold = p.hold ? (await holdAt(ctx, drawing, sheet, basis, p.hold, p.centre)).hold : undefined;
      const scale = p.scale ?? detailScale(await scaleOf(ctx, drawing, sheet));
      unchanged(ctx.store, before);
      const given = p.letter ?? nextLetter("detail", sheet.views);
      if (!given) return answer({ reason: "no_letter" });
      return add(ctx, p.id, sheet, {
        id: ctx.store.newId("z"),
        kind: "detail",
        from: mother.id,
        letter: given,
        circle: { ...p.centre, radius: p.radius, ...(hold ? { hold } : {}) },
        scale,
        ...(p.place ? { place: p.place } : {}),
        ...(mother.hidden ? { hidden: true } : {}),
        shown: [],
        omitted: leftOutLines(sheet),
        sight: [],
      });
    },
  });

  registry.define({
    id: "drawing.view.editDetail",
    title: "commands.drawing.view.editDetail",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      centre: optional(viewPoint),
      radius: optional(number({ min: 0.001, description: "In mm of the model." })),
      hold: optional(nullable(anchorParam, { description: "What the circle follows; null: nothing. A new centre alone lets go of it." })),
      scale: optional(scaleParam),
      letter: letterParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = check(findView(sheet, p.view));
      if (view.kind !== "detail" || !view.circle) return answer({ reason: "not_from_here", view: p.view });
      const { basis } = motherIn(sheet, view);
      const before = ctx.store.getSnapshot();
      // A circle that hangs on something else from now on, or on nothing, stays where it is seen, which is not always where it was stored.
      const seen = view.circle.hold && p.hold !== undefined && !p.centre ? followCircle(view.circle, basis, (await answersTo(ctx, drawing, sheet, [view.circle.hold.anchor]))[0]).circle : view.circle;
      const { hold: old, ...last } = seen;
      const circle = { ...last, ...(p.centre ?? {}), ...(p.radius === undefined ? {} : { radius: p.radius }) };
      const kept = p.hold === undefined && !p.centre ? old : p.hold ? (await holdAt(ctx, drawing, sheet, basis, p.hold, circle)).hold : undefined;
      unchanged(ctx.store, before);
      return editOne(ctx, p.id, p.view, (v) => ({ ...v, circle: { ...circle, ...(kept ? { hold: kept } : {}) }, ...(p.scale ? { scale: p.scale } : {}), ...(p.letter ? { letter: p.letter } : {}) }));
    },
  });

  registry.define({
    id: "drawing.view.shorten",
    title: "commands.drawing.view.shorten",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      keep: optional(
        nullable(object({ axis: oneOf(DIRECTIONS), low: number({ min: 0.001 }), high: number({ min: 0.001 }) }, { description: "How many mm of the model stay at the left or lower and at the right or upper end." }), {
          description: "null: show the whole view. Absent: a suggestion that leaves out only what looks the same everywhere.",
        }),
      ),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = check(findView(sheet, p.view));
      if (view.kind === "pictorial" || view.kind === "detail") return answer({ reason: "not_from_here", view: p.view });
      if (p.keep !== null) needsStraight(view);
      const before = ctx.store.getSnapshot();
      if (view.brokenOut && p.keep !== null) return refuse("notWithBreaks");
      const shorten = p.keep === undefined ? await suggested(ctx, drawing, sheet, view) : (p.keep ?? undefined);
      if (p.keep) await needsEffect(ctx, drawing, sheet, view, p.keep);
      unchanged(ctx.store, before);
      return { ...editOne(ctx, p.id, p.view, (v) => withField(v, "shorten", shorten)), ...(shorten ? { shorten } : {}) };
    },
  });

  registry.define({
    id: "drawing.whole",
    title: "commands.drawing.whole",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      body: bodyRef,
      whole: boolean({ description: "true: no section of this drawing cuts the body. false: it is cut like the others." }),
      same: optional(boolean({ description: "Every body with the same number in the parts list, at all its places." })),
    }),
    run: (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      const result = editDrawing(ctx.store, p.id, (d) => {
        const sheet = findSheet(d, p.sheet);
        if (isRefusal(sheet)) return sheet;
        const row = p.same ? d.parts?.find((part) => part.bodies.includes(p.body.body)) : undefined;
        const refs = row ? row.bodies.flatMap((body) => placesInDrawing(doc, d, { body })) : placesInDrawing(doc, d, refOf(p.body));
        if (refs.length === 0) return { reason: "not_found", kind: "body", id: p.body.body };
        const keys = new Set(refs.map(refKey));
        const others = (d.whole ?? []).filter((r) => !keys.has(refKey(r)));
        const next = p.whole ? [...others, ...refs] : others;
        // Nothing is written anew when nothing is different: the order of the list says nothing.
        const same = new Set(next.map(refKey)).size === (d.whole?.length ?? 0) && next.every((r) => d.whole?.some((o) => refKey(o) === refKey(r)));
        return same ? d : withField(d, "whole", next.length ? next : undefined);
      });
      return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
    },
  });
}

/** Whether a line cuts anything of what the view shows: one of its pieces lies between the edges of the outline. */
function crossesBox(cut: DrawingCut, box: { minU: number; minV: number; maxU: number; maxV: number }): boolean {
  const across = acrossOf(cut);
  const reach = [box.minU, box.maxU].flatMap((u) => [box.minV, box.maxV].map((v) => u * across.u + v * across.v));
  const low = Math.min(...reach), high = Math.max(...reach);
  return cut.legs.some((l) => l.at > low && l.at < high);
}
