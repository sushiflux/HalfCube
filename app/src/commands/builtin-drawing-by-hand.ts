// The commands for what the user puts on a sheet by hand: centre lines, free shapes and pictures, the rows of the table of changes and the signs that name one of them. A
// centre line follows what it was set on; shapes and pictures lie on the paper and follow nothing. Each call is one undo step.
import type { Drawing, DrawingCentre, DrawingRevision, DrawingRevisionMark, DrawingSheet, DrawingSheetPicture, DrawingSheetShape } from "../document/types.ts";
import { MAX_DRAWING_HOLE_ROWS, MAX_DRAWING_REVISIONS, MAX_DRAWING_TEXT_CHARS } from "../engine/generated/protocol.ts";
import { armFrame, bentCentreRuns, centreBeforeBend } from "../drawing/bend.ts";
import { centreDrawing, newCentreIssue, readCentre, type CentreRefusal } from "../drawing/by-hand/centre-lines.ts";
import { newPicture, pictureFits, pictureWidth } from "../drawing/by-hand/picture.ts";
import { dragShape, makeShape, moveShape, type NewShape } from "../drawing/by-hand/shapes.ts";
import { centreRuns } from "../drawing/centre.ts";
import { frameOf } from "../drawing/paper.ts";
import { revisionMarkPlace, revisionRowId, withoutRowMarks } from "../drawing/revision-marks.ts";
import { nextRevisionMark } from "../drawing/revisions.ts";
import { leftOutRefs } from "../drawing/shown.ts";
import { editDrawing, findSheet, findView, isRefusal, sheetOfCentre, sheetOfPicture, sheetOfRevisionMark, sheetOfShape, sheetOfView, textRefusal, withSheet, type DrawingRefusal } from "../model/drawing-edit.ts";
import {
  anchorParam,
  answer,
  check,
  done,
  drawingOf,
  id,
  needsDimensionView,
  paperMm,
  pictureLimit,
  point,
  refuse,
  serviceOf,
  sheetId,
  sheetNow,
  toAnchor,
  unavailable,
  unchanged,
  viewId,
  withField,
  withPaths,
  type RefusedWord,
} from "./builtin-drawing-common.ts";
import { pictured, scaleOf } from "./builtin-drawing-views.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

const NO_CENTRE: Record<CentreRefusal, RefusedWord> = {
  notRound: "notRound", notStraight: "centreNotStraight", notParallel: "notParallel", onePlace: "onePlace", noLength: "noLength",
  behindBend: "behindBend", tooFew: "pitchTooFew", holeTwice: "holeTwice", axesNotParallel: "axesNotParallel", fromSide: "fromSide", inLine: "inLine", notOnCircle: "notOnCircle" };

type Lists = "centres" | "shapes" | "pictures" | "revisionMarks";
type Item<K extends Lists> = NonNullable<DrawingSheet[K]>[number];

/** A sheet with one thing of a list changed, or without it; an empty list is not stored. */
function changed<K extends Lists>(sheet: DrawingSheet, list: K, item: string, change: (x: Item<K>) => Item<K> | null): DrawingSheet {
  const next = (sheet[list] as Item<K>[]).flatMap((x) => (x.id === item ? (change(x) ?? []) : [x]));
  return withField(sheet, list, (next.length ? next : undefined) as DrawingSheet[K]);
}

const itemId = (what: string, example: string) => string({ minLength: 1, description: `Id of the ${what} ("${example}").` });

export function defineDrawingByHandCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.centre.add",
    title: "commands.drawing.centre.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      a: anchorParam,
      b: optional(anchorParam),
      more: optional(array(anchorParam, { minItems: 1, maxItems: MAX_DRAWING_HOLE_ROWS - 1, description: "Instead of b: the other holes of a pitch circle, which the view shows as circles. The circle runs through the middles of all of them." })),
    }),
    run: async (ctx, p) => {
      if (p.b && p.more) return failParams([{ path: "b", message: "Give b or more, not both.", code: "fields" }]);
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      needsDimensionView(sheet, p.view);
      const before = ctx.store.getSnapshot(), service = serviceOf(ctx), view = check(findView(sheet, p.view));
      const made: Omit<DrawingCentre, "id"> = { view: p.view, a: withPaths(toAnchor(p.a, "a"), before, drawing, sheet), ...(p.b ? { b: withPaths(toAnchor(p.b, "b"), before, drawing, sheet) } : {}), ...(p.more ? { more: p.more.map((m, i) => withPaths(toAnchor(m, `more.${i}`), before, drawing, sheet)) } : {}) };
      let results: Awaited<ReturnType<typeof service.measureAnchors>>["results"];
      try {
        ({ results } = await service.measureAnchors(await service.targetOf(drawing, sheet), [made.a, ...(made.b ? [made.b] : []), ...(made.more ?? [])], leftOutRefs(sheet)));
      } catch (error) {
        return unavailable(error);
      }
      // At the scale the sheet has: whether a circle is large enough for a mark is said on the paper.
      const { frame: whole, scene, input } = await pictured(ctx, drawing, { ...sheet, scale: await scaleOf(ctx, drawing, sheet) }, view);
      const { facts, bodies } = input.answers, rounds = bodies.length === 1 ? facts?.rounds : undefined;
      // It does not say which part of a section with a bend it belongs to, so it may stand in the first one alone.
      const join = input.answers.bends?.get(view.id), frame = join ? armFrame(whole, join, "first") : whole;
      const reading = readCentre({ id: "", ...made }, { basis: frame.basis, lines: frame.whole?.lines ?? [], bodies, rounds }, { a: results[0]!, ...(made.b ? { b: results[1]! } : {}), ...(made.more ? { more: results.slice(1) } : {}) });
      if (reading.refusal) return refuse(NO_CENTRE[reading.refusal]);
      if (!reading.geometry) return fail("refused", "A reference of the centre line is not there.", { reason: "drawing", drawing: reading.state === "lost" ? "lost" : "notBuilt" });
      if (join && !centreBeforeBend(join, reading.geometry)) return refuse("behindBend");
      const drawn = scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "line" && m.owner.view === view.id ? [m] : []));
      const issue = newCentreIssue(made, centreDrawing(reading.geometry, frame.papers.model), sheet.centres ?? [], join ? bentCentreRuns(whole.basis, join, whole.papers.model, drawn, rounds ?? []) : centreRuns(frame.basis, frame.papers.model, drawn, rounds ?? []));
      if (issue) return refuse(issue === "there" ? "centreThere" : "centreTooSmall");
      unchanged(ctx.store, before);
      const centre: DrawingCentre = { id: ctx.store.newId("z"), ...made };
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, centres: [...(sheet.centres ?? []), centre] }))), centre };
    },
  });

  registry.define({
    id: "drawing.centre.delete",
    title: "commands.drawing.centre.delete",
    available: needsNoOpenSketch,
    params: object({ id, centre: itemId("centre line", "z40") }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfCentre(d, p.centre);
          return isRefusal(sheet) ? sheet : withSheet(d, changed(sheet, "centres", p.centre, () => null));
        }),
      ),
  });

  // ---------------------------------------------------------------------------------------------- shapes

  const style = { wide: optional(boolean({ description: "As wide as a visible edge. Default: thin." })), dashed: optional(boolean({ description: "Default: a full line." })) };

  registry.define({
    id: "drawing.shape.add",
    title: "commands.drawing.shape.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      kind: oneOf(["line", "rectangle", "circle"] as const),
      from: point,
      to: point,
      ...style,
    }),
    run: (ctx, p) => {
      const sheet = check(findSheet(drawingOf(ctx, p.id), p.sheet));
      if (sheet.list) return answer({ reason: "not_on_list" });
      const made = makeShape(p.kind, p.from, p.to, p) ?? refuse("shapeNoSize");
      const shape = { id: ctx.store.newId("z"), ...made };
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, shapes: [...(sheet.shapes ?? []), shape] }))), shape };
    },
  });

  registry.define({
    id: "drawing.shape.set",
    title: "commands.drawing.shape.set",
    available: needsNoOpenSketch,
    params: object({
      id,
      shape: itemId("shape", "z41"),
      by: optional(point),
      drag: optional(object({ handle: number({ integer: true, min: 0, max: 4, description: "Its place among the handles of the shape." }), to: point }, { description: "One of its handles is dragged to a place: an end of a line, a corner, the centre or a point of a circle." })),
      ...style,
    }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfShape(d, p.shape);
          if (isRefusal(sheet)) return sheet;
          return withSheet(d, changed(sheet, "shapes", p.shape, (old) => {
            let next: NewShape = old;
            if (p.by) next = moveShape(next, p.by) ?? refuse("shapeNoSize");
            if (p.drag) next = dragShape(next, p.drag.handle, p.drag.to) ?? refuse("shapeNoSize");
            if (p.wide !== undefined) next = withField(next, "wide", p.wide ? true : undefined);
            if (p.dashed !== undefined) next = withField(next, "dashed", p.dashed ? true : undefined);
            return next as DrawingSheetShape;
          }));
        }),
      ),
  });

  registry.define({
    id: "drawing.shape.delete",
    title: "commands.drawing.shape.delete",
    available: needsNoOpenSketch,
    params: object({ id, shape: itemId("shape", "z41") }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfShape(d, p.shape);
          return isRefusal(sheet) ? sheet : withSheet(d, changed(sheet, "shapes", p.shape, () => null));
        }),
      ),
  });

  // ---------------------------------------------------------------------------------------------- pictures

  registry.define({
    id: "drawing.picture.add",
    title: "commands.drawing.picture.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      sheet: sheetId,
      picture: string({ minLength: 64, description: "Checksum of a picture that was taken over (surfacePictures.take)." }),
      middle: optional(point),
      made: optional(string({ minLength: 10, maxLength: 10, description: "Of a picture that was rendered of the model: the day, as 2026-12-31. The sheet says that it does not follow the model." })),
    }),
    run: (ctx, p) => {
      const sheet = check(findSheet(drawingOf(ctx, p.id), p.sheet));
      if (sheet.list) return answer({ reason: "not_on_list" });
      const pictures = ctx.model.surfacePictures ?? fail("unavailable", "This model takes no pictures.", { reason: "no_pictures" });
      const facts = pictures.factsOf(p.picture) ?? fail("not_found", `No picture with the checksum "${p.picture}" was taken over.`, { id: p.picture });
      const made = pictureFits(facts) ? newPicture(facts, frameOf(sheet.paper, sheet.landscape, sheet.size), { middle: p.middle, made: p.made }) : null;
      if (!made) return refuse("pictureTooLarge");
      // Its file stays until the document names it.
      const release = pictures.hold(p.picture);
      try {
        const limit = pictureLimit(ctx, facts);
        if (limit) return fail("refused", "The project file would become too large with this picture.", { reason: "drawing", limit });
        const picture: DrawingSheetPicture = { id: ctx.store.newId("z"), ...made };
        return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, pictures: [...(sheet.pictures ?? []), picture] }))), picture };
      } finally {
        release();
      }
    },
  });

  registry.define({
    id: "drawing.picture.set",
    title: "commands.drawing.picture.set",
    available: needsNoOpenSketch,
    params: object({ id, picture: itemId("picture", "z42"), at: optional(point), width: optional(number({ min: 0.001, max: 2000, description: "In mm of paper; the height follows. Kept to what can be grabbed and held." })) }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfPicture(d, p.picture);
          if (isRefusal(sheet)) return sheet;
          return withSheet(d, changed(sheet, "pictures", p.picture, (old) => ({ ...old, ...(p.at ? { at: p.at } : {}), ...(p.width === undefined ? {} : { width: pictureWidth(old.picture, p.width) }) })));
        }),
      ),
  });

  registry.define({
    id: "drawing.picture.delete",
    title: "commands.drawing.picture.delete",
    available: needsNoOpenSketch,
    params: object({ id, picture: itemId("picture", "z42") }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfPicture(d, p.picture);
          return isRefusal(sheet) ? sheet : withSheet(d, changed(sheet, "pictures", p.picture, () => null));
        }),
      ),
  });

  // ---------------------------------------------------------------------------------------------- the table of changes

  const text = (description: string) => string({ maxLength: 4 * MAX_DRAWING_TEXT_CHARS, description });
  const row = number({ integer: true, min: 0, max: MAX_DRAWING_REVISIONS - 1, description: "Its place in the table, from 0 for the oldest." });

  const rowRefusal = (r: DrawingRevision): DrawingRefusal | null => {
    for (const key of ["mark", "text", "date", "name"] as const) {
      const value = r[key];
      const bad = value === undefined ? null : textRefusal(value, key);
      if (bad) return bad;
    }
    return r.mark.trim() === "" ? { reason: "text", error: "hidden", field: "mark", limit: MAX_DRAWING_TEXT_CHARS } : null;
  };
  const rowAt = (d: Drawing, at: number): DrawingRevision | DrawingRefusal => d.revisions?.[at] ?? { reason: "not_found", kind: "drawing", id: `${d.id}.revisions.${at}` };

  registry.define({
    id: "drawing.revision.add",
    title: "commands.drawing.revision.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      mark: optional(text("What the new state is called. Default: the letter or number after the last one, A for the first.")),
      text: text("What was changed."),
      date: optional(nullable(text("As it is written on the sheet. Default: today."), { description: "null: no date." })),
      name: optional(nullable(text("Who changed it. Default: the name from the settings."), { description: "null: nobody is named." })),
    }),
    run: async (ctx: CommandContext, p) => {
      const drawing = drawingOf(ctx, p.id), before = ctx.store.getSnapshot();
      const mark = p.mark?.trim() ?? nextRevisionMark(drawing.revisions) ?? refuse("revisionMark");
      const own = p.date === undefined || p.name === undefined ? await ctx.model.drawingDefaults?.().catch(() => undefined) : undefined;
      unchanged(ctx.store, before);
      const date = p.date === undefined ? own?.date : p.date, name = p.name === undefined ? own?.name : p.name;
      const made: DrawingRevision = { mark, text: p.text.trim(), ...(date ? { date } : {}), ...(name ? { name } : {}) };
      const bad = rowRefusal(made);
      if (bad) return answer(bad);
      // From the first row on the table says the state of the drawing, not the single sheet.
      const sheets = drawing.revisions ? drawing.sheets : drawing.sheets.map((s): DrawingSheet => (s.title.revision === undefined ? s : { ...s, title: withField(s.title, "revision", undefined) }));
      return { ...done(editDrawing(ctx.store, p.id, (d) => ({ ...d, sheets, revisions: [...(d.revisions ?? []), made] }))), revision: made };
    },
  });

  registry.define({
    id: "drawing.revision.set",
    title: "commands.drawing.revision.set",
    available: needsNoOpenSketch,
    params: object({ id, row, mark: optional(text("What the state is called.")), text: optional(text("What was changed.")), date: optional(nullable(text("As it is written on the sheet."))), name: optional(nullable(text("Who changed it."))) }),
    run: (ctx, p) => {
      if (p.mark === undefined && p.text === undefined && p.date === undefined && p.name === undefined) return failParams([{ path: "text", message: "Give what is to be changed.", code: "required" }]);
      return done(
        editDrawing(ctx.store, p.id, (d) => {
          const old = rowAt(d, p.row);
          if (isRefusal(old)) return old;
          let next = { ...old, ...(p.mark === undefined ? {} : { mark: p.mark.trim() }), ...(p.text === undefined ? {} : { text: p.text.trim() }) };
          if (p.date !== undefined) next = withField(next, "date", p.date || undefined);
          if (p.name !== undefined) next = withField(next, "name", p.name || undefined);
          return rowRefusal(next) ?? { ...d, revisions: d.revisions!.map((r, i) => (i === p.row ? next : r)) };
        }),
      );
    },
  });

  registry.define({
    id: "drawing.revision.delete",
    title: "commands.drawing.revision.delete",
    available: needsNoOpenSketch,
    params: object({ id, row }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const old = rowAt(d, p.row);
          if (isRefusal(old)) return old;
          const left = d.revisions!.filter((_, i) => i !== p.row);
          // The signs that name this row go with it, on every sheet.
          return withoutRowMarks(withField(d, "revisions", left.length ? left : undefined), old.id);
        }),
      ),
  });

  // ---------------------------------------------------------------------------------------------- signs at changed places

  const markId = itemId("sign", "z46");
  const markRow = number({ integer: true, min: 0, max: MAX_DRAWING_REVISIONS - 1, description: "The row of the table of changes the sign names, from 0 for the oldest." });
  const markPoint = object({ x: paperMm, y: paperMm }, { description: "Where the middle of the sign stands on the paper. On a view it moves with that view from then on." });
  /** What a sign keeps for a place on the sheet as it lies now. */
  const placeOn = async (ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, at: { x: number; y: number }) => {
    if (sheet.list) return answer({ reason: "not_on_list" });
    return revisionMarkPlace(at, sheet.views.some((v) => !v.off) ? (await sheetNow(serviceOf(ctx), drawing, sheet)).scene.views : new Map());
  };

  registry.define({
    id: "drawing.revisionMark.add",
    title: "commands.drawing.revisionMark.add",
    available: needsNoOpenSketch,
    params: object({ id, sheet: sheetId, at: markPoint, row: optional(markRow) }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id), sheet = check(findSheet(drawing, p.sheet)), before = ctx.store.getSnapshot();
      if (!drawing.revisions?.length) return refuse("noRevision");
      check(rowAt(drawing, p.row ?? drawing.revisions.length - 1));
      const place = await placeOn(ctx, drawing, sheet, p.at);
      unchanged(ctx.store, before);
      const named = revisionRowId(drawing, () => ctx.store.newId("z"), p.row)!;
      const mark: DrawingRevisionMark = { id: ctx.store.newId("z"), revision: named.id, ...place };
      return { ...done(editDrawing(ctx.store, p.id, () => withSheet(named.drawing, { ...sheet, revisionMarks: [...(sheet.revisionMarks ?? []), mark] }))), mark };
    },
  });

  registry.define({
    id: "drawing.revisionMark.set",
    title: "commands.drawing.revisionMark.set",
    available: needsNoOpenSketch,
    params: object({ id, mark: markId, at: optional(markPoint), row: optional(markRow) }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id), sheet = check(sheetOfRevisionMark(drawing, p.mark)), before = ctx.store.getSnapshot();
      if (p.row !== undefined) check(rowAt(drawing, p.row));
      const place = p.at && (await placeOn(ctx, drawing, sheet, p.at));
      unchanged(ctx.store, before);
      const named = p.row === undefined ? undefined : revisionRowId(drawing, () => ctx.store.newId("z"), p.row);
      return done(editDrawing(ctx.store, p.id, (d) => withSheet(named?.drawing ?? d, changed(sheet, "revisionMarks", p.mark, ({ view, at, ...own }) => ({
        ...own,
        ...(named ? { revision: named.id } : {}),
        ...(place ?? { ...(view === undefined ? {} : { view }), at }),
      })))));
    },
  });

  registry.define({
    id: "drawing.revisionMark.delete",
    title: "commands.drawing.revisionMark.delete",
    available: needsNoOpenSketch,
    params: object({ id, mark: markId }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfRevisionMark(d, p.mark);
          return isRefusal(sheet) ? sheet : withSheet(d, changed(sheet, "revisionMarks", p.mark, () => null));
        }),
      ),
  });
}
