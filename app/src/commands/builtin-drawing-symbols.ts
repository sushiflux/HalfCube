// The commands for tolerance frames, datum letters and surface signs on a sheet. A symbol points at a line of a view and follows it; how far that line reaches is kept,
// so that a change of the part is shown instead of being taken over unseen. Each call is one undo step.
import type { Drawing, DrawingSheet, DrawingView } from "../document/types.ts";
import type { DrawingCalloutSpot, DrawingDatumSymbol, DrawingFrameSymbol, DrawingSurfaceSymbol, DrawingSymbol } from "../engine/generated/protocol.ts";
import { nextDatumLetter } from "../drawing/symbols/words.ts";
import { reachOf } from "../drawing/symbols/sheet.ts";
import { TOLERANCE_SIGNS } from "../drawing/symbols/glyphs.ts";
import { editDrawing, findView, isRefusal, sheetOfSymbol, sheetOfView, withSheet } from "../model/drawing-edit.ts";
import { answer, bodyRef, check, done, drawingOf, id, linesWithPaths, needsDimensionView, picturedView, point, refOf, refuse, serviceOf, unchanged, viewId, withField } from "./builtin-drawing-common.ts";
import { needsNoOpenSketch } from "./common.ts";
import { array, boolean, number, object, oneOf, optional, string } from "./params.ts";
import { failParams, type CommandContext, type CommandRegistry } from "./registry.ts";

const symbolId = string({ minLength: 1, description: "Id of the symbol (\"z41\")." });
const spotParam = object(
  {
    kind: oneOf(["edge", "outline", "cut"] as const, { description: "edge: an edge (edge). outline: the outline of a curved face (face). cut: where a section cuts through a face (face)." }),
    at: bodyRef,
    edge: optional(string({ minLength: 1 })),
    face: optional(string({ minLength: 1 })),
  },
  { description: "The line of the view the symbol points at." },
);
type SpotInput = { kind: "edge" | "outline" | "cut"; at: { body: string; path?: string[] }; edge?: string; face?: string };

const share = number({ min: 0, max: 1, description: "Where along the line: 0 at its beginning, 1 at its end." });

/** What a symbol says; which fields count follows from its kind. */
const SAYS = {
  sign: optional(oneOf(TOLERANCE_SIGNS, { description: "Frame: what is toleranced." })),
  value: optional(number({ min: 0, max: 10_000_000, description: "Frame: the tolerance in mm. Surface: the roughness in µm. Above 0." })),
  round: optional(boolean({ description: "Frame: the zone is round, so a diameter sign stands before the value." })),
  datums: optional(array(string({ minLength: 1, maxLength: 2 }), { maxItems: 3, description: "Frame: the letters of the datums in their order." })),
  letter: optional(string({ minLength: 1, maxLength: 2, description: "Datum: one or two letters from A to Z. Absent when adding: the next free one." })),
  axis: optional(boolean({ description: "Frame and datum: meant is the axis or middle plane, not the surface; the symbol then sits at the dimension of the feature." })),
  process: optional(oneOf(["any", "removed", "kept"] as const, { description: "Surface: any process, material has to be removed, or none may be removed." })),
  parameter: optional(oneOf(["Ra", "Rz"] as const, { description: "Surface: what value measures; takes the place of a text." })),
  text: optional(string({ maxLength: 200, description: "Surface: free text instead of a parameter with its value." })),
  older: optional(boolean({ description: "Surface: the older sign without the bar." })),
};

interface Said {
  sign?: DrawingFrameSymbol["sign"];
  value?: number;
  round?: boolean;
  datums?: string[];
  letter?: string;
  axis?: boolean;
  process?: DrawingSurfaceSymbol["process"];
  parameter?: "Ra" | "Rz";
  text?: string;
  older?: boolean;
}

const FIELDS: Record<DrawingSymbol["kind"], readonly (keyof Said)[]> = {
  frame: ["sign", "value", "round", "datums", "axis"],
  datum: ["letter", "axis"],
  surface: ["process", "parameter", "value", "text", "older"],
};

const invalid = (path: string, message: string): never => failParams([{ path, message }]);

/** A field that belongs to another kind of symbol is a mistake of the caller and is not dropped. */
function ofItsKind(kind: DrawingSymbol["kind"], said: Said): void {
  for (const key of Object.keys(SAYS) as (keyof Said)[]) if (said[key] !== undefined && !FIELDS[kind].includes(key)) invalid(key, `A ${kind} symbol has no "${key}".`);
}

type Without<T, K extends keyof T> = Omit<T, K>;

function frameSays(was: Without<DrawingFrameSymbol, never>, said: Said): DrawingFrameSymbol {
  const next: DrawingFrameSymbol = { ...was, ...(said.sign ? { sign: said.sign } : {}), ...(said.value === undefined ? {} : { value: said.value }) };
  const round = said.round === undefined ? next.round : said.round || undefined;
  const datums = said.datums === undefined ? next.datums : said.datums.length ? said.datums.map((d) => d.trim()) : undefined;
  const axis = said.axis === undefined ? next.axis : said.axis || undefined;
  return withField(withField(withField(next, "round", round), "datums", datums), "axis", axis);
}

function datumSays(was: DrawingDatumSymbol, said: Said): DrawingDatumSymbol {
  const next: DrawingDatumSymbol = { ...was, ...(said.letter === undefined ? {} : { letter: said.letter.trim() }) };
  return withField(next, "axis", said.axis === undefined ? next.axis : said.axis || undefined);
}

function surfaceSays(was: DrawingSurfaceSymbol, said: Said): DrawingSurfaceSymbol {
  if (said.text !== undefined && (said.parameter !== undefined || said.value !== undefined)) invalid("text", "A surface sign has either a text or a parameter with its value.");
  let next: DrawingSurfaceSymbol = { ...was, ...(said.process ? { process: said.process } : {}) };
  if (said.text !== undefined) {
    const { parameter: _parameter, value: _value, ...rest } = next;
    next = { ...rest, text: said.text.trim() };
  } else if (said.parameter !== undefined || said.value !== undefined) {
    const { text: _text, ...rest } = next;
    const parameter = said.parameter ?? rest.parameter, value = said.value ?? rest.value;
    if (parameter === undefined || value === undefined) invalid(parameter === undefined ? "parameter" : "value", "A parameter and its value go together.");
    next = { ...rest, parameter: parameter!, value: value! };
  }
  return withField(next, "older", said.older === undefined ? next.older : said.older || undefined);
}

const saying = (symbol: DrawingSymbol, said: Said): DrawingSymbol =>
  symbol.kind === "frame" ? frameSays(symbol, said) : symbol.kind === "datum" ? datumSays(symbol, said) : surfaceSays(symbol, said);

/** The symbol pointing at a line, with the way to its body and how far the line reaches now. The line has to be seen in the view. */
async function attached(ctx: CommandContext, drawing: Drawing, sheet: DrawingSheet, view: DrawingView, input: SpotInput): Promise<{ spot: DrawingCalloutSpot; was?: number }> {
  const line = toSpot(input);
  const [placed] = linesWithPaths([{ kind: "body" as const, at: line.at }], ctx.store.getSnapshot(), drawing, sheet);
  const spot: DrawingCalloutSpot = { ...line, at: placed!.at };
  const before = ctx.store.getSnapshot();
  const { frame, input: pictured } = await picturedView(serviceOf(ctx), drawing, sheet, view);
  const reach = frame.whole ? reachOf(spot, frame.whole, pictured.answers.bodies) : null;
  unchanged(ctx.store, before);
  if (reach === null) return refuse("symbolNoLine");
  // A line without a length of its own has nothing that could change.
  return { spot, ...(reach > 0 ? { was: reach } : {}) };
}

function toSpot(p: SpotInput): DrawingCalloutSpot {
  const at = refOf(p.at);
  if (p.kind === "edge") return p.edge ? { kind: "edge", at, edge: p.edge } : invalid("spot.edge", "An edge needs its name.");
  return p.face ? { kind: p.kind, at, face: p.face } : invalid("spot.face", "An outline and a cut need their face.");
}

/** A new symbol with what has to be said for its kind. */
function fresh(base: Pick<DrawingSymbol, "id" | "view" | "spot" | "share" | "to" | "was">, kind: DrawingSymbol["kind"], said: Said, drawing: Drawing): DrawingSymbol {
  if (kind === "datum") return datumSays({ ...base, kind, letter: nextDatumLetter(drawing) }, said);
  if (kind === "frame") {
    if (!said.sign) invalid("sign", "A frame needs its sign.");
    if (said.value === undefined) invalid("value", "A frame needs its value.");
    return frameSays({ ...base, kind, sign: said.sign!, value: said.value! }, said);
  }
  const words = said.text !== undefined;
  if (!words && (said.parameter === undefined || said.value === undefined)) invalid("parameter", "A surface sign needs a parameter with its value, or a text.");
  return surfaceSays({ ...base, kind, process: said.process ?? "any" }, said);
}

export function defineDrawingSymbolCommands(registry: CommandRegistry): void {
  registry.define({
    id: "drawing.symbol.add",
    title: "commands.drawing.symbol.add",
    available: needsNoOpenSketch,
    params: object({ id, view: viewId, spot: spotParam, share, to: point, kind: oneOf(["frame", "datum", "surface"] as const), ...SAYS }),
    run: async (ctx, p) => {
      const drawing = drawingOf(ctx, p.id);
      const sheet = check(sheetOfView(drawing, p.view));
      needsDimensionView(sheet, p.view);
      ofItsKind(p.kind, p);
      const view: DrawingView = check(findView(sheet, p.view));
      const at = await attached(ctx, drawing, sheet, view, p.spot);
      const symbol = fresh({ id: ctx.store.newId("z"), view: view.id, share: p.share, to: p.to, ...at }, p.kind, p, drawing);
      return { ...done(editDrawing(ctx.store, p.id, (d) => withSheet(d, { ...sheet, symbols: [...(sheet.symbols ?? []), symbol] }))), symbol };
    },
  });

  const editSymbols = (ctx: CommandContext, drawingId: string, symbol: string, change: (s: DrawingSymbol) => DrawingSymbol | null) =>
    done(
      editDrawing(ctx.store, drawingId, (d) => {
        const sheet = sheetOfSymbol(d, symbol);
        if (isRefusal(sheet)) return sheet;
        const symbols = sheet.symbols!.flatMap((s) => (s.id === symbol ? (change(s) ?? []) : [s]));
        return withSheet(d, withField(sheet, "symbols", symbols.length ? symbols : undefined));
      }),
    );

  /** The symbol and its sheet and view. */
  const found = (ctx: CommandContext, drawingId: string, symbol: string) => {
    const drawing = drawingOf(ctx, drawingId);
    const sheet = check(sheetOfSymbol(drawing, symbol));
    const own = sheet.symbols!.find((s) => s.id === symbol) ?? answer({ reason: "not_found", kind: "symbol", id: symbol });
    return { drawing, sheet, own, view: check(findView(sheet, own.view)) };
  };

  registry.define({
    id: "drawing.symbol.set",
    title: "commands.drawing.symbol.set",
    available: needsNoOpenSketch,
    params: object({ id, symbol: symbolId, spot: optional(spotParam), share: optional(share), to: optional(point), ...SAYS }),
    run: async (ctx, p) => {
      const { drawing, sheet, own, view } = found(ctx, p.id, p.symbol);
      ofItsKind(own.kind, p);
      // Hung on another line: what it reached is that of the new one.
      const at = p.spot ? await attached(ctx, drawing, sheet, view, p.spot) : null;
      return editSymbols(ctx, p.id, p.symbol, (s) => {
        const moved: DrawingSymbol = { ...saying(s, p), ...(p.share === undefined ? {} : { share: p.share }), ...(p.to ? { to: p.to } : {}) };
        return at ? withField({ ...moved, spot: at.spot }, "was", at.was) : moved;
      });
    },
  });

  registry.define({
    id: "drawing.symbol.confirm",
    title: "commands.drawing.symbol.confirm",
    available: needsNoOpenSketch,
    params: object({ id, symbol: symbolId }),
    run: async (ctx, p) => {
      const { drawing, sheet, own, view } = found(ctx, p.id, p.symbol);
      const before = ctx.store.getSnapshot();
      const { frame, input } = await picturedView(serviceOf(ctx), drawing, sheet, view);
      const reach = frame.whole ? reachOf(own.spot, frame.whole, input.answers.bodies) : null;
      unchanged(ctx.store, before);
      if (reach === null) return refuse("symbolNoLine");
      return editSymbols(ctx, p.id, p.symbol, (s) => withField(s, "was", reach > 0 ? reach : undefined));
    },
  });

  registry.define({
    id: "drawing.symbol.delete",
    title: "commands.drawing.symbol.delete",
    available: needsNoOpenSketch,
    params: object({ id, symbol: symbolId }),
    run: (ctx, p) => editSymbols(ctx, p.id, p.symbol, () => null),
  });
}
