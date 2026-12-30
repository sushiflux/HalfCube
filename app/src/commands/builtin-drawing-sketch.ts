// The commands of the sketches on a sheet of a drawing: begin one, open it again, how its lines look, take it away. What is drawn in an open one goes through the commands of the
// sketch (builtin-sketch.ts) like in every sketch, and sketch.finish ends it. Until then the drawing follows every change; all of them together are one undo step of it
// (model/sheet-sketch.ts).
import type { NoSketchReason } from "../drawing/types.ts";
import { MAX_DRAWING_SKETCHES } from "../engine/generated/protocol.ts";
import type { DrawingSheet, DrawingSheetSketch } from "../document/types.ts";
import { canCarrySketch } from "../drawing/by-hand/sheet-sketch.ts";
import { DrawingUnavailable } from "../drawing/service.ts";
import { editDrawing, findSheet, findView, isRefusal, sheetOfSketch, sheetOfView, withSheet } from "../model/drawing-edit.ts";
import { withSketches, type SheetSketchPlace } from "../model/sheet-sketch.ts";
import { answer, check, done, drawingOf, id, sheetId, unavailable, withField } from "./builtin-drawing-common.ts";
import { engineFailure, needsNoOpenSketch } from "./common.ts";
import { boolean, object, optional, string } from "./params.ts";
import { fail, type CommandContext, type CommandRegistry } from "./registry.ts";

const sketchId = string({ minLength: 1, description: "Id of the sketch (\"z43\")." });

/** The nearest general words for each reason; `noSketch` in the details names the reason itself, which has a sentence of its own (commandErrorWords). */
const NO_SKETCH = { pictorial: "notFromHere", exploded: "notFromHere", shortened: "notFromHere", bent: "notWithBend" } as const satisfies Record<NoSketchReason, string>;

/** Refuses a view that cannot carry a sketch. */
function needsCarrier(sheet: DrawingSheet, id: string): void {
  const carries = canCarrySketch(check(findView(sheet, id)), sheet.views);
  if (carries.ok) return;
  fail("refused", "This view cannot carry a sketch; use a straight view such as the top view.", { reason: "drawing", drawing: NO_SKETCH[carries.reason], noSketch: carries.reason, view: id });
}

/** What the commands that open a sketch answer. `edgesLeftOut`: the view has this many edges and corners, too many to offer any that the sketch is not tied to already. */
interface Opened {
  sketch: string;
  sheet: string;
  view?: string;
  edgesLeftOut?: number;
}

/** Opens it and makes it the open sketch of the window. */
async function open(ctx: CommandContext, at: SheetSketchPlace): Promise<Opened> {
  if (!ctx.model.openSheetSketch) return fail("unavailable", "Sketches need the engine side of the model.", { reason: "no_engine" });
  const { mode } = ctx.workspace;
  let opened: Awaited<ReturnType<typeof ctx.model.openSheetSketch>>;
  try {
    opened = await ctx.model.openSheetSketch(at);
  } catch (error) {
    // The view could not be measured, so nobody knows where its edges are.
    if (error instanceof DrawingUnavailable) return unavailable(error);
    return engineFailure(error, "The sketch could not be opened, nothing was changed");
  }
  if (opened && ctx.workspace.mode !== mode) {
    // The sketch belongs to the workspace it was asked for in, and that one was left meanwhile.
    await opened.finish();
    opened = null;
  }
  if (!opened) return fail("busy", "The document or the workspace changed while the sketch was being opened, so nothing was done. Run the command again.", { reason: "drawing", drawing: "changed" });
  ctx.workspace.attachSketch(opened.editor, opened);
  const { id: sketch, sheet, view, edgesLeftOut } = opened.place;
  return { sketch, sheet, ...(view === undefined ? {} : { view }), ...(edgesLeftOut === undefined ? {} : { edgesLeftOut }) };
}

/** A sheet with one sketch changed, or without it. */
const changed = (sheet: DrawingSheet, id: string, change: (x: DrawingSheetSketch) => DrawingSheetSketch | null): DrawingSheet => withSketches(sheet, (sheet.sketches ?? []).flatMap((x) => (x.id === id ? (change(x) ?? []) : [x])));

export function defineDrawingSketchCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.sketch.create",
    title: "commands.drawing.sketch.create",
    params: object({ id, sheet: sheetId, view: optional(string({ minLength: 1, description: "Id of the view the sketch lies on (\"z14\"): its lengths are those of the part, and it can hold on to the edges of the view. Default: it lies on the paper." })) }),
    // The open sketch holds the undo group itself, until it is finished. One that is finished empty was never there.
    undo: "none",
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(p.sheet === undefined && p.view !== undefined ? sheetOfView(drawing, p.view) : findSheet(drawing, p.sheet));
      if (sheet.list) return answer({ reason: "not_on_list" });
      if ((sheet.sketches?.length ?? 0) >= MAX_DRAWING_SKETCHES) return answer({ reason: "too_many", what: "sketches", limit: MAX_DRAWING_SKETCHES });
      if (p.view === undefined) return open(ctx, { drawing: p.id, sheet: sheet.id });
      needsCarrier(sheet, p.view);
      return open(ctx, { drawing: p.id, sheet: sheet.id, view: p.view });
    },
  });

  registry.define({
    id: "drawing.sketch.edit",
    title: "commands.drawing.sketch.edit",
    params: object({ id, sketch: sketchId }),
    undo: "none",
    available: needsNoOpenSketch,
    run: (ctx, p) => {
      const sheet = check(sheetOfSketch(drawingOf(ctx, p.id), p.sketch));
      const { view } = sheet.sketches!.find((x) => x.id === p.sketch)!;
      if (view !== undefined) needsCarrier(sheet, view);
      return open(ctx, { drawing: p.id, sheet: sheet.id, id: p.sketch });
    },
  });

  registry.define({
    id: "drawing.sketch.set",
    title: "commands.drawing.sketch.set",
    params: object({
      id,
      sketch: sketchId,
      wide: optional(boolean({ description: "As wide as a visible edge. Default: thin." })),
      dashed: optional(boolean({ description: "Default: full lines." })),
      showDimensions: optional(boolean({ description: "Its dimensions stand on the sheet and in what is printed. Default: they do not." })),
    }),
    available: needsNoOpenSketch,
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfSketch(d, p.sketch);
          if (isRefusal(sheet)) return sheet;
          return withSheet(d, changed(sheet, p.sketch, (old) => {
            let next = old;
            for (const key of ["wide", "dashed", "showDimensions"] as const) if (p[key] !== undefined) next = withField(next, key, p[key] ? true : undefined);
            return next;
          }));
        }),
      ),
  });

  registry.define({
    id: "drawing.sketch.delete",
    title: "commands.drawing.sketch.delete",
    params: object({ id, sketch: sketchId }),
    available: needsNoOpenSketch,
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = sheetOfSketch(d, p.sketch);
          return isRefusal(sheet) ? sheet : withSheet(d, changed(sheet, p.sketch, () => null));
        }),
      ),
  });
}
