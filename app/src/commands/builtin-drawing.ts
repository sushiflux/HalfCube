// The commands of the technical drawings: make one, rename it, delete it; its way of dimensioning, paper, scale and views; its dimensions; visible edges, grain,
// title block and notes. Each call is one undo step (none when nothing is different) and none changes the model. A drawing is named by its id ("z12"), so are its views
// and dimensions; places on the sheet are in mm of paper. Only the dimension a command names ever moves.
//
// Commands that have to measure (a new drawing, another paper, scale or projection, a new or reattached dimension, accepting a value) wait for the model and ask the
// engine through the drawing service (drawing/service.ts). `was` is written only when a dimension is made or its change is accepted or it is attached anew.
// The projection method belongs to the document: drawing.setProjection lays every drawing out again.
import { componentOf, ROOT_COMPONENT } from "../document/components.ts";
import { drawingsOf, isPlainView, MAX_DRAWINGS, PROJECTION_METHODS, projectionOf, targetOfSheet, type ProjectionMethod } from "../document/drawings.ts";
import { changeDocumentSettings } from "../document/settings.ts";
import type { Drawing, DrawingAnchor, DrawingDimension, DrawingGeneral, DrawingHoleNumbers, DrawingLines, DrawingSheet, DrawingTarget, DrawingTitle, DrawingView, SurfacePicture } from "../document/types.ts";
import { MAX_DRAWING_LOGO_BYTES, MAX_DRAWING_LOGO_PIXELS, MAX_DRAWING_NOTES, MAX_DRAWING_TEXT_CHARS } from "../engine/generated/protocol.ts";
import { ordinateSet } from "../drawing/by-hand/ordinate.ts";
import { makeSheet, type NewSheetOptions } from "../drawing/auto.ts";
import { isLinearPlace } from "../drawing/dimension.ts";
import type { DrawingService, MeasuredTarget } from "../drawing/service.ts";
import { hiddenRefs, leftOutRefs } from "../drawing/shown.ts";
import { roundNoise } from "../drawing/text.ts";
import { printedNumber, sameNumber } from "../drawing/tolerance.ts";
import { CHANGED_FROM_MM } from "../drawing/types.ts";
import {
  addDrawing,
  deleteDrawing,
  drawingNameRefusal,
  editDrawing,
  findDimension,
  findSheet,
  findView,
  freeDrawingName,
  isRefusal,
  ownDimension,
  replaceDimension,
  replaceView,
  sheetOfDimension,
  sheetOfView,
  textRefusal,
  withoutView,
  withSheet,
} from "../model/drawing-edit.ts";
import {
  DIMENSION_KINDS,
  DIRECTIONS,
  ENDS,
  PAPERS,
  VIEW_KINDS,
  WAYS,
  anchorParam,
  answer,
  armField,
  armParam,
  check,
  dimensionId,
  done,
  drawingName,
  drawingOf,
  id,
  lineParam,
  linesWithPaths,
  measureIfPossible,
  measureTarget,
  measuredIn,
  missingField,
  needsDimensionView,
  onPaper,
  newDrawingTitle,
  ownTitle,
  paperOf,
  paperSizeParam,
  partsOfView,
  pictureLimit,
  placeParam,
  point,
  readingsOf,
  refuse,
  renewed,
  serviceOf,
  shownTarget,
  sheetId,
  sheetInput,
  toAnchor,
  toEdgeLines,
  toLine,
  toPlace,
  unchanged,
  valueOf,
  viewId,
  withAlike,
  withField,
  withPaths,
  type AnchorInput,
  type MeasuredReading,
} from "./builtin-drawing-common.ts";
import { angleOf, defineDrawingMeasureCommands, newAngle } from "./builtin-drawing-measure.ts";
import { makeAssemblyDrawing, defineDrawingSheetCommands } from "./builtin-drawing-sheets.ts";
import { defineDrawingByHandCommands } from "./builtin-drawing-by-hand.ts";
import { defineDrawingSketchCommands } from "./builtin-drawing-sketch.ts";
import { defineDrawingCoordinateCommands } from "./builtin-drawing-coordinates.ts";
import { defineDrawingSymbolCommands } from "./builtin-drawing-symbols.ts";
import { defineDrawingDimensionCommands } from "./builtin-drawing-dimensions.ts";
import { defineDrawingSpecialViewCommands } from "./builtin-drawing-special-views.ts";
import { defineDrawingViewCommands, scaleParam } from "./builtin-drawing-views.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { CommandFailure, fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

/**
 * The other places a leader counts ("4x") after its first one was picked again: those of before, and the one it pointed at, that have the size of the new one.
 * So the count is what is measured, and is neither dropped nor kept for features of another size.
 */
async function recounted(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, old: DrawingDimension, next: DrawingDimension): Promise<{ value: number; more: DrawingAnchor[] }> {
  const same = (a: DrawingAnchor, b: DrawingAnchor): boolean => JSON.stringify(a) === JSON.stringify(b);
  const others = [old.a, ...(old.more ?? [])].filter((a) => !same(a, next.a));
  const [first, ...rest] = await readingsOf(service, drawing, sheet, [next, ...others.map((a) => ({ ...next, a }))]);
  const value = valueOf(first!), format = service.formatNow();
  return { value, more: others.filter((_, i) => {
    // A section need not show the others.
    const reading = rest[i]!, size = reading.state === "ok" || reading.state === "changed" ? reading.value : reading.notShown;
    return size !== undefined && sameNumber(value, size, CHANGED_FROM_MM, (n) => printedNumber(next, n, format));
  }) };
}

/**
 * What is accepted of the hole of a diameter whose text is to say more or less from now on: what it says then. A change that was not accepted yet stays one, and what
 * cannot be measured now stays as it is.
 */
async function holeAsSaid(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, next: DrawingDimension): Promise<DrawingHoleNumbers | undefined> {
  try {
    const [reading] = await readingsOf(service, drawing, sheet, [next]);
    return reading!.holeChanged || (reading!.state !== "ok" && reading!.state !== "changed") ? next.wasHole : reading!.hole;
  } catch (error) {
    if (error instanceof CommandFailure) return next.wasHole;
    throw error;
  }
}

/** The sheets the program makes automatic dimensions on: those with views. */
const withViews = (drawing: Drawing): DrawingSheet[] => drawing.sheets.filter((s) => !s.list && s.views.some(isPlainView));

/** What each of the sheets shows, measured, by the id of the sheet; one that cannot be measured now is not in it. */
async function measureSheets(service: DrawingService, drawing: Drawing, sheets: readonly DrawingSheet[]): Promise<Map<string, MeasuredTarget>> {
  const out = new Map<string, MeasuredTarget>();
  for (const sheet of sheets) {
    const measured = await measureIfPossible(service, drawing, sheet);
    if (measured) out.set(sheet.id, measured);
  }
  return out;
}

/**
 * Changes what the automatic dimensions depend on and makes them again: the way on every sheet, paper and scale on one (`only`). Where the model cannot be measured now
 * the change is made all the same and the dimensions stay as they are (`renewed` false); drawing.dimension.renew makes them later. Another way brings every automatic
 * dimension back.
 */
async function changeAndRenew(ctx: CommandContext, drawingId: string, only: string | undefined, change: (drawing: Drawing) => Drawing): Promise<{ drawing: Drawing; changed: boolean; renewed: boolean }> {
  const drawing = drawingOf(ctx, drawingId);
  if (JSON.stringify(change(drawing)) === JSON.stringify(drawing)) return { drawing, changed: false, renewed: false };
  const service = serviceOf(ctx);
  const before = ctx.store.getSnapshot();
  const touched = withViews(drawing).filter((s) => only === undefined || s.id === only);
  const usable = await measureSheets(service, drawing, touched);
  unchanged(ctx.store, before);
  const result = editDrawing(ctx.store, drawingId, (d) => {
    let next = change(d);
    for (const old of touched) {
      const measured = usable.get(old.id);
      if (!measured) continue;
      const laidOut = next.way === d.way ? { sheet: old, projection: projectionOf(before.settings) } : undefined;
      next = withSheet(next, renewed(service, ctx.store, next, next.sheets.find((s) => s.id === old.id)!, measured, laidOut));
    }
    return next;
  });
  return result.ok ? { drawing: result.drawing, changed: result.changed, renewed: usable.size === touched.length } : answer(result.refusal);
}

/** Changes one sheet and makes its automatic dimensions again. */
function changeSheet(ctx: CommandContext, drawingId: string, id: string | undefined, change: (sheet: DrawingSheet) => DrawingSheet) {
  const { id: sheet } = check(findSheet(drawingOf(ctx, drawingId), id));
  return changeAndRenew(ctx, drawingId, sheet, (d) => withSheet(d, change(check(findSheet(d, sheet)))));
}

/** Sets the projection method of the document and lays every sheet of every drawing out again, all in the undo step of the command. */
async function changeProjection(ctx: CommandContext, projection: ProjectionMethod): Promise<{ changed: boolean; notRenewed: string[] }> {
  const before = ctx.store.getSnapshot();
  const old = projectionOf(before.settings);
  if (old === projection) return { changed: false, notRenewed: [] };
  const service = serviceOf(ctx);
  const drawings = drawingsOf(before);
  const measured = new Map<string, Map<string, MeasuredTarget>>();
  for (const drawing of drawings) measured.set(drawing.id, await measureSheets(service, drawing, withViews(drawing)));
  unchanged(ctx.store, before);
  changeDocumentSettings(ctx.store, { projection });
  for (const [drawingId, found] of measured) {
    if (found.size === 0) continue;
    const result = editDrawing(ctx.store, drawingId, (d) => d.sheets.reduce((next, sheet) => {
      const of = found.get(sheet.id);
      return of ? withSheet(next, renewed(service, ctx.store, next, sheet, of, { sheet, projection: old })) : next;
    }, d));
    if (!result.ok) return answer(result.refusal);
  }
  return { changed: true, notRenewed: drawings.filter((d) => measured.get(d.id)!.size < withViews(d).length).map((d) => d.id) };
}

/** Puts a picture that was taken over (surfacePictures.take) into the title block, or takes the logo away. */
function setLogo(ctx: CommandContext, drawingId: string, sheetId: string | undefined, checksum: string | null): { drawing: Drawing; changed: boolean } {
  check(findSheet(drawingOf(ctx, drawingId), sheetId));
  let logo: SurfacePicture | undefined;
  let release = () => {};
  if (checksum !== null) {
    const pictures = ctx.model.surfacePictures ?? fail("unavailable", "This model takes no pictures.", { reason: "no_pictures" });
    logo = pictures.factsOf(checksum) ?? fail("not_found", `No picture with the checksum "${checksum}" was taken over.`, { id: checksum });
    if (logo.bytes > MAX_DRAWING_LOGO_BYTES || Math.max(logo.width, logo.height) > MAX_DRAWING_LOGO_PIXELS)
      fail("refused", `A logo is at most ${MAX_DRAWING_LOGO_BYTES} bytes long and ${MAX_DRAWING_LOGO_PIXELS} pixels wide and high.`, { reason: "drawing", drawing: "logoTooLarge" });
    release = pictures.hold(checksum);
  }
  try {
    const limit = logo && pictureLimit(ctx, logo);
    if (limit) fail("refused", "The project file would become too large with this logo.", { reason: "drawing", limit });
    // One logo for the whole set of sheets, unless one is named.
    const result = editDrawing(ctx.store, drawingId, (d) => ({ ...d, sheets: d.sheets.map((s) => (sheetId === undefined || s.id === sheetId ? { ...s, title: withField(s.title, "logo", logo) } : s)) }));
    return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
  } finally {
    release();
  }
}

/** Changes a dimension of the sheet. A change the user makes takes the flag "automatic" from it. */
function editDimension(ctx: CommandContext, drawingId: string, dimension: string, change: (d: DrawingDimension) => DrawingDimension) {
  const result = editDrawing(ctx.store, drawingId, (drawing) => {
    const sheet = sheetOfDimension(drawing, dimension);
    if (isRefusal(sheet)) return sheet;
    const found = findDimension(sheet, dimension);
    if (isRefusal(found)) return found;
    const next = change(found);
    return JSON.stringify(next) === JSON.stringify(found) ? drawing : withSheet(drawing, replaceDimension(sheet, ownDimension(next)));
  });
  return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
}

function editView(ctx: CommandContext, drawingId: string, view: string, change: (v: DrawingView) => DrawingView) {
  const result = editDrawing(ctx.store, drawingId, (drawing) => {
    const sheet = sheetOfView(drawing, view);
    if (isRefusal(sheet)) return sheet;
    const found = findView(sheet, view);
    return isRefusal(found) ? found : withSheet(drawing, replaceView(sheet, change(found)));
  });
  return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
}

const toGeneral = (p: { kind: DrawingGeneral["kind"]; value?: number | undefined; grade?: "f" | "m" | "c" | "v" | undefined }): DrawingGeneral =>
  p.kind === "value" ? (p.value === undefined ? missingField("general", "value") : { kind: "value", value: p.value }) : p.grade === undefined ? missingField("general", "grade") : { kind: "iso2768_1989", grade: p.grade };

// ------------------------------------------------------------------------------------------------ the commands

export function defineDrawingCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.create",
    title: "commands.drawing.create",
    available: needsNoOpenSketch,
    params: object({
      component: optional(string({ minLength: 1, description: "Draw this component with everything in it. Without component and body: the whole document." })),
      body: optional(string({ minLength: 1, description: "Draw this single body." })),
      name: optional(drawingName("Name of the drawing. Default: the name of what is drawn, numbered when it is taken.")),
      way: optional(oneOf(WAYS, { description: "How the automatic dimensions are laid out: base, chain or table. Default: that of the template for new drawings, else base." })),
      parts: optional(boolean({ description: "An assembly: also the parts list, its numbers on the first sheet, and a sheet for every different part. Default: one sheet." })),
    }),
    run: async (ctx, p) => {
      if (p.component !== undefined && p.body !== undefined) return failParams([{ path: "body", message: "Give a component or a body, not both.", code: "fields" }]);
      const doc = ctx.store.getSnapshot();
      const bodies = doc.components.flatMap((c) => c.bodies);
      const target: DrawingTarget = p.body !== undefined ? { kind: "body", body: p.body } : { kind: "component", component: p.component ?? ROOT_COMPONENT };
      const targetName = target.kind === "body" ? bodies.find((b) => b.id === target.body)?.name : componentOf(doc, target.component)?.name;
      if (targetName === undefined) return answer({ reason: "not_found", kind: target.kind, id: target.kind === "body" ? target.body : target.component });
      if (drawingsOf(doc).length >= MAX_DRAWINGS) return answer({ reason: "too_many", what: "drawings", limit: MAX_DRAWINGS });
      const name = p.name === undefined ? freeDrawingName(doc, targetName) : p.name.trim();
      const badName = drawingNameRefusal(name);
      if (badName) return answer(badName);

      const service = serviceOf(ctx);
      if (p.parts && target.kind === "component") {
        const made = await makeAssemblyDrawing(ctx, { target, name, way: p.way });
        if (made) return made;
      }
      // What the eye hides now is left out of the drawing for good; afterwards the eye has no effect on it.
      const leftOut = hiddenRefs(doc, target);
      const measured = await measureTarget(service, target, leftOut);
      unchanged(ctx.store, doc);
      if (measured.entries.length === 0) return answer({ reason: "nothing_to_draw" });
      const own = await ownTitle(ctx);
      unchanged(ctx.store, doc);
      // What the user keeps as a template holds for a new drawing; a sheet that is added to one later goes by that drawing.
      const template = own?.defaults.template, way = p.way ?? template?.way ?? "base";
      const drawingId = ctx.store.newId("z");
      const input: NewSheetOptions = { ...sheetInput(service, doc, { way }, measured), leftOut, ...(template ? { template } : {}), newId: () => ctx.store.newId("z") };
      const sheet = makeSheet(input);
      if (own) sheet.title = newDrawingTitle(own);
      try {
        const result = addDrawing(ctx.store, { id: drawingId, name, target, way, sheets: [sheet] });
        return result.ok ? { drawing: result.drawing, ...(own?.defaults.templateDamaged ? { templateIgnored: true } : {}) } : answer(result.refusal);
      } finally {
        own?.release();
      }
    },
  });

  registry.define({
    id: "drawing.rename",
    title: "commands.drawing.rename",
    available: needsNoOpenSketch,
    params: object({ id, name: drawingName("The new name; spaces around it are dropped.") }),
    run: (ctx, p) => {
      const name = p.name.trim();
      const result = editDrawing(ctx.store, p.id, (d) => drawingNameRefusal(name) ?? { ...d, name });
      return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.delete",
    title: "commands.drawing.delete",
    available: needsNoOpenSketch,
    params: object({ id }),
    run: (ctx, p) => {
      const result = deleteDrawing(ctx.store, p.id);
      return result.ok ? { drawing: result.drawing } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.setWay",
    title: "commands.drawing.setWay",
    available: needsNoOpenSketch,
    params: object({ id, way: oneOf(WAYS) }),
    run: (ctx, p) => changeAndRenew(ctx, p.id, undefined, (d) => ({ ...d, way: p.way })),
  });

  registry.define({
    id: "drawing.setPaper",
    title: "commands.drawing.setPaper",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      paper: optional(oneOf(PAPERS, { description: "custom has a size of its own (size). Default: as before." })),
      landscape: optional(boolean({ description: "The long side lies at the bottom. Default: as before." })),
      size: optional(paperSizeParam),
      zones: optional(boolean({ description: "Letters and numbers around the frame, by which a place on the sheet is named. Default: as before." })),
    }),
    run: (ctx, p) => {
      const sheet = check(findSheet(drawingOf(ctx, p.id), p.sheet)), paper = paperOf(sheet, p);
      const change = (s: DrawingSheet): DrawingSheet => onPaper(p.zones === undefined ? s : withField(s, "zones", p.zones ? true : undefined), paper);
      const { zones: _zones, ...laidOut } = change(sheet), { zones: _old, ...now } = sheet;
      if (JSON.stringify(laidOut) !== JSON.stringify(now)) return changeSheet(ctx, p.id, p.sheet, change);
      // The fields lie around the frame: nothing on the sheet has to be laid out again.
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, change(sheet)))), renewed: false };
    },
  });

  registry.define({
    id: "drawing.setScale",
    title: "commands.drawing.setScale",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      scale: nullable(scaleParam, {
        description: "The scale of every view; null: chosen so that everything fits.",
      }),
    }),
    run: (ctx, p) => {
      if (check(findSheet(drawingOf(ctx, p.id), p.sheet)).list) return answer({ reason: "not_on_list" });
      return changeSheet(ctx, p.id, p.sheet, (s) => withField(s, "scale", p.scale ?? undefined));
    },
  });

  registry.define({
    id: "drawing.view.add",
    title: "commands.drawing.view.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      kind: oneOf(VIEW_KINDS),
      from: optional(nullable(viewId, { description: "The view it stands beside; null: by itself. Default: the front view." })),
      hidden: optional(boolean({ description: "Show hidden edges as dashed lines." })),
    }),
    run: (ctx, p) => {
      const view = ctx.store.newId("z");
      const doc = ctx.store.getSnapshot();
      const result = editDrawing(ctx.store, p.id, (d) => {
        const sheet = findSheet(d, p.sheet);
        if (isRefusal(sheet)) return sheet;
        if (sheet.list) return { reason: "not_on_list" };
        const from = p.from === undefined ? (p.kind === "front" ? undefined : sheet.views.find((v) => v.kind === "front")?.id) : (p.from ?? undefined);
        // The first view of a sheet leaves out what the eye hides now, like a new drawing.
        const omitted = (sheet.views.length ? leftOutRefs(sheet) : hiddenRefs(doc, targetOfSheet(d, sheet))).map((at): DrawingLines => ({ kind: "body", at }));
        const made: DrawingView = { id: view, kind: p.kind, ...(from === undefined ? {} : { from }), ...(p.hidden ? { hidden: true } : {}), shown: [], omitted, sight: [] };
        return withSheet(d, { ...sheet, views: [...sheet.views, made] });
      });
      return result.ok ? { drawing: result.drawing, view } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.view.remove",
    title: "commands.drawing.view.remove",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId }),
    run: (ctx, p) => {
      let removedDimensions = 0;
      const result = editDrawing(ctx.store, p.id, (d) => {
        const sheet = sheetOfView(d, p.view);
        if (isRefusal(sheet)) return sheet;
        const next = withoutView(sheet, p.view);
        removedDimensions = sheet.dimensions.length - next.dimensions.length;
        return withSheet(d, next);
      });
      return result.ok ? { drawing: result.drawing, removedDimensions } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.view.move",
    title: "commands.drawing.view.move",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      place: nullable(point, { description: "The middle of its outline on the sheet; null: where the rules of the sheet put it." }),
      along: optional(array(object({ view: viewId, place: nullable(point) }), { description: "Views that stand beside it and go along, each to its place; all in the same undo step." })),
    }),
    run: (ctx, p) => {
      const moved = [{ view: p.view, place: p.place }, ...(p.along ?? [])];
      const result = editDrawing(ctx.store, p.id, (drawing) => {
        const on = sheetOfView(drawing, p.view);
        if (isRefusal(on)) return on;
        let sheet = on;
        for (const one of moved) {
          const found = findView(sheet, one.view);
          if (isRefusal(found)) return found;
          sheet = replaceView(sheet, withField(found, "place", one.place ?? undefined));
        }
        return withSheet(drawing, sheet);
      });
      return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.view.set",
    title: "commands.drawing.view.set",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      off: optional(boolean({ description: "Take the view off the sheet; its dimensions are kept. false: put it back." })),
      hidden: optional(boolean({ description: "Show hidden edges as dashed lines." })),
      shaded: optional(boolean({ description: "Only a pictorial view: fill it with the colours of the bodies. The lines stay the same." })),
      smooth: optional(boolean({ description: "Show edges without a corner as thin lines." })),
      noThreads: optional(boolean({ description: "Leave out the lines of threads." })),
      scale: optional(nullable(scaleParam, { description: "A scale of its own, for a detail, an auxiliary or a pictorial view; null: that of the sheet." })),
      from: optional(nullable(viewId, { description: "The view it stands beside; null: by itself." })),
      shown: optional(array(lineParam, { description: "Single smooth edges that are shown all the same (only edges). Replaces the list." })),
      omitted: optional(array(lineParam, { description: "Lines and bodies that are left out of this view. Replaces the list." })),
    }),
    run: (ctx, p) => {
      const doc = ctx.store.getSnapshot();
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      return editView(ctx, p.id, p.view, (v) => {
        let next = v;
        if (p.off !== undefined) next = withField(next, "off", p.off ? true : undefined);
        if (p.hidden !== undefined) next = withField(next, "hidden", p.hidden ? true : undefined);
        if (p.shaded && v.kind !== "pictorial") return refuse("shadedKind");
        if (p.shaded !== undefined) next = withField(next, "shaded", p.shaded ? true : undefined);
        if (p.smooth !== undefined) next = withField(next, "smooth", p.smooth ? true : undefined);
        if (p.noThreads !== undefined) next = withField(next, "noThreads", p.noThreads ? true : undefined);
        if (p.scale !== undefined) {
          // A detail has no scale of the sheet to go back to.
          if (!(v.kind === "auxiliary" || v.kind === "pictorial" || (v.kind === "detail" && p.scale))) return refuse("scaleKind");
          next = withField(next, "scale", p.scale ?? undefined);
        }
        if (p.from !== undefined) next = withField(next, "from", p.from ?? undefined);
        if (p.shown) next = { ...next, shown: linesWithPaths(toEdgeLines(p.shown, "shown"), doc, drawing, sheet) };
        if (p.omitted) next = { ...next, omitted: linesWithPaths(p.omitted.map((l, i) => toLine(l, `omitted.${i}`)), doc, drawing, sheet) };
        return next;
      });
    },
  });

  registry.define({
    id: "drawing.setSight",
    title: "commands.drawing.setSight",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, sight: array(lineParam, { description: "The edges that are seen when the part is built in (only edges). Replaces the list." }) }),
    run: (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sight = linesWithPaths(toEdgeLines(p.sight, "sight"), ctx.store.getSnapshot(), drawing, check(sheetOfView(drawing, p.view)));
      return editView(ctx, p.id, p.view, (v) => ({ ...v, sight }));
    },
  });

  registry.define({
    id: "drawing.setGrain",
    title: "commands.drawing.setGrain",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, grain: nullable(oneOf(DIRECTIONS), { description: "Which way the grain runs in this view; null: not marked." }) }),
    run: (ctx, p) => editView(ctx, p.id, p.view, (v) => withField(v, "grain", p.grain ?? undefined)),
  });

  const text = string({ maxLength: 4 * MAX_DRAWING_TEXT_CHARS });
  const titleField = (description: string) => optional(nullable(text, { description: `${description} null: the program fills it in.` }));
  registry.define({
    id: "drawing.setTitle",
    title: "commands.drawing.setTitle",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      title: titleField("Absent keeps it."),
      material: titleField("Material."),
      edges: titleField("What is said about the edges."),
      tolerance: titleField("The tolerance where none is given."),
      name: titleField("Who made the drawing."),
      date: titleField("As it is written on the sheet."),
      number: titleField("The number of the drawing."),
      revision: titleField("What state the drawing is in; only while it has no table of changes (drawing.revision.add)."),
      mass: optional(boolean({ description: "Give the mass of what the sheet shows, worked out from the materials." })),
      general: optional(
        nullable(
          object({ kind: oneOf(["value", "iso2768_1989"] as const), value: optional(number({ min: 1e-6, max: 1000, description: "value: to both sides, in mm." })), grade: optional(oneOf(["f", "m", "c", "v"] as const, { description: "iso2768_1989: fine, medium, coarse, very coarse." })) }),
          { description: "The tolerance where none is given, instead of the text of tolerance; null: none." },
        ),
      ),
      notes: optional(array(text, { maxItems: MAX_DRAWING_NOTES, description: "Lines of text above the title block; replaces them all." })),
    }),
    run: (ctx, p) => {
      const general = p.general ? toGeneral(p.general) : undefined;
      if (general && typeof p.tolerance === "string") return failParams([{ path: "general", message: "Give general or tolerance, not both.", code: "fields" }]);
      const result = editDrawing(ctx.store, p.id, (d) => {
        const sheet = findSheet(d, p.sheet);
        if (isRefusal(sheet)) return sheet;
        let title: DrawingTitle = sheet.title;
        if (p.revision && d.revisions) return refuse("revisionInTable");
        for (const key of ["title", "material", "edges", "tolerance", "name", "date", "number", "revision"] as const) {
          const value = p[key];
          if (value === undefined) continue;
          const bad = value === null ? null : textRefusal(value, key);
          if (bad) return bad;
          title = withField(title, key, value ?? undefined);
        }
        if (p.mass !== undefined) title = withField(title, "mass", p.mass ? true : undefined);
        // The sheet says one of them, the one that was given last.
        if (p.general !== undefined) title = withField(p.general ? withField(title, "tolerance", undefined) : title, "general", general);
        else if (typeof p.tolerance === "string") title = withField(title, "general", undefined);
        for (const [i, note] of (p.notes ?? []).entries()) {
          const bad = textRefusal(note, `notes.${i}`);
          if (bad) return bad;
        }
        return withSheet(d, { ...sheet, title, notes: p.notes ?? sheet.notes });
      });
      return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.setLogo",
    title: "commands.drawing.setLogo",
    available: needsNoOpenSketch,
    params: object({ id, sheet: optional(string({ minLength: 1, description: "Only on this sheet. Default: on every sheet of the drawing." })), logo: nullable(string({ minLength: 64, description: "Checksum of a picture that was taken over (surfacePictures.take); null: no logo." })) }),
    run: (ctx, p) => setLogo(ctx, p.id, p.sheet, p.logo),
  });

  registry.define({
    id: "drawing.setProjection",
    title: "commands.drawing.setProjection",
    available: needsNoOpenSketch,
    params: object({ projection: oneOf(PROJECTION_METHODS, { description: "How the views lie on every sheet of the document: first or third angle." }) }),
    run: (ctx, p) => changeProjection(ctx, p.projection),
  });

  const texts = { before: optional(text), after: optional(text), bracket: optional(boolean({ description: "In brackets: a size that follows from others." })) };

  registry.define({
    id: "drawing.dimension.add",
    title: "commands.drawing.dimension.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      kind: oneOf(DIMENSION_KINDS),
      a: anchorParam,
      b: optional(anchorParam),
      more: optional(array(anchorParam, { minItems: 1, description: "diameter and radius: the others of the same size (\"4x\")." })),
      axis: optional(oneOf(DIRECTIONS, { description: "distance: only this direction of the view counts." })),
      place: placeParam,
      textAt: optional(oneOf(ENDS)),
      arm: armParam,
      ...texts,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      needsDimensionView(sheet, p.view);
      const before = ctx.store.getSnapshot();
      const placed = (anchor: AnchorInput, path: string) => withPaths(toAnchor(anchor, path), before, drawing, sheet);
      const made: DrawingDimension = {
        id: "",
        view: p.view,
        kind: p.kind,
        a: placed(p.a, "a"),
        ...(p.b ? { b: placed(p.b, "b") } : {}),
        ...(p.axis ? { axis: p.axis } : {}),
        place: toPlace(p.place, "place"),
        ...(p.textAt ? { textAt: p.textAt } : {}),
        was: 0,
        ...(p.more ? { more: p.more.map((m, i) => placed(m, `more.${i}`)) } : {}),
        ...(p.before ? { before: p.before } : {}),
        ...(p.after ? { after: p.after } : {}),
        ...(p.bracket ? { bracket: true } : {}),
      };
      for (const [field, value] of [["before", p.before], ["after", p.after]] as const) {
        const bad = value === undefined ? null : textRefusal(value, field);
        if (bad) return answer(bad);
      }
      const service = serviceOf(ctx);
      let found: Omit<DrawingDimension, "id">;
      // An angle that cannot be measured says why in its own words.
      if (made.kind === "angle") found = await newAngle(service, drawing, sheet, made, p.arm);
      else {
        const drafts = (await partsOfView(service, drawing, sheet, p.view, p.arm)).map(({ arm }): DrawingDimension => ({ ...made, ...armField(arm) }));
        const { draft, readings } = await measuredIn(service, drawing, sheet, drafts, (d) => [d]), { hole } = readings[0]!;
        found = { ...draft, was: valueOf(readings[0]!), ...(hole ? { wasHole: hole } : {}) };
      }
      unchanged(ctx.store, before);
      const dimension: DrawingDimension = { ...found, id: ctx.store.newId("z") };
      const result = editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, dimensions: [...sheet.dimensions, dimension] }));
      return result.ok ? { drawing: result.drawing, dimension } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.dimension.move",
    title: "commands.drawing.dimension.move",
    available: needsNoOpenSketch,
    params: object({ id, dimension: dimensionId, place: optional(placeParam), textAt: optional(oneOf(ENDS, { description: "The end the text goes to when it does not fit between the arrows." })) }),
    run: (ctx, p) => {
      if (!p.place && !p.textAt) return failParams([{ path: "place", message: "Give a place or textAt.", code: "required" }]);
      const place = p.place && toPlace(p.place, "place");
      return editDimension(ctx, p.id, p.dimension, (d) => {
        // The number of an ordinate dimension stands at the end of its line, on one of the two sides its direction leads to.
        if (d.ordinate && (p.textAt || (place && (!isLinearPlace(place) || (place.side === "above" || place.side === "below") !== (d.axis === "horizontal"))))) return refuse("chainPlace");
        return {
          ...d,
          ...(place ? { place } : {}),
          // In the field next to the one it stood in, an angle measures what is missing to 180 degrees.
          ...(place?.kind === "arc" && d.place.kind === "arc" && (place.sector - d.place.sector) % 2 !== 0 ? { was: roundNoise(180 - d.was) } : {}),
          ...(p.textAt ? { textAt: p.textAt } : {}),
        };
      });
    },
  });

  registry.define({
    id: "drawing.dimension.set",
    title: "commands.drawing.dimension.set",
    available: needsNoOpenSketch,
    params: object({
      id,
      dimension: dimensionId,
      ...texts,
      decimals: optional(nullable(number({ integer: true, min: 0, max: 6 }), { description: "How many decimals the number is rounded to; null: as everywhere in the drawing." })),
      exact: optional(boolean({ description: "A theoretically exact size, in a frame. It takes the place of a tolerance and of brackets." })),
      full: optional(boolean({ description: "diameter: the text says everything about the hole, its depth, countersink and thread as well." })),
      alike: optional(boolean({ description: "chamfer: the others of the same step with the same length and angle are counted (4x). They are looked up now." })),
      axis: optional(nullable(oneOf(DIRECTIONS), { description: "distance: the direction that counts; null: the shortest distance." })),
    }),
    run: async (ctx, p) => {
      for (const field of ["before", "after"] as const) {
        const value = p[field];
        const bad = value === undefined ? null : textRefusal(value, field);
        if (bad) return answer(bad);
      }
      const drawing = drawingOf(ctx, p.id), sheet = check(sheetOfDimension(drawing, p.dimension)), old = check(findDimension(sheet, p.dimension));
      needsDimensionView(sheet, old.view);
      let { wasHole } = old;
      if (old.kind === "diameter" && p.full !== undefined && p.full !== (old.full === true)) {
        const before = ctx.store.getSnapshot();
        wasHole = await holeAsSaid(serviceOf(ctx), drawing, sheet, withField(old, "full", p.full ? true : undefined));
        unchanged(ctx.store, before);
      }
      return editDimension(ctx, p.id, p.dimension, (d) => {
        let next = d;
        if (p.before !== undefined) next = withField(next, "before", p.before || undefined);
        if (p.after !== undefined) next = withField(next, "after", p.after || undefined);
        if (p.decimals !== undefined) next = withField(next, "decimals", p.decimals ?? undefined);
        if (p.full && d.kind !== "diameter") return refuse("fullKind");
        if (p.alike !== undefined) {
          if (d.kind !== "chamfer") return refuse("alikeKind");
          next = p.alike ? withAlike(serviceOf(ctx), next) : withField(next, "more", undefined);
          if (p.alike && !next.more) return refuse("chamferNotAlike");
        }
        if (p.full !== undefined) next = withField(withField(next, "full", p.full ? true : undefined), "wasHole", wasHole);
        // A tolerance, a frame and brackets say different things about the same size: the last one that was chosen holds.
        if (p.bracket !== undefined) next = p.bracket ? { ...withField(withField(next, "tolerance", undefined), "exact", undefined), bracket: true } : withField(next, "bracket", undefined);
        if (p.exact !== undefined) next = p.exact ? { ...withField(withField(next, "tolerance", undefined), "bracket", undefined), exact: true } : withField(next, "exact", undefined);
        if (d.ordinate && p.axis !== undefined && p.axis !== d.axis) return refuse("ordinateFixed");
        if (p.axis !== undefined) next = withField(next, "axis", p.axis ?? undefined);
        return next;
      });
    },
  });

  registry.define({
    id: "drawing.dimension.delete",
    title: "commands.drawing.dimension.delete",
    available: needsNoOpenSketch,
    params: object({ id, dimension: dimensionId, set: optional(boolean({ description: "Of an ordinate dimension: also the others of its view that count from the same origin. A table of holes stays. Default: false." })) }),
    run: (ctx, p) => {
      const { dimensions } = check(sheetOfDimension(drawingOf(ctx, p.id), p.dimension)), chosen = dimensions.find((d) => d.id === p.dimension)!;
      if (p.set && !chosen.ordinate) return refuse("notOrdinate");
      const gone = new Set(p.set ? ordinateSet(dimensions, chosen) : [chosen]);
      const result = editDrawing(ctx.store, p.id, (d) => {
        const sheet = sheetOfDimension(d, p.dimension);
        return isRefusal(sheet) ? sheet : withSheet(d, { ...sheet, dimensions: sheet.dimensions.filter((x) => !gone.has(x)) });
      });
      return result.ok ? { drawing: result.drawing, removed: gone.size } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.dimension.reattach",
    title: "commands.drawing.dimension.reattach",
    available: needsNoOpenSketch,
    params: object({
      id,
      dimension: dimensionId,
      a: anchorParam,
      b: optional(anchorParam),
      more: optional(array(anchorParam, { minItems: 1 })),
      arm: armParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfDimension(drawing, p.dimension));
      const old = check(findDimension(sheet, p.dimension));
      needsDimensionView(sheet, old.view);
      const before = ctx.store.getSnapshot();
      const placed = (anchor: AnchorInput, path: string) => withPaths(toAnchor(anchor, path), before, drawing, sheet);
      const { b: _b, more: _more, arm: _arm, ...rest } = old;
      if (old.ordinate && !p.b) return missingField("params", "b");
      const service = serviceOf(ctx);
      const draft: DrawingDimension = {
        ...rest,
        a: placed(p.a, "a"),
        ...(p.b ? { b: placed(p.b, "b") } : {}),
        ...(p.more ? { more: p.more.map((m, i) => placed(m, `more.${i}`)) } : {}),
      };
      const drafts = (await partsOfView(service, drawing, sheet, old.view, p.arm)).map(({ arm }): DrawingDimension => ({ ...draft, ...armField(arm) }));
      // Where both parts of a section with a bend show the place it stays in its own.
      drafts.sort((x, y) => Number(y.arm === old.arm) - Number(x.arm === old.arm));
      const next = drafts.length > 1 ? (await measuredIn(service, drawing, sheet, drafts, (d) => [d])).draft : drafts[0]!;
      let was: number;
      let hole: DrawingHoleNumbers | undefined;
      let more: DrawingAnchor[] | undefined = next.more;
      if (!p.more && old.more && (old.kind === "diameter" || old.kind === "radius")) {
        ({ value: was, more } = await recounted(service, drawing, sheet, old, next));
        // What the text says of the hole goes by all that it speaks for.
        if (next.kind === "diameter") hole = (await readingsOf(service, drawing, sheet, [{ ...next, more: more.length ? more : undefined }]))[0]!.hole;
      } else if (next.kind === "angle") was = await angleOf(service, drawing, sheet, next);
      else {
        if (next.kind === "chamfer" && !p.more && old.more) ({ more } = withAlike(service, next));
        const [reading] = await readingsOf(service, drawing, sheet, [{ ...next, ...(more?.length ? { more } : {}) }]);
        was = valueOf(reading!);
        ({ hole } = reading!);
        if (next.kind === "chamfer") next.wasAngle = roundNoise(reading!.angle ?? 0);
      }
      unchanged(ctx.store, before);
      return editDimension(ctx, p.id, p.dimension, () => withField({ ...next, ...(more?.length ? { more } : {}), was }, "wasHole", hole));
    },
  });

  registry.define({
    id: "drawing.dimension.confirm",
    title: "commands.drawing.dimension.confirm",
    available: needsNoOpenSketch,
    params: object({ id, sheet: sheetId, dimension: optional(string({ minLength: 1, description: "The dimension whose new value is accepted. Absent: every changed one." })) }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(p.dimension === undefined ? findSheet(drawing, p.sheet) : sheetOfDimension(drawing, p.dimension));
      const chosen = p.dimension === undefined ? sheet.dimensions : [check(findDimension(sheet, p.dimension))];
      if (p.dimension !== undefined) needsDimensionView(sheet, chosen[0]!.view);
      const before = ctx.store.getSnapshot();
      const readings = await readingsOf(serviceOf(ctx), drawing, sheet, chosen);
      const values = new Map<string, Pick<DrawingDimension, "was" | "wasAngle" | "wasHole">>();
      const accepted = (d: DrawingDimension, was: number, { angle, hole }: MeasuredReading) => ({ was, ...(d.kind === "chamfer" ? { wasAngle: roundNoise(angle ?? d.wasAngle ?? 0) } : {}), ...(hole ? { wasHole: hole } : {}) });
      for (const [i, reading] of readings.entries()) {
        // One that was asked for by name has to be there; of all of them those that changed are accepted and the lost ones are left.
        if (p.dimension !== undefined) values.set(chosen[i]!.id, accepted(chosen[i]!, valueOf(reading), reading));
        else if (reading.state === "changed") values.set(chosen[i]!.id, accepted(chosen[i]!, roundNoise(reading.value), reading));
      }
      unchanged(ctx.store, before);
      let confirmed = 0;
      const result = editDrawing(ctx.store, p.id, (d) =>
        withSheet(d, {
          ...sheet,
          dimensions: sheet.dimensions.map((x) => {
            const now = values.get(x.id);
            if (!now || (now.was === x.was && now.wasAngle === x.wasAngle && JSON.stringify(now.wasHole) === JSON.stringify(x.wasHole))) return x;
            confirmed += 1;
            return { ...withField(x, "wasHole", undefined), ...now };
          }),
        }),
      );
      return result.ok ? { drawing: result.drawing, confirmed } : answer(result.refusal);
    },
  });

  registry.define({
    id: "drawing.dimension.renew",
    title: "commands.drawing.dimension.renew",
    available: needsNoOpenSketch,
    params: object({ id, sheet: sheetId }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const service = serviceOf(ctx);
      const before = ctx.store.getSnapshot();
      const sheet = check(findSheet(drawing, p.sheet));
      if (sheet.list) return answer({ reason: "not_on_list" });
      const measured = await measureTarget(service, await shownTarget(service, drawing, sheet), leftOutRefs(sheet));
      unchanged(ctx.store, before);
      if (measured.entries.length === 0) return answer({ reason: "nothing_to_draw" });
      const result = editDrawing(ctx.store, p.id, (d) => withSheet(d, renewed(service, ctx.store, d, sheet, measured)));
      return result.ok ? { drawing: result.drawing, changed: result.changed } : answer(result.refusal);
    },
  });

  defineDrawingViewCommands(registry);
  defineDrawingSpecialViewCommands(registry);
  defineDrawingDimensionCommands(registry);
  defineDrawingCoordinateCommands(registry);
  defineDrawingByHandCommands(registry);
  defineDrawingSketchCommands(registry);
  defineDrawingSymbolCommands(registry);
  defineDrawingSheetCommands(registry);
  defineDrawingMeasureCommands(registry);
}
