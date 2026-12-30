// The commands for the sheets of a drawing: add, remove, rename and move one; the parts list with its numbers; the numbers at the picture and the notes with a line. And
// the drawing of an assembly: first sheet with numbers, parts list, one sheet per different part, all in one undo step. A number belongs to its part for good; nothing
// here moves a number or a note the user did not name.
import { componentOf } from "../document/components.ts";
import type { Drawing, DrawingBalloon, DrawingCallout, DrawingPart, DrawingSheet, DrawingTarget, DrawingView } from "../document/types.ts";
import { MAX_DRAWING_SHEETS, MAX_DRAWING_TEXT_CHARS, type DrawingCalloutSpot } from "../engine/generated/protocol.ts";
import { makeSheet, renewSheet, type NewSheetOptions } from "../drawing/auto.ts";
import { leftOutOfList, mainSheet } from "../drawing/needs.ts";
import { acceptRows, listRows, makeParts, rowsWithoutSheet, type ListRow } from "../drawing/parts.ts";
import { DrawingUnavailable, type DrawingService, type MeasuredTarget } from "../drawing/service.ts";
import { hiddenRefs } from "../drawing/shown.ts";
import { zonesByDefault } from "../drawing/zones.ts";
import {
  addDrawing,
  drawingNameRefusal,
  editDrawing,
  findSheet,
  findView,
  isRefusal,
  sheetOfBalloon,
  sheetOfCallout,
  sheetOfView,
  textRefusal,
  withSheet,
  type DrawingRefusal,
} from "../model/drawing-edit.ts";
import {
  PAPERS,
  SIDES,
  answer,
  bodyRef,
  check,
  done,
  drawingName,
  drawingOf,
  id,
  linesWithPaths,
  measureTarget,
  missingField,
  newDrawingTitle,
  onPaper,
  ownTitle,
  paperMm,
  paperOf,
  paperSizeParam,
  point,
  refOf,
  serviceOf,
  sheetId,
  sheetInput,
  unavailable,
  unchanged,
  viewId,
  withField,
} from "./builtin-drawing-common.ts";
import { needsParts, newExplode } from "./builtin-drawing-special-views.ts";
import { needsNoOpenSketch } from "./common.ts";
import { numbersFor, numbersIfPossible, partsOf, withNumbers } from "./drawing-numbers.ts";
import { array, boolean, nullable, number, object, oneOf, optional, string } from "./params.ts";
import { fail, failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

/** A sheet for the parts list: A4 upright, with the texts of the title block of another sheet. */
const listSheet = (sheet: string, title: DrawingSheet["title"]): DrawingSheet => {
  // What is said about one part on its sheet is not said about the list.
  const { title: _title, material: _material, edges: _edges, mass: _mass, ...rest } = title;
  return { id: sheet, paper: "A4", landscape: false, views: [], dimensions: [], title: rest, notes: [], list: true };
};

// ------------------------------------------------------------------------------------------------ the drawing of an assembly

/**
 * Makes the whole set of sheets of an assembly, or null when it has only one part: then a drawing of one sheet is what is wanted. Only the first sheet is calculated,
 * because the numbers have to know where the parts are; the lines of the others come when they are shown. Nothing is made when it is cancelled.
 */
export async function makeAssemblyDrawing(ctx: CommandContext, { target, name, way: given }: { target: DrawingTarget; name: string; way?: Drawing["way"] | undefined }): Promise<Record<string, unknown> | null> {
  const service = serviceOf(ctx);
  const doc = ctx.store.getSnapshot();
  const newId = (): string => ctx.store.newId("z");
  const leftOut = hiddenRefs(doc, target);
  const work = async (signal: AbortSignal, progress: (done: number, total: number) => void): Promise<Record<string, unknown> | null> => {
    const measured = await measureTarget(service, target, leftOut, signal);
    if (measured.entries.length === 0) return answer({ reason: "nothing_to_draw" });
    if (new Set(measured.entries.map((e) => e.body)).size < 2) return null;
    const own = await ownTitle(ctx);
    try {
      const template = own?.defaults.template, way = given ?? template?.way ?? "base";
      const input = (of: MeasuredTarget) => ({ ...sheetInput(service, doc, { way }, of), ...(template ? { template } : {}), newId });
      const options: NewSheetOptions = { ...input(measured), leftOut };
      const main = makeSheet(options);
      const draft: Drawing = { id: newId(), name, target, way, sheets: [main] };
      const found = await partsOf(ctx, draft, signal);
      const parts = makeParts(found.bodies, found.equal, newId);
      if (!parts || parts.length < 2) return null;

      // Half a set of sheets would look like a whole one: with too many parts there is none of them, and the answer says so.
      const tooMany = parts.length > MAX_DRAWING_SHEETS - 2;
      const total = (tooMany ? 0 : parts.length) + 2;
      progress(1, total);
      const title = own ? newDrawingTitle(own) : main.title;
      const sheets: DrawingSheet[] = [];
      if (!tooMany) {
        for (const [i, part] of parts.entries()) {
          const of: DrawingTarget = { kind: "body", body: part.bodies[0]! };
          const one = await measureTarget(service, of, [], signal);
          const sheet = makeSheet(input(one));
          sheets.push({ ...sheet, title: { ...title }, target: of });
          progress(i + 2, total);
        }
      }
      const whole: Drawing = { ...draft, parts, leftOut, sheets: [{ ...main, title: { ...title } }] };
      const numbers = await numbersIfPossible(ctx, whole, whole.sheets[0]!, found, signal);
      if (signal.aborted) return unavailable(new DrawingUnavailable({ code: "cancelled", cause: "Cancelled by the user." }));
      unchanged(ctx.store, doc);
      const drawing: Drawing = { ...whole, sheets: [withNumbers(whole.sheets[0]!, numbers.balloons), listSheet(newId(), title), ...sheets] };
      const result = addDrawing(ctx.store, drawing);
      if (!result.ok) return answer(result.refusal);
      return { drawing: result.drawing, parts: parts.length, ...(tooMany ? { tooManyParts: true } : {}), unplaced: numbers.unplaced, ...(numbers.problem === undefined ? {} : { numbersProblem: numbers.problem }), ...(own?.defaults.templateDamaged ? { templateIgnored: true } : {}) };
    } finally {
      own?.release();
    }
  };
  try {
    return await service.making(work);
  } catch (error) {
    return unavailable(error);
  }
}

// ------------------------------------------------------------------------------------------------ parameters

const theSheet = string({ minLength: 1, description: "Id of the sheet (\"z13\")." });
const share = number({ min: 0, max: 1 });
const balloonId = string({ minLength: 1, description: "Id of the number (\"z30\")." });
const calloutId = string({ minLength: 1, description: "Id of the note (\"z31\")." });
const balloonPlace = object(
  { side: oneOf(SIDES), offset: paperMm, shift: paperMm },
  { description: "Where the circle stands: the side of the view, how far from its edge, and how far from its middle along that side, in mm of paper." },
);
const spotParam = object(
  {
    kind: oneOf(["edge", "outline", "cut"] as const, { description: "edge: an edge (edge). outline: the outline of a curved face (face). cut: where a section cuts through a face (face)." }),
    at: bodyRef,
    edge: optional(string({ minLength: 1 })),
    face: optional(string({ minLength: 1 })),
  },
  { description: "The line of the view the note points at." },
);
type SpotInput = { kind: "edge" | "outline" | "cut"; at: { body: string; path?: string[] }; edge?: string; face?: string };

function toSpot(p: SpotInput): DrawingCalloutSpot {
  const at = refOf(p.at);
  if (p.kind === "edge") return p.edge ? { kind: "edge", at, edge: p.edge } : missingField("spot", "edge");
  return p.face ? { kind: p.kind, at, face: p.face } : missingField("spot", "face");
}

/** A note is never empty: taking its text away means deleting it. */
const calloutText = (value: string): DrawingRefusal | null => (value.trim() === "" ? { reason: "text", error: "hidden", field: "text", limit: MAX_DRAWING_TEXT_CHARS } : textRefusal(value, "text"));

const partIn = (drawing: Drawing, part: string): DrawingPart | DrawingRefusal => drawing.parts?.find((x) => x.id === part) ?? { reason: "not_found", kind: "part", id: part };

const noParts = (): never => fail("refused", "The drawing has no parts list yet.", { reason: "drawing", drawing: "noParts" });

/** The drawing with other parts: numbers of a part that is gone go with it, on every sheet, and what a list leaves out goes with the list. */
function withParts(drawing: Drawing, parts: readonly DrawingPart[] | undefined): Drawing {
  const left = new Set((parts ?? []).map((x) => x.id));
  const sheets = drawing.sheets.map((s): DrawingSheet => {
    if (!s.balloons?.some((b) => !left.has(b.part))) return s;
    const balloons = s.balloons.filter((b) => left.has(b.part));
    return withField(s, "balloons", balloons.length ? balloons : undefined);
  });
  const next = withField({ ...drawing, sheets }, "parts", parts?.length ? [...parts] : undefined);
  return next.parts ? next : withField(next, "leftOut", undefined);
}

/**
 * The sheets of accepted rows whose body is gone and no longer named by the row: they go on with the first body the row has now. A sheet whose body is still there stays with
 * it, also when that has become another part.
 */
function withSheetsOfRows(service: DrawingService, before: Drawing, next: Drawing): Drawing {
  let changed = false;
  const sheets = next.sheets.map((s): DrawingSheet => {
    if (s.target?.kind !== "body" || service.hasBodies(s.target)) return s;
    const { body } = s.target;
    const row = before.parts?.find((x) => x.bodies.includes(body));
    const now = row && next.parts?.find((x) => x.id === row.id);
    if (!now || now.bodies.includes(body)) return s;
    changed = true;
    return { ...s, target: { kind: "body", body: now.bodies[0]! } };
  });
  return changed ? { ...next, sheets } : next;
}

// ------------------------------------------------------------------------------------------------ the commands

export function defineDrawingSheetCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.sheet.add",
    title: "commands.drawing.sheet.add",
    available: needsNoOpenSketch,
    params: object({
      id,
      body: optional(string({ minLength: 1, description: "Draw this single body, with views and automatic dimensions." })),
      component: optional(string({ minLength: 1, description: "Draw this component with everything in it. Without component and body: an empty sheet for what the drawing shows." })),
      list: optional(boolean({ description: "The parts list instead. A drawing has one; drawing.parts.make also gives the parts their numbers." })),
      name: optional(drawingName("Name of the sheet.")),
      after: optional(string({ minLength: 1, description: "Id of the sheet it comes after. Default: the last one." })),
      paper: optional(oneOf(PAPERS)),
      landscape: optional(boolean()),
      size: optional(paperSizeParam),
    }),
    run: async (ctx, p) => {
      if ([p.body, p.component, p.list || undefined].filter((x) => x !== undefined).length > 1) return failParams([{ path: "body", message: "Give a component, a body or list, not several.", code: "fields" }]);
      const drawing = drawingOf(ctx, p.id);
      const after = p.after === undefined ? undefined : check(findSheet(drawing, p.after)).id;
      const name = p.name?.trim();
      const bad = name === undefined ? null : drawingNameRefusal(name);
      if (bad) return answer(bad);
      if (p.list && drawing.sheets.some((s) => s.list)) return answer({ reason: "list_exists" });
      if (drawing.sheets.length >= MAX_DRAWING_SHEETS) return answer({ reason: "too_many", what: "sheets", limit: MAX_DRAWING_SHEETS });
      const doc = ctx.store.getSnapshot();
      const newId = (): string => ctx.store.newId("z");
      const title = drawing.sheets[0]!.title;
      let made: DrawingSheet;
      if (p.list) made = listSheet(newId(), title);
      else {
        const { title: _title, material: _material, edges: _edges, ...kept } = title;
        if (p.body !== undefined || p.component !== undefined) {
          const target: DrawingTarget = p.body !== undefined ? { kind: "body", body: p.body } : { kind: "component", component: p.component! };
          const known = target.kind === "body" ? doc.components.some((c) => c.bodies.some((b) => b.id === target.body)) : componentOf(doc, target.component) !== undefined;
          if (!known) return answer({ reason: "not_found", kind: target.kind, id: target.kind === "body" ? target.body : target.component });
          const service = serviceOf(ctx), leftOut = hiddenRefs(doc, target);
          const measured = await measureTarget(service, target, leftOut);
          unchanged(ctx.store, doc);
          if (measured.entries.length === 0) return answer({ reason: "nothing_to_draw" });
          const input: NewSheetOptions = { ...sheetInput(service, doc, drawing, measured), leftOut, newId };
          const auto = makeSheet(input);
          const same = JSON.stringify(target) === JSON.stringify(drawing.target);
          made = { ...auto, title: kept, ...(same ? {} : { target }) };
          const paper = paperOf(made, p);
          if (paper.paper !== made.paper || paper.landscape !== made.landscape || paper.size) made = renewSheet(onPaper(made, paper), input);
        } else {
          const paper = paperOf({ paper: "A3", landscape: true }, p);
          made = { id: newId(), ...paper, ...(zonesByDefault(paper.paper, paper.landscape, paper.size) ? { zones: true } : {}), views: [], dimensions: [], title: kept, notes: [] };
        }
      }
      const sheet: DrawingSheet = name === undefined ? made : { ...made, name };
      const result = editDrawing(ctx.store, p.id, (d) => {
        const at = after === undefined ? d.sheets.length : d.sheets.findIndex((s) => s.id === after) + 1;
        return { ...d, sheets: [...d.sheets.slice(0, at), sheet, ...d.sheets.slice(at)] };
      });
      return { ...done(result), sheet: sheet.id };
    },
  });

  registry.define({
    id: "drawing.sheet.addExploded",
    title: "commands.drawing.sheet.addExploded",
    available: needsNoOpenSketch,
    params: object({
      id,
      amount: optional(number({ min: 0, max: 1, description: "How far the parts are moved apart: 0 together, 1 all the way. Default: 1." })),
      guides: optional(boolean({ description: "Thin lines show the ways of the parts. Default: true." })),
      name: optional(drawingName("Name of the sheet.")),
      after: optional(string({ minLength: 1, description: "Id of the sheet it comes after. Default: the first one that shows everything." })),
      paper: optional(oneOf(PAPERS.filter((x) => x !== "custom"))),
      landscape: optional(boolean()),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const name = p.name?.trim();
      const bad = name === undefined ? null : drawingNameRefusal(name);
      if (bad) return answer(bad);
      const main = mainSheet(drawing), listed = drawing.sheets.some((s) => s.list);
      const after = p.after === undefined ? (main ?? drawing.sheets.at(-1)!).id : check(findSheet(drawing, p.after)).id;
      if (drawing.sheets.length + (listed ? 1 : 2) > MAX_DRAWING_SHEETS) return answer({ reason: "too_many", what: "sheets", limit: MAX_DRAWING_SHEETS });
      const before = ctx.store.getSnapshot(), service = serviceOf(ctx), newId = (): string => ctx.store.newId("z");
      const work = async (signal: AbortSignal) => {
        const leftOut = leftOutOfList(drawing), { title } = drawing.sheets[0]!, { title: _title, material: _material, edges: _edges, ...kept } = title;
        const paper = p.paper ?? "A3", landscape = p.landscape ?? true;
        const view: DrawingView = { id: newId(), kind: "pictorial", explode: newExplode(p), shown: [], omitted: leftOut.map((at) => ({ kind: "body", at })), sight: [] };
        const sheet: DrawingSheet = { id: newId(), ...(name === undefined ? {} : { name }), paper, landscape, ...(zonesByDefault(paper, landscape) ? { zones: true } : {}), views: [view], dimensions: [], title: kept, notes: [] };
        await needsParts(ctx, drawing, sheet, view.explode!);
        const found = await partsOf(ctx, drawing, signal);
        const parts = drawing.parts ?? makeParts(found.bodies, found.equal, newId);
        if (!parts) return answer({ reason: "nothing_to_draw" });
        const draft: Drawing = { ...drawing, parts, leftOut };
        const numbers = await numbersIfPossible(ctx, draft, sheet, found, signal);
        if (signal.aborted) return unavailable(new DrawingUnavailable({ code: "cancelled", cause: "Cancelled by the user." }));
        unchanged(ctx.store, before);
        const result = editDrawing(ctx.store, p.id, (d) => {
          const at = d.sheets.findIndex((s) => s.id === after) + 1;
          const made = [withNumbers(sheet, numbers.balloons), ...(listed ? [] : [listSheet(newId(), title)])];
          return { ...d, parts, leftOut, sheets: [...d.sheets.slice(0, at), ...made, ...d.sheets.slice(at)] };
        });
        return { ...done(result), sheet: sheet.id, view: view.id, unplaced: numbers.unplaced, ...(numbers.problem === undefined ? {} : { numbersProblem: numbers.problem }) };
      };
      try {
        return await service.making(work);
      } catch (error) {
        return unavailable(error);
      }
    },
  });

  registry.define({
    id: "drawing.sheet.remove",
    title: "commands.drawing.sheet.remove",
    available: needsNoOpenSketch,
    params: object({ id, sheet: theSheet }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = findSheet(d, p.sheet);
          if (isRefusal(sheet)) return sheet;
          return d.sheets.length === 1 ? { reason: "last_sheet" } : { ...d, sheets: d.sheets.filter((s) => s.id !== sheet.id) };
        }),
      ),
  });

  registry.define({
    id: "drawing.sheet.rename",
    title: "commands.drawing.sheet.rename",
    available: needsNoOpenSketch,
    params: object({ id, sheet: theSheet, name: nullable(drawingName("The new name; spaces around it are dropped."), { description: "null: no name of its own, the program names it by what it shows." }) }),
    run: (ctx, p) => {
      const name = p.name?.trim();
      return done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = findSheet(d, p.sheet);
          if (isRefusal(sheet)) return sheet;
          return (name === undefined ? null : drawingNameRefusal(name)) ?? withSheet(d, withField(sheet, "name", name));
        }),
      );
    },
  });

  registry.define({
    id: "drawing.sheet.move",
    title: "commands.drawing.sheet.move",
    available: needsNoOpenSketch,
    params: object({ id, sheet: theSheet, to: number({ integer: true, min: 0, max: MAX_DRAWING_SHEETS - 1, description: "Its new place, from 0; behind the last one it becomes the last." }) }),
    run: (ctx, p) =>
      done(
        editDrawing(ctx.store, p.id, (d) => {
          const sheet = findSheet(d, p.sheet);
          if (isRefusal(sheet)) return sheet;
          const others = d.sheets.filter((s) => s.id !== sheet.id);
          return { ...d, sheets: [...others.slice(0, p.to), sheet, ...others.slice(p.to)] };
        }),
      ),
  });

  registry.define({
    id: "drawing.parts.make",
    title: "commands.drawing.parts.make",
    available: needsNoOpenSketch,
    params: object({
      id,
      numbers: optional(boolean({ description: "Also set the numbers on the first sheet that shows everything. Default: true." })),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      if (drawing.parts && drawing.sheets.some((s) => s.list)) return answer({ reason: "list_exists" });
      const before = ctx.store.getSnapshot();
      const service = serviceOf(ctx);
      const work = async (signal: AbortSignal) => {
        const found = await partsOf(ctx, drawing, signal);
        // Parts that were numbered before keep their numbers when the sheet of the list is made again.
        const parts = drawing.parts ?? makeParts(found.bodies, found.equal, () => ctx.store.newId("z"));
        if (!parts) return answer({ reason: "nothing_to_draw" });
        const main = mainSheet(drawing);
        const leftOut = leftOutOfList(drawing);
        const draft = { ...drawing, parts, leftOut };
        const numbers = main && p.numbers !== false ? await numbersIfPossible(ctx, draft, main, found, signal) : { balloons: [], unplaced: [] };
        unchanged(ctx.store, before);
        const result = editDrawing(ctx.store, p.id, (d) => {
          const next = main ? withSheet({ ...d, parts, leftOut }, withNumbers(main, numbers.balloons)) : { ...d, parts, leftOut };
          if (next.sheets.some((s) => s.list)) return next;
          const at = main ? next.sheets.findIndex((s) => s.id === main.id) + 1 : 1;
          return { ...next, sheets: [...next.sheets.slice(0, at), listSheet(ctx.store.newId("z"), next.sheets[0]!.title), ...next.sheets.slice(at)] };
        });
        return { ...done(result), unplaced: numbers.unplaced, ...("problem" in numbers && numbers.problem !== undefined ? { numbersProblem: numbers.problem } : {}) };
      };
      try {
        return await service.making(work);
      } catch (error) {
        return unavailable(error);
      }
    },
  });

  registry.define({
    id: "drawing.parts.accept",
    title: "commands.drawing.parts.accept",
    available: needsNoOpenSketch,
    params: object({
      id,
      rows: optional(array(string({ minLength: 1 }), { minItems: 1, description: "The keys of the rows whose change is accepted. Absent: every row." })),
      numbers: optional(boolean({ description: "Also set the numbers of new parts on the first sheet that shows everything, if it has numbers. Default: true." })),
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const stored = drawing.parts ?? noParts();
      const before = ctx.store.getSnapshot();
      const found = await partsOf(ctx, drawing);
      const list = listRows({ parts: stored, ...found });
      const missing = p.rows?.find((key) => !list.rows.some((r: ListRow) => r.key === key));
      if (missing !== undefined) return answer({ reason: "not_found", kind: "part", id: missing });
      const parts = acceptRows(stored, list, p.rows ? new Set(p.rows) : "all", () => ctx.store.newId("z"));
      const next = withSheetsOfRows(serviceOf(ctx), drawing, withParts(drawing, parts));
      const main = mainSheet(next);
      const fresh = parts?.some((x) => !stored.some((o) => o.id === x.id)) === true;
      const numbers = fresh && main?.balloons?.length && p.numbers !== false ? await numbersIfPossible(ctx, next, main, found) : { balloons: [], unplaced: [] };
      unchanged(ctx.store, before);
      const result = editDrawing(ctx.store, p.id, () => (main ? withSheet(next, withNumbers(main, numbers.balloons)) : next));
      const withoutSheet = next.parts ? rowsWithoutSheet(next, listRows({ parts: next.parts, ...found }).rows).map((r) => ({ part: r.part, number: r.number })) : [];
      return { ...done(result), unplaced: numbers.unplaced, withoutSheet };
    },
  });

  registry.define({
    id: "drawing.parts.edit",
    title: "commands.drawing.parts.edit",
    available: needsNoOpenSketch,
    params: object({
      id,
      part: string({ minLength: 1, description: "Id of the row (\"z25\")." }),
      name: optional(nullable(drawingName("What the row is called."), { description: "null: the name of its first body." })),
      off: optional(boolean({ description: "Leave the row out of the list, and its number off the sheets. Its number stays its own." })),
    }),
    run: (ctx, p) => {
      const name = p.name?.trim();
      return done(
        editDrawing(ctx.store, p.id, (d) => {
          const part = partIn(d, p.part);
          if (isRefusal(part)) return part;
          const bad = name === undefined ? null : drawingNameRefusal(name);
          if (bad) return bad;
          let next = p.name === undefined ? part : withField(part, "name", name);
          if (p.off !== undefined) next = withField(next, "off", p.off ? true : undefined);
          return { ...d, parts: d.parts!.map((x) => (x.id === part.id ? next : x)) };
        }),
      );
    },
  });

  registry.define({
    id: "drawing.balloon.add",
    title: "commands.drawing.balloon.add",
    available: needsNoOpenSketch,
    params: object({ id, sheet: sheetId }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(findSheet(drawing, p.sheet));
      if (sheet.list) return answer({ reason: "not_on_list" });
      if (!drawing.parts) return noParts();
      const before = ctx.store.getSnapshot();
      try {
        const numbers = await numbersFor(ctx, drawing, sheet, await partsOf(ctx, drawing));
        unchanged(ctx.store, before);
        return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, withNumbers(sheet, numbers.balloons)))), unplaced: numbers.unplaced };
      } catch (error) {
        return unavailable(error);
      }
    },
  });

  const editBalloons = (ctx: CommandContext, drawingId: string, balloon: string, change: (b: DrawingBalloon) => DrawingBalloon | null) =>
    done(
      editDrawing(ctx.store, drawingId, (d) => {
        const sheet = sheetOfBalloon(d, balloon);
        if (isRefusal(sheet)) return sheet;
        const balloons = sheet.balloons!.flatMap((b) => (b.id === balloon ? (change(b) ?? []) : [b]));
        return withSheet(d, withField(sheet, "balloons", balloons.length ? balloons : undefined));
      }),
    );

  registry.define({
    id: "drawing.balloon.move",
    title: "commands.drawing.balloon.move",
    available: needsNoOpenSketch,
    params: object({
      id,
      balloon: balloonId,
      place: optional(balloonPlace),
      tip: optional(nullable(object({ u: share, v: share }, { description: "Where on the body its line ends, as shares of the outline of the body in the view." }), { description: "null: at a place of it that is seen." })),
    }),
    run: (ctx, p) =>
      editBalloons(ctx, p.id, p.balloon, (b) => {
        const next = { ...b, ...(p.place ? { place: p.place } : {}) };
        const moved = p.tip === undefined ? next : withField(next, "tip", p.tip ?? undefined);
        return JSON.stringify(moved) === JSON.stringify(b) ? b : withField(moved, "automatic", undefined);
      }),
  });

  registry.define({
    id: "drawing.balloon.delete",
    title: "commands.drawing.balloon.delete",
    available: needsNoOpenSketch,
    params: object({ id, balloon: balloonId }),
    run: (ctx, p) => editBalloons(ctx, p.id, p.balloon, () => null),
  });

  const text = string({ maxLength: 4 * MAX_DRAWING_TEXT_CHARS, description: "One line." });
  /** The line a note points at, with the way to its body. */
  const placedSpot = (ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, spot: SpotInput): DrawingCalloutSpot => {
    const line = toSpot(spot);
    const [placed] = linesWithPaths([{ kind: "body" as const, at: line.at }], ctx.store.getSnapshot(), drawing, sheet);
    return { ...line, at: placed!.at };
  };

  registry.define({
    id: "drawing.callout.add",
    title: "commands.drawing.callout.add",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, spot: spotParam, share: number({ min: 0, max: 1, description: "Where along the line: 0 at its beginning, 1 at its end." }), text, to: point }),
    run: (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      const view: DrawingView = check(findView(sheet, p.view));
      const bad = calloutText(p.text);
      if (bad) return answer(bad);
      const callout: DrawingCallout = { id: ctx.store.newId("z"), view: view.id, spot: placedSpot(ctx, drawing, sheet, p.spot), share: p.share, text: p.text.trim(), to: p.to };
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, callouts: [...(sheet.callouts ?? []), callout] }))), callout };
    },
  });

  const editCallouts = (ctx: CommandContext, drawingId: string, callout: string, change: (c: DrawingCallout, d: Drawing, sheet: DrawingSheet) => DrawingCallout | null) =>
    done(
      editDrawing(ctx.store, drawingId, (d) => {
        const sheet = sheetOfCallout(d, callout);
        if (isRefusal(sheet)) return sheet;
        const callouts = sheet.callouts!.flatMap((c) => (c.id === callout ? (change(c, d, sheet) ?? []) : [c]));
        return withSheet(d, withField(sheet, "callouts", callouts.length ? callouts : undefined));
      }),
    );

  registry.define({
    id: "drawing.callout.edit",
    title: "commands.drawing.callout.edit",
    available: needsNoOpenSketch,
    params: object({ id, callout: calloutId, spot: optional(spotParam), share: optional(share), text: optional(text), to: optional(point) }),
    run: (ctx, p) => {
      const bad = p.text === undefined ? null : calloutText(p.text);
      if (bad) return answer(bad);
      return editCallouts(ctx, p.id, p.callout, (c, d, sheet) => ({
        ...c,
        ...(p.spot ? { spot: placedSpot(ctx, d, sheet, p.spot) } : {}),
        ...(p.share === undefined ? {} : { share: p.share }),
        ...(p.text === undefined ? {} : { text: p.text.trim() }),
        ...(p.to ? { to: p.to } : {}),
      }));
    },
  });

  registry.define({
    id: "drawing.callout.delete",
    title: "commands.drawing.callout.delete",
    available: needsNoOpenSketch,
    params: object({ id, callout: calloutId }),
    run: (ctx, p) => editCallouts(ctx, p.id, p.callout, () => null),
  });
}
