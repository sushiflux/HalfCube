// The commands for places that are counted from an origin: ordinate dimensions, which are all made in one go, and the tables of holes with a number at each hole. The user
// picks the origin and every hole. Where numbers and tables stand is worked out here, once, when they are made; from then on only the user moves them. A row of a table is
// held against what was last accepted, like a dimension. Each call is one undo step.
import { thingKey } from "../document/drawings.ts";
import type { Drawing, DrawingDimension, DrawingHoleTable, DrawingPoint, DrawingSheet } from "../document/types.ts";
import { MAX_DRAWING_HOLE_ROWS } from "../engine/generated/protocol.ts";
import { isOrdinateRefusal, makeOrdinate, pickedHoles, saidAlready, type Ordinate, type OrdinateRefusal } from "../drawing/by-hand/ordinate.ts";
import { Taken, textBoxOf } from "../drawing/clear.ts";
import type { Ref } from "../drawing/features.ts";
import { frameOf as viewFrameOf, type ViewFrame } from "../drawing/frames.ts";
import { confirmHoleTable, holeTableIssue, holeTablePlace, holeTableSize, newHoleTable, readHoleTable, withoutHoleRow, type HoleTableReading } from "../drawing/hole-table.ts";
import { frameOf } from "../drawing/paper.ts";
import { entryOf } from "../drawing/requests.ts";
import { frameFor, holeSource, holeTableAnswers } from "../drawing/scene.ts";
import { isCutOpen } from "../drawing/seen-anchors.ts";
import type { DrawingService } from "../drawing/service.ts";
import type { SheetInput, SheetScene } from "../drawing/types.ts";
import { editDrawing, findView, isRefusal, sheetOfHoleTable, sheetOfView, withSheet } from "../model/drawing-edit.ts";
import {
  anchorParam,
  answer,
  armField,
  armParam,
  check,
  done,
  drawingOf,
  id,
  isBent,
  measuredIn,
  measuredRefs,
  needsDimensionView,
  point,
  refuse,
  serviceOf,
  sheetNow,
  toAnchor,
  unchanged,
  valueOf,
  viewId,
  withField,
  withPaths,
  type AnchorInput,
  type RefusedWord,
} from "./builtin-drawing-common.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, number, object, optional, string } from "./params.ts";
import { fail, type CommandContext, type CommandRegistry } from "./registry.ts";

const REFUSED: Readonly<Record<Exclude<OrdinateRefusal["reason"], "view" | "tooMany">, RefusedWord>> = { origin: "ordinateOrigin", notHole: "ordinateNotHole", nothing: "ordinateNothing", place: "ordinatePlace" };

/** Says why there are no coordinates; `at`: which of the picked references is meant. */
function refuseOrdinate(refusal: OrdinateRefusal, view: string): never {
  if (refusal.reason === "view") return answer({ reason: "no_dimensions_here", view });
  if (refusal.reason === "tooMany") return answer({ reason: "too_many", what: "holes", limit: MAX_DRAWING_HOLE_ROWS });
  return refuse(REFUSED[refusal.reason], "at" in refusal ? { at: refusal.at } : {});
}

interface Now {
  readonly input: SheetInput;
  readonly scene: SheetScene;
  readonly frame: ViewFrame;
}

/** A view on its sheet as it looks now. */
async function viewNow(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, view: string): Promise<Now> {
  const { input, scene } = await sheetNow(service, drawing, sheet), frame = viewFrameOf(input, scene, view);
  return frame ? { input, scene, frame } : answer({ reason: "nothing_to_draw" });
}

const paperOf = ({ paper, landscape, size }: DrawingSheet) => frameOf(paper, landscape, size);

/** Whether a view shows the table of its openings: the first one from above does, where the sheet has that table. */
const listsOpenings = ({ scene, input }: Now, view: string): boolean =>
  scene.marks.some((m) => m.owner.kind === "table" && m.owner.id === "table") && input.sheet.views.find((v) => v.kind === "top" && !v.off)?.id === view;

/** Refuses a table of holes that the view or the sheet does not take. */
function takesTable(sheet: DrawingSheet, now: Now, view: string, origin: readonly Ref[]): void {
  if (isBent(now.frame.view)) refuse("holeTableOnBend");
  const issue = holeTableIssue(sheet, view, listsOpenings(now, view));
  if (issue === "full") refuse("tooManyHoleTables");
  if (issue) refuse(issue === "there" ? "holeTableThere" : "holeTableOpenings");
  // The side of the whole part is no place of its own: the number of a row would change with any part that is added.
  const outer = origin.findIndex((r) => r.anchor.kind === "extent");
  if (outer >= 0) refuse("ordinateOrigin", { at: outer });
}

/** The sheet without the dimensions the program made that say what the numbers or the table of these holes will say (saidAlready). */
function withoutSame(service: DrawingService, sheet: DrawingSheet, { input, scene, frame }: Now, holes: readonly Ref[], { originX, originY }: Pick<Ordinate, "originX" | "originY">): DrawingSheet {
  const { anchors, bodies } = input.answers;
  const same = saidAlready({
    view: frame.view.id, basis: frame.basis, dimensions: sheet.dimensions, holes, originX, ...(originY ? { originY } : {}),
    endsOf: (dimension) => {
      const found = anchors.get(dimension);
      return found?.a.state === "ok" && found.b?.state === "ok" && scene.dimensions.get(dimension)?.state === "ok" ? { a: found.a.shape, b: found.b.shape } : undefined;
    },
    sameLine: (axis, a, b) => {
      if (thingKey(a) === thingKey(b)) return true;
      const [one, other] = [a, b].map((x) => (x.kind === "extent" ? undefined : entryOf(x.at, bodies)));
      return one !== undefined && one === other && service.onOneLine(bodies[one]!, frame.basis, axis, a, b);
    },
  });
  return same.size ? { ...sheet, dimensions: sheet.dimensions.filter((d) => !same.has(d.id)) } : sheet;
}

/** The table of the picked holes with what is read now as accepted. `sheet`: with everything else that is made in the same step. */
async function newTable(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, view: string, holes: readonly Ref[], { originX, originY }: Pick<Ordinate, "originX" | "originY">, place: DrawingPoint | undefined): Promise<Omit<DrawingHoleTable, "id">> {
  // Threads and depths are looked up only for a sheet that has such a table, so it is read with a draft of it.
  const draft: DrawingHoleTable = {
    id: "draft", view, originX: originX.anchor, ...(originY ? { originY: originY.anchor } : {}), place: { x: 0, y: 0 },
    holes: holes.map((h, i) => ({ number: i + 1, at: h.anchor, was: { x: 0, y: 0 } })),
  };
  const { input } = await viewNow(service, drawing, { ...sheet, holeTables: [...(sheet.holeTables ?? []), draft] }, view);
  const { scene, frame } = await viewNow(service, drawing, sheet, view);
  const made = newHoleTable({ view, originX, originY, holes, basis: frame.basis, source: holeSource(input) }) ?? refuse("ordinateNotHole");
  if (isCutOpen(sheet, view)) {
    const { originState, rows } = readHoleTable(draft, { basis: frame.basis, source: holeSource(input) }, holeTableAnswers(input, draft, frame));
    if (originState === "lost" || rows.some((r) => r.state === "lost")) refuse("symbolNoLine");
  }
  const size = holeTableSize(made.reading, input.words, input.measure);
  return { ...made.table, place: place ?? holeTablePlace(size, paperOf(sheet), new Taken(input.measure, scene.marks), [...scene.views.values()]) };
}

/** What a table says now. */
async function readNow(service: DrawingService, drawing: Drawing, sheet: DrawingSheet, table: DrawingHoleTable): Promise<HoleTableReading> {
  const { input, frame } = await viewNow(service, drawing, sheet, table.view);
  return readHoleTable(table, { basis: frame.basis, source: holeSource(input) }, holeTableAnswers(input, table, frame));
}

const replaceSame = optional(boolean({ description: "Takes away, in the same step, the automatic dimensions of this view that say the same: from the same origin to one of these holes. Default: false." }));
const originParam = array(anchorParam, { minItems: 1, maxItems: 2, description: "What is counted from: one place that has a position in both directions of the view, such as a corner or a hole, or an upright and a level edge." });
const holesParam = array(anchorParam, { minItems: 1, maxItems: 2 * MAX_DRAWING_HOLE_ROWS, description: "The holes or pins, which the view shows as circles, in the order they are to be numbered. One that is named twice counts once." });
const tableId = string({ minLength: 1, description: "Id of the table of holes (\"z45\")." });
const rowNumber = number({ integer: true, min: 1, description: "The number of the hole, as it stands in the table." });

export function defineDrawingCoordinateCommands(registry: CommandRegistry): void {
  /** The picked references with where they are now. */
  const picked = async (ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, p: { origin: AnchorInput[]; refs: AnchorInput[] }): Promise<{ origin: Ref[]; holes: Ref[] }> => {
    const doc = ctx.store.getSnapshot(), placed = (list: AnchorInput[], path: string) => list.map((a, i) => withPaths(toAnchor(a, `${path}.${i}`), doc, drawing, sheet));
    const found = await measuredRefs(serviceOf(ctx), drawing, sheet, [...placed(p.origin, "origin"), ...placed(p.refs, "refs")]);
    return { origin: found.slice(0, p.origin.length), holes: found.slice(p.origin.length) };
  };

  registry.define({
    id: "drawing.dimension.addOrdinate",
    title: "commands.drawing.dimension.addOrdinate",
    available: needsNoOpenSketch,
    params: object({
      id,
      view: viewId,
      origin: originParam,
      refs: holesParam,
      table: optional(boolean({ description: "Also a table of these holes with a number at each of them." })),
      replaceSame,
      arm: armParam,
    }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const old = check(sheetOfView(drawing, p.view));
      needsDimensionView(old, p.view);
      const before = ctx.store.getSnapshot(), service = serviceOf(ctx);
      const { origin, holes } = await picked(ctx, drawing, old, p);
      const now = await viewNow(service, drawing, old, p.view), { input, scene, frame } = now;
      if (p.table) takesTable(old, now, p.view, origin);
      const found = p.replaceSame ? pickedHoles({ basis: frame.basis, origin, holes }) : undefined;
      // The numbers are placed as if those that go had never been there.
      const sheet = found && !isOrdinateRefusal(found) ? withoutSame(service, old, now, found.holes.map((i) => holes[i]!), found) : old;
      const numbers = new Map([...scene.dimensions].map(([key, d]) => [key, d.box]));
      const words = [...scene.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "view" && !m.owner.sign ? [textBoxOf(m, input.measure)] : [])), ...scene.fields.values()];
      const bent = isBent(frame.view), arms = bent ? (p.arm ? [p.arm] : (["first", "second"] as const)) : (["first"] as const);
      const tried = arms.map((arm) => {
        const on = frameFor(frame, armField(arm), input.answers);
        return { arm, made: makeOrdinate({ view: p.view, basis: on.basis, paper: on.papers.model, origin, holes, dimensions: sheet.dimensions, numbers, words, frame: paperOf(sheet), format: input.format, measure: input.measure }) };
      });
      const sets = tried.flatMap(({ arm, made }) => (isOrdinateRefusal(made) ? [] : [{ ...made, dimensions: made.dimensions.map((d): DrawingDimension => ({ id: "", ...d, ...armField(arm) })) }]));
      let set = sets[0];
      if (!set) return refuseOrdinate(tried[0]!.made as OrdinateRefusal, p.view);
      if (bent || isCutOpen(sheet, p.view)) {
        const { draft, readings } = await measuredIn(service, drawing, sheet, sets, (s) => s.dimensions);
        readings.forEach(valueOf);
        set = draft;
      }
      const dimensions = set.dimensions.map((d): DrawingDimension => ({ ...d, id: ctx.store.newId("z") }));
      const next: DrawingSheet = { ...sheet, dimensions: [...sheet.dimensions, ...dimensions] };
      const table = p.table ? { id: ctx.store.newId("z"), ...(await newTable(service, drawing, next, p.view, set.holes.map((i) => holes[i]!), set, undefined)) } : undefined;
      unchanged(ctx.store, before);
      return {
        ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, table ? { ...next, holeTables: [...(sheet.holeTables ?? []), table] } : next))),
        dimensions,
        skipped: [...set.skipped],
        replaced: old.dimensions.length - sheet.dimensions.length,
        ...(table ? { table } : {}),
      };
    },
  });

  registry.define({
    id: "drawing.holeTable.add",
    title: "commands.drawing.holeTable.add",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, origin: originParam, refs: holesParam, replaceSame, place: optional(point) }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const old = check(sheetOfView(drawing, p.view));
      needsDimensionView(old, p.view);
      const before = ctx.store.getSnapshot(), service = serviceOf(ctx);
      const { origin, holes } = await picked(ctx, drawing, old, p);
      const now = await viewNow(service, drawing, old, p.view);
      takesTable(old, now, p.view, origin);
      const found = pickedHoles({ basis: now.frame.basis, origin, holes });
      if (isOrdinateRefusal(found)) return refuseOrdinate(found, p.view);
      const sheet = p.replaceSame ? withoutSame(service, old, now, found.holes.map((i) => holes[i]!), found) : old;
      const table: DrawingHoleTable = { id: ctx.store.newId("z"), ...(await newTable(service, drawing, sheet, p.view, found.holes.map((i) => holes[i]!), found, p.place)) };
      unchanged(ctx.store, before);
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, holeTables: [...(sheet.holeTables ?? []), table] }))), table, skipped: [...found.skipped], replaced: old.dimensions.length - sheet.dimensions.length };
    },
  });

  /** One table changed, or gone with null. */
  const edit = (ctx: CommandContext, drawingId: string, table: string, change: (t: DrawingHoleTable) => DrawingHoleTable | null) =>
    done(
      editDrawing(ctx.store, drawingId, (d) => {
        const sheet = sheetOfHoleTable(d, table);
        if (isRefusal(sheet)) return sheet;
        const tables = sheet.holeTables!.flatMap((t) => (t.id === table ? (change(t) ?? []) : [t]));
        return withSheet(d, withField(sheet, "holeTables", tables.length ? tables : undefined));
      }),
    );
  const noRow = (table: string, row: number): never => fail("not_found", `The table has no hole ${row}.`, { reason: "drawing", kind: "holeTable", id: table, number: row });

  registry.define({
    id: "drawing.holeTable.move",
    title: "commands.drawing.holeTable.move",
    available: needsNoOpenSketch,
    params: object({ id, table: tableId, to: point }),
    run: (ctx, p) => edit(ctx, p.id, p.table, (t) => ({ ...t, place: p.to })),
  });

  registry.define({
    id: "drawing.holeTable.confirm",
    title: "commands.drawing.holeTable.confirm",
    available: needsNoOpenSketch,
    params: object({ id, table: tableId, number: optional(number({ integer: true, min: 1, description: "The hole whose place and size are accepted. Absent: every changed one." })) }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id), sheet = check(sheetOfHoleTable(drawing, p.table)), table = sheet.holeTables!.find((t) => t.id === p.table)!;
      check(findView(sheet, table.view));
      const before = ctx.store.getSnapshot();
      const reading = await readNow(serviceOf(ctx), drawing, sheet, table);
      if (p.number !== undefined) {
        const row = reading.rows.find((r) => r.number === p.number) ?? noRow(p.table, p.number);
        // One that was asked for by name has to be there; of all of them those that changed are accepted and the lost ones are left.
        if (row.state === "lost" || row.state === "unknown") return fail("refused", "The hole or the origin is not there.", { reason: "drawing", drawing: row.state === "lost" ? "lost" : "notBuilt" });
      }
      const rows = p.number === undefined ? reading.rows : reading.rows.map((r) => (r.number === p.number ? r : { ...r, state: "ok" as const }));
      unchanged(ctx.store, before);
      return { ...edit(ctx, p.id, p.table, (t) => confirmHoleTable(t, { ...reading, rows })), confirmed: rows.filter((r) => r.state === "changed").length };
    },
  });

  registry.define({
    id: "drawing.holeTable.removeRow",
    title: "commands.drawing.holeTable.removeRow",
    available: needsNoOpenSketch,
    params: object({ id, table: tableId, number: rowNumber }),
    run: (ctx, p) => edit(ctx, p.id, p.table, (t) => (t.holes.some((h) => h.number === p.number) ? withoutHoleRow(t, p.number) : noRow(p.table, p.number))),
  });

  registry.define({
    id: "drawing.holeTable.delete",
    title: "commands.drawing.holeTable.delete",
    available: needsNoOpenSketch,
    params: object({ id, table: tableId }),
    run: (ctx, p) => edit(ctx, p.id, p.table, () => null),
  });
}
