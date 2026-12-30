// The commands for views that show more than a side of the part: an auxiliary view that looks straight at a face, a section that reaches only to the axis, places where a
// view is broken out, an exploded view, and several breaks in a long one. All of them change the picture alone, never the model. Each call is one undo step; whatever has
// to be measured is measured first, and when that fails or is cancelled nothing is made.
import { anchorsOfView, isPlainView } from "../document/drawings.ts";
import type { Drawing, DrawingAnchor, DrawingBodyRef, DrawingBrokenOut, DrawingExplode, DrawingHalf, DrawingHold, DrawingSheet, DrawingView, DrawingViewPoint, HalfCubeDocument } from "../document/types.ts";
import { MAX_DRAWING_BROKEN_OUTS, MAX_DRAWING_STRETCHES, type DrawingAnchorResult } from "../engine/generated/protocol.ts";
import { followFacing, sideShowing } from "../drawing/auxiliary.ts";
import { brokenOutIssues, depthOn, followBrokenOuts, outlineOf, outlinesMeet, sightReach } from "../drawing/broken-out.ts";
import { nextLetter } from "../drawing/detail.ts";
import { axisOn, middleAxis, seamIssue, usualKeep } from "../drawing/half.ts";
import { factorOf } from "../drawing/paper.ts";
import { followCut, holdOffset } from "../drawing/section.ts";
import { DrawingUnavailable } from "../drawing/service.ts";
import { leftOutRefs } from "../drawing/shown.ts";
import { basisOfView } from "../drawing/view-basis.ts";
import type { ViewBasis } from "../drawing/viewspace.ts";
import { editDrawing, findSheet, findView, sheetOfView, withSheet } from "../model/drawing-edit.ts";
import {
  DIRECTIONS,
  anchorParam,
  answer,
  bodyRef,
  check,
  done,
  drawingOf,
  id,
  linesWithPaths,
  measureTarget,
  point,
  refOf,
  refuse,
  serviceOf,
  sheetId,
  shownTarget,
  toAnchor,
  unavailable,
  unchanged,
  viewId,
  withField,
  withPaths,
  type AnchorInput,
} from "./builtin-drawing-common.ts";
import { add, answersTo, editOne, leftOutLines, letterParam, mm, motherIn, needsEffect, needsStraight, pictured, scaleOf, scaleParam, viewPoint } from "./builtin-drawing-views.ts";
import { needsNoOpenSketch } from "./common.ts";
import { renumbered } from "./drawing-numbers.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

type StraightView = DrawingView & { kind: Exclude<Parameters<typeof sightReach>[0], "pictorial"> };
/** One of the six sides, which alone can be broken out or have an auxiliary view. */
const straight = (view: DrawingView): StraightView => (isPlainView(view) && view.kind !== "pictorial" ? (view as StraightView) : answer({ reason: "not_from_here", view: view.id }));

const basisIn = (sheet: DrawingSheet, view: DrawingView): ViewBasis => basisOfView(view, sheet.views) ?? answer({ reason: "not_from_here", view: view.id });

/** The broken-out places of a view where they lie now: what is drawn new is drawn beside these and not beside where they were once stored. */
const brokenOutsNow = async (ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: DrawingView, basis: ViewBasis): Promise<DrawingBrokenOut[]> =>
  followBrokenOuts(view.brokenOut ?? [], basis, await answersTo(ctx, drawing, sheet, anchorsOfView(view))).map((f) => f.brokenOut);

/** A reference with the way to its body, and what the engine says to it now; refuses one that is not there. */
async function placeNow(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, reference: AnchorInput | DrawingAnchor, path: string): Promise<{ anchor: DrawingAnchor; result: Extract<DrawingAnchorResult, { state: "ok" }> }> {
  const anchor = withPaths(toAnchor(reference, path), ctx.store.getSnapshot(), drawing, sheet);
  const [result] = await answersTo(ctx, drawing, sheet, [anchor]);
  return result?.state === "ok" ? { anchor, result } : fail("refused", "What was clicked is not there.", { reason: "drawing", drawing: result?.state === "notBuilt" ? "notBuilt" : "lost" });
}

/** Bodies with the way to the place each of them means. */
const placedRefs = (refs: readonly DrawingBodyRef[], doc: HalfCubeDocument, drawing: Drawing, sheet: DrawingSheet): DrawingBodyRef[] =>
  linesWithPaths(refs.map((at) => ({ kind: "body" as const, at })), doc, drawing, sheet).map(({ at }) => at);

const index = number({ integer: true, min: 0, max: MAX_DRAWING_BROKEN_OUTS - 1, description: "Which broken-out place of the view, from 0." });
const outlineParam = array(viewPoint, { minItems: 3, maxItems: 20_000, description: "The drawn line or the points put down, in the picture of the view. It is stored with as few corners as the paper allows; the last one joins the first." });
const depthParam = optional(mm);
const depthTo = optional(anchorParam);

/** The outline as it is stored. */
async function storedOutline(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, drawn: readonly DrawingViewPoint[]): Promise<DrawingViewPoint[]> {
  const found = outlineOf(drawn, factorOf(await scaleOf(ctx, drawing, sheet)));
  return "issue" in found ? refuse(found.issue === "crosses" ? "outlineCrosses" : "outlineFlat") : found.outline;
}

async function holdOutline(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, basis: ViewBasis, outline: readonly DrawingViewPoint[], reference: AnchorInput | DrawingAnchor): Promise<DrawingHold> {
  const { anchor, result } = await placeNow(ctx, drawing, sheet, reference, "hold");
  const offset = holdOffset(basis, result.shape, outline[0]!);
  return offset ? { anchor, ...offset } : fail("refused", "The reference has no place in this view.", { reason: "drawing", drawing: "noSize" });
}

/** How deep a clicked reference lies in the view. */
async function depthAt(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, basis: ViewBasis, reference: AnchorInput): Promise<Pick<DrawingBrokenOut, "depth" | "depthHold">> {
  const { anchor, result } = await placeNow(ctx, drawing, sheet, reference, "depthTo");
  const depth = depthOn(basis, result.shape);
  return depth === null ? refuse("noDepthHere") : { depth, depthHold: anchor };
}

/** From where to where the shown bodies reach along the sight of a view. */
async function reachIn(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: StraightView): Promise<[number, number]> {
  const service = serviceOf(ctx), { entries, low, high } = await measureTarget(service, await shownTarget(service, drawing, sheet), leftOutRefs(sheet));
  return entries.length ? sightReach(view.kind, low, high) : answer({ reason: "nothing_to_draw" });
}

/** Refuses a place that meets another one or lies where nothing is. `list`: as they lie now. Others that have come to meet each other are not at fault here. */
function brokenOutFits(list: readonly DrawingBrokenOut[], at: number, reach: readonly [number, number]): void {
  const own = list[at]!;
  if (brokenOutIssues([own], reach).length > 0) refuse("noDepth");
  if (list.some((other, i) => i !== at && outlinesMeet(other.outline, own.outline))) refuse("brokenOutOverlap");
}

const explodeParams = {
  amount: optional(number({ min: 0, max: 1, description: "How far: 0 together, 1 all the way. Default: 1." })),
  guides: optional(boolean({ description: "Thin lines show the ways of the parts. Default: true." })),
};

/** Refuses to move parts apart where there is only one. */
export async function needsParts(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, explode: DrawingExplode): Promise<void> {
  const service = serviceOf(ctx);
  try {
    // At 0 every part lies where it belongs, which says nothing about whether it could move.
    const { moved } = await service.measureExploded(await service.targetOf(drawing, sheet), leftOutRefs(sheet), { ...explode, amount: 1 });
    if (!moved) refuse("nothingToExplode");
  } catch (error) {
    unavailable(error);
  }
}

/** Whether something of the sheet has no room at its scale. A sheet that cannot be calculated says itself what is wrong. */
async function hasNoRoom(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, signal: AbortSignal): Promise<boolean> {
  try {
    const { pages } = await serviceOf(ctx).sheetAhead(withSheet(drawing, sheet), sheet, signal);
    return pages[0]!.warnings.some((w) => w.kind === "doesNotFit" || w.kind === "balloonsCrowded");
  } catch (error) {
    if (error instanceof DrawingUnavailable && !signal.aborted) return false;
    throw error;
  }
}

export const newExplode = (p: { amount?: number | undefined; guides?: boolean | undefined }): DrawingExplode => ({ amount: p.amount ?? 1, ...(p.guides === false ? {} : { guides: true }) });

export function defineDrawingSpecialViewCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.view.addAuxiliary",
    title: "commands.drawing.view.addAuxiliary",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      at: bodyRef,
      face: string({ minLength: 1, description: "The flat face the new view looks straight at (BodyFace.name). The view follows it." }),
      place: optional(point),
      scale: optional(scaleParam),
      letter: letterParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const mother = straight(check(findView(sheet, p.view)));
      const before = ctx.store.getSnapshot();
      const { anchor, result } = await placeNow(ctx, drawing, sheet, { kind: "face", at: refOf(p.at), face: p.face }, "face");
      const face = anchor as Extract<DrawingAnchor, { kind: "face" }>;
      const { facing, state } = followFacing({ face, last: { x: 0, y: 0, z: 1 } }, result);
      if (state !== "ok") return refuse("notFlatFace");
      const side = sideShowing(facing.last);
      if (side) return refuse("sideShowsIt", { side });
      unchanged(ctx.store, before);
      const letter = p.letter ?? nextLetter("section", sheet.views);
      if (!letter) return answer({ reason: "no_letter" });
      return add(ctx, p.id, sheet, {
        id: ctx.store.newId("z"),
        kind: "auxiliary",
        from: mother.id,
        letter,
        facing,
        ...(p.scale ? { scale: p.scale } : {}),
        ...(p.place ? { place: p.place } : {}),
        ...(mother.hidden ? { hidden: true } : {}),
        shown: [],
        omitted: leftOutLines(sheet),
        sight: [],
      });
    },
  });

  registry.define({
    id: "drawing.view.setHalf",
    title: "commands.drawing.view.setHalf",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      half: nullable(
        object({
          to: optional(anchorParam),
          at: optional(number({ description: "Where the axis lies along the line, in mm of the model, instead of to." })),
          keep: optional(oneOf(["before", "after"] as const, { description: "Which side of the axis is not cut, in the direction the line runs. Default: the left or upper one in the picture." })),
        }),
        { description: "The section reaches only to the axis: to a round edge or face, or without one to the middle of the part. null: everything is cut." },
      ),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = check(findView(sheet, p.view));
      if (view.kind !== "section" || !view.cut) return answer({ reason: "not_from_here", view: p.view });
      const { cut } = view;
      const { mother, basis } = motherIn(sheet, view);
      const before = ctx.store.getSnapshot();
      let half: DrawingHalf | undefined;
      if (p.half) {
        needsStraight(view);
        if (cut.legs.length !== 1) return refuse("halfOneLeg");
        const { frame } = await pictured(ctx, drawing, sheet, mother);
        let axis: Pick<DrawingHalf, "at" | "hold">;
        if (p.half.to) {
          const { anchor, result } = await placeNow(ctx, drawing, sheet, p.half.to, "half.to");
          axis = axisOn(basis, cut, result.shape, anchor) ?? refuse("halfNoAxis");
        } else if (p.half.at !== undefined) axis = { at: p.half.at };
        else axis = cut.half ? { at: cut.half.at, ...(cut.half.hold ? { hold: cut.half.hold } : {}) } : { at: middleAxis(cut, frame.box) };
        half = { ...axis, keep: p.half.keep ?? cut.half?.keep ?? (isPlainView(mother) ? usualKeep(mother.kind, cut, axis) : "before") };
        let now: DrawingHalf | undefined = half;
        // An axis that stays the one it was may have moved with the part since it was stored.
        if (!p.half.to && half.hold) ({ half: now } = followCut({ ...cut, legs: [], half }, basis, await answersTo(ctx, drawing, sheet, [half.hold.anchor])).cut);
        if (seamIssue({ ...cut, half: now! }, frame.box)) return refuse("halfOutside");
      }
      unchanged(ctx.store, before);
      return editOne(ctx, p.id, p.view, (v) => ({ ...v, cut: withField(v.cut!, "half", half) }));
    },
  });

  registry.define({
    id: "drawing.view.addBrokenOut",
    title: "commands.drawing.view.addBrokenOut",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, outline: outlineParam, depth: depthParam, depthTo, hold: optional(anchorParam) }),
    run: async (ctx, p) => {
      if (p.depth !== undefined && p.depthTo) return failParams([{ path: "depth", message: "Give a depth or depthTo, not both.", code: "fields" }]);
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = straight(check(findView(sheet, p.view))), basis = basisIn(sheet, view);
      if (view.shorten) return refuse("notWithBreaks");
      const others = view.brokenOut ?? [];
      if (others.length >= MAX_DRAWING_BROKEN_OUTS) return answer({ reason: "too_many", what: "brokenOuts", limit: MAX_DRAWING_BROKEN_OUTS });
      const before = ctx.store.getSnapshot();
      const outline = await storedOutline(ctx, drawing, sheet, p.outline);
      const reach = await reachIn(ctx, drawing, sheet, view);
      // Without a word about the depth down to the middle, where the axis of a turned part lies.
      const bottom = p.depthTo ? await depthAt(ctx, drawing, sheet, basis, p.depthTo) : { depth: p.depth ?? (reach[0] + reach[1]) / 2 };
      const made: DrawingBrokenOut = { outline, ...(p.hold ? { hold: await holdOutline(ctx, drawing, sheet, basis, outline, p.hold) } : {}), ...bottom };
      brokenOutFits([...(await brokenOutsNow(ctx, drawing, sheet, view, basis)), made], others.length, reach);
      unchanged(ctx.store, before);
      return { ...editOne(ctx, p.id, p.view, (v) => ({ ...v, brokenOut: [...others, made] })), index: others.length };
    },
  });

  registry.define({
    id: "drawing.view.editBrokenOut",
    title: "commands.drawing.view.editBrokenOut",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      index,
      outline: optional(outlineParam),
      depth: depthParam,
      depthTo,
      hold: optional(nullable(anchorParam, { description: "What the outline follows; null: nothing." })),
    }),
    run: async (ctx, p) => {
      if (p.depth !== undefined && p.depthTo) return failParams([{ path: "depth", message: "Give a depth or depthTo, not both.", code: "fields" }]);
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = straight(check(findView(sheet, p.view))), basis = basisIn(sheet, view);
      const old = view.brokenOut?.[p.index] ?? answer({ reason: "not_from_here", view: p.view });
      const before = ctx.store.getSnapshot();
      const now = await brokenOutsNow(ctx, drawing, sheet, view, basis);
      // An outline that hangs on something else from now on, or on nothing, stays where it is seen.
      const outline = p.outline ? await storedOutline(ctx, drawing, sheet, p.outline) : p.hold === undefined ? old.outline : now[p.index]!.outline;
      const reference = p.hold === undefined ? (p.outline ? old.hold?.anchor : undefined) : (p.hold ?? undefined);
      const hold = reference ? await holdOutline(ctx, drawing, sheet, basis, outline, reference) : p.hold === undefined && !p.outline ? old.hold : undefined;
      const bottom = p.depthTo ? await depthAt(ctx, drawing, sheet, basis, p.depthTo) : p.depth !== undefined ? { depth: p.depth } : { depth: old.depth, ...(old.depthHold ? { depthHold: old.depthHold } : {}) };
      const brokenOut = view.brokenOut!.map((b, i): DrawingBrokenOut => (i === p.index ? { outline, ...(hold ? { hold } : {}), ...bottom } : b));
      const placed: DrawingBrokenOut = { outline: p.outline ? outline : now[p.index]!.outline, depth: p.depth === undefined && !p.depthTo ? now[p.index]!.depth : bottom.depth };
      brokenOutFits(now.map((b, i) => (i === p.index ? placed : b)), p.index, await reachIn(ctx, drawing, sheet, view));
      unchanged(ctx.store, before);
      return editOne(ctx, p.id, p.view, (v) => ({ ...v, brokenOut }));
    },
  });

  registry.define({
    id: "drawing.view.removeBrokenOut",
    title: "commands.drawing.view.removeBrokenOut",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, index }),
    run: (ctx, p) =>
      editOne(ctx, p.id, p.view, (v) => {
        if (!v.brokenOut?.[p.index]) return { reason: "not_from_here", view: v.id };
        const left = v.brokenOut.filter((_, i) => i !== p.index);
        return withField(v, "brokenOut", left.length ? left : undefined);
      }),
  });

  registry.define({
    id: "drawing.view.addExploded",
    title: "commands.drawing.view.addExploded",
    available: needsNoOpenSketch,
    params: object({ id, sheet: sheetId, ...explodeParams, scale: optional(scaleParam), place: optional(point) }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(findSheet(drawing, p.sheet));
      if (sheet.list) return answer({ reason: "not_on_list" });
      const before = ctx.store.getSnapshot(), explode = newExplode(p);
      await needsParts(ctx, drawing, sheet, explode);
      unchanged(ctx.store, before);
      return add(ctx, p.id, sheet, { id: ctx.store.newId("z"), kind: "pictorial", explode, ...(p.scale ? { scale: p.scale } : {}), ...(p.place ? { place: p.place } : {}), shown: [], omitted: leftOutLines(sheet), sight: [] });
    },
  });

  registry.define({
    id: "drawing.view.setExplode",
    title: "commands.drawing.view.setExplode",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      explode: nullable(
        object({ ...explodeParams, noGuide: optional(array(bodyRef, { description: "The bodies without such a line. Replaces the list." })) }),
        { description: "What is not given stays as it is. null: the parts lie where they belong." },
      ),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = check(findView(sheet, p.view));
      if (view.kind !== "pictorial") return answer({ reason: "not_from_here", view: p.view });
      const before = ctx.store.getSnapshot();
      let explode: DrawingExplode | undefined;
      if (p.explode) {
        const old = view.explode, guides = p.explode.guides ?? (old ? old.guides === true : true);
        const noGuide = p.explode.noGuide ? placedRefs(p.explode.noGuide.map(refOf), before, drawing, sheet) : old?.noGuide;
        explode = { amount: p.explode.amount ?? old?.amount ?? 1, ...(guides ? { guides: true } : {}), ...(noGuide?.length ? { noGuide } : {}) };
        if (!old) await needsParts(ctx, drawing, sheet, explode);
      }
      unchanged(ctx.store, before);
      if (view.explode?.amount === explode?.amount) return editOne(ctx, p.id, p.view, (v) => withField(v, "explode", explode));
      // The parts stand somewhere else now. The sheet finds its scale by itself, unless the user gave it one or other views stand beside this one.
      const moved: DrawingSheet = { ...sheet, views: sheet.views.map((v) => (v.id === view.id ? withField(v, "explode", explode) : v)) };
      const { next, tight } = await serviceOf(ctx)
        .making(async (signal) => {
          const next = await renumbered(ctx, drawing, moved, view.id, signal);
          return { next, tight: moved.views.length > 1 && (await hasNoRoom(ctx, drawing, next, signal)) };
        })
        .catch(unavailable);
      unchanged(ctx.store, before);
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, next))), ...(tight ? { scaleKept: true } : {}) };
    },
  });

  registry.define({
    id: "drawing.view.setBreaks",
    title: "commands.drawing.view.setBreaks",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      breaks: nullable(
        object({
          axis: oneOf(DIRECTIONS),
          low: number({ min: 0.001, description: "How many mm of the model stay at the left or lower end." }),
          high: number({ min: 0.001, description: "How many stay at the right or upper end." }),
          keep: optional(array(object({ from: mm, to: mm }), { maxItems: MAX_DRAWING_STRETCHES, description: "Pieces in the middle that stay, from the origin of the picture in mm of the model, in any order. There is a break on both sides of each." })),
        }),
        { description: "null: show the whole view." },
      ),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view = check(findView(sheet, p.view));
      if (!p.breaks) return editOne(ctx, p.id, p.view, (v) => withField(v, "shorten", undefined));
      if (view.kind === "pictorial" || view.kind === "detail") return answer({ reason: "not_from_here", view: p.view });
      needsStraight(view);
      if (view.brokenOut) return refuse("notWithBreaks");
      const keep = [...(p.breaks.keep ?? [])].sort((a, b) => a.from - b.from), { axis, low, high } = p.breaks;
      if (keep.some((k, i) => k.to <= k.from || (i > 0 && k.from <= keep[i - 1]!.to))) return refuse("breaksOverlap");
      const before = ctx.store.getSnapshot(), shorten = { axis, low, high, ...(keep.length ? { keep } : {}) };
      await needsEffect(ctx, drawing, sheet, view, shorten);
      unchanged(ctx.store, before);
      return editOne(ctx, p.id, p.view, (v) => ({ ...v, shorten }));
    },
  });
}
