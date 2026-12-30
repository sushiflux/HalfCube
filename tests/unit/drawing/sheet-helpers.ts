// What the tests of the sheet share: words, the measure of the real fonts, the input of a sheet for a stored model, and the geometry of a finished scene.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "../../../config/build-info.ts";
import { isPlainView } from "../../../app/src/document/drawings.ts";
import type { Drawing, DrawingSheet, DrawingView, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { makeSheet } from "../../../app/src/drawing/auto.ts";
import { openingNamer } from "../../../app/src/drawing/names.ts";
import { textMeasure } from "../../../app/src/drawing/pdf/font.ts";
import { catalogues } from "../../../app/src/i18n/core.ts";
import type { Part } from "./generated-parts.ts";
import { sheetNumber } from "../../../app/src/drawing/text.ts";
import type { AnchorAnswers, SheetInput, SheetScene, SheetWords, ShownBody, ViewLines } from "../../../app/src/drawing/types.ts";
import { drawingAnswers, STORED_VIEWS, type DrawingModel } from "../../fixtures/drawing/drawing-answers.ts";

const font = new Uint8Array(readFileSync(join(repoRoot, "app", "src", "assets", "fonts", "Geist-Variable.woff2")));
export const FONTS = { regular: font, bold: font };
export const measure = textMeasure(FONTS);

export const settings: HalfCubeDocument["settings"] = { lengthUnit: "mm" };
export const format = { settings, decimalComma: true };

export const words: SheetWords = {
  views: { top: "Draufsicht", front: "Vorderansicht", left: "Ansicht von links", right: "Ansicht von rechts", back: "Rückansicht", bottom: "Untersicht", pictorial: "Schrägbild", section: "Schnitt", detail: "Einzelheit", auxiliary: "Hilfsansicht" },
  exploded: "Explosionsansicht",
  halfSection: "Halbschnitt",
  title: {
    title: "Titel", material: "Material", edges: "Kanten", tolerance: "Toleranz, wo nichts angegeben ist", name: "Gezeichnet", date: "Datum", scale: "Maßstab",
    units: "Maße", unitsAre: "in mm", format: "Format", sheet: "Blatt", landscape: "quer", portrait: "hoch",
  },
  table: { number: "Nr.", opening: "Ausschnitt", fromLeft: "ab links", fromFront: "ab vorn", depth: "Tiefe", corners: "Ecken", square: "eckig", size: "Größe" },
  deep: (value) => `${value} tief`,
  through: "durch",
  depthOpen: "Tiefe offen",
  openingsThrough: "Ausschnitte gehen ganz durch.",
  sightEdge: "Sichtkante",
  grain: "Laufrichtung des Dekors",
  grainArrow: "Dekor",
  doubtful: "Nicht alle Linien sind sicher. Bitte am Teil prüfen.",
  noLines: "Diese Ansicht konnte nicht gerechnet werden.",
  tooFine: "Für alle Maße ist das Teil zu fein. Das Wichtigste steht da.",
  unexplained: "Dieses Teil hat schräge oder gewölbte Flächen ohne Maß. Die setzt du selbst.",
  sightSides: (sides) => {
    const names = sides.map((s) => ({ front: "vorn", left: "links", right: "rechts", back: "hinten" })[s]);
    return `${names.length > 1 ? `${names.slice(0, -1).join(", ")} und ${names.at(-1)}` : names[0]} bekantet${names.length < 4 ? ", sonst roh" : ""}`;
  },
  number: (mm) => sheetNumber(mm, settings, true),
};

export function counter(): () => string {
  let n = 0;
  return () => `z${++n}`;
}

export function drawingOf(sheet: DrawingSheet, way: Drawing["way"] = "base"): Drawing {
  return { id: "z900", name: "Zeichnung", target: { kind: "component", component: "root" }, way, sheets: [sheet] };
}

export interface Stored {
  readonly input: SheetInput;
  readonly sheet: DrawingSheet;
}

/** The new sheet of a stored model with its stored answers, the way the program would hold them. */
export function storedSheet(model: DrawingModel, way: Drawing["way"] = "base", change: (sheet: DrawingSheet) => DrawingSheet = (s) => s): Stored {
  const stored = drawingAnswers(model);
  const bodies: readonly ShownBody[] = stored.bodies;
  const facts = stored.answers.facts;
  const extents = stored.answers.anchors.anchors;
  const reach = (axis: "x" | "y" | "z") => {
    const result = stored.anchor({ kind: "extent", axis, end: "low" });
    if (result.state !== "ok" || result.shape.kind !== "range") throw new Error(`no extent along ${axis} among ${extents.length} answers`);
    return result.shape;
  };
  const low = facts?.min ?? { x: reach("x").low, y: reach("y").low, z: reach("z").low };
  const high = facts?.max ?? { x: reach("x").high, y: reach("y").high, z: reach("z").high };
  const sheet = change(makeSheet({ way, bodies, low, high, ...(facts ? { facts } : {}), newId: counter() }));
  return { sheet, input: inputFor(model, sheet, way) };
}

export function inputFor(model: DrawingModel, sheet: DrawingSheet, way: Drawing["way"] = "base"): SheetInput {
  const stored = drawingAnswers(model);
  const views = new Map<string, ViewLines>(
    sheet.views.filter((v) => (STORED_VIEWS as readonly DrawingView["kind"][]).includes(v.kind)).map((v) => [v.id, stored.view(v.kind as (typeof STORED_VIEWS)[number])]),
  );
  const anchors = new Map<string, AnchorAnswers>(
    sheet.dimensions.map((d) => [d.id, { a: stored.anchor(d.a), ...(d.b ? { b: stored.anchor(d.b) } : {}), ...(d.more ? { more: d.more.map((m) => stored.anchor(m)) } : {}) }]),
  );
  return {
    drawing: drawingOf(sheet, way),
    sheet,
    projection: "first",
    answers: { bodies: stored.bodies, views, anchors, ...(stored.answers.facts ? { facts: stored.answers.facts } : {}) },
    defaults: { title: stored.document.components[0]!.name, material: "" },
    words,
    format,
    measure,
  };
}

/** The worktop as the chosen design shows it: the marked edges, the grain and a filled title block. */
export function worktopAsShown(sheet: DrawingSheet): DrawingSheet {
  const at = { body: "b900" };
  return {
    ...sheet,
    title: { title: "Arbeitsplatte", material: "Spanplatte, Schichtstoff Eiche hell, 38 mm", tolerance: "± 1 mm", name: "M. Muster", date: "27.12.2026" },
    views: sheet.views.map((v) => (v.kind === "top" ? { ...v, grain: "horizontal" as const, sight: [{ kind: "edge" as const, at, edge: "f2:end:l110" }, { kind: "edge" as const, at, edge: "f2:end:l113" }] } : v)),
  };
}

/** The namer of a stored model whose steps were renamed (`renamed`, by their ids), as a user would do it. */
export function namerOf(model: DrawingModel, renamed: Readonly<Record<string, string>>): NonNullable<SheetInput["openingName"]> {
  const timeline = drawingAnswers(model).document.timeline.map((f) => ({ ...f, name: renamed[f.id] ?? f.name }));
  return openingNamer(timeline, [catalogues.de, catalogues.en]);
}

export const WORKTOP_NAMES = { f4: "Spüle", f7: "Kochfeld" };

export const textsOf = (scene: SheetScene): string[] => scene.marks.flatMap((m) => (m.kind === "text" ? [m.text] : []));

/** The input of a sheet of a generated board. */
export function partInput(part: Part, sheet: DrawingSheet, way: Drawing["way"] = "base"): SheetInput {
  return {
    drawing: drawingOf(sheet, way),
    sheet,
    projection: "first",
    answers: {
      bodies: part.bodies,
      views: new Map(sheet.views.filter(isPlainView).map((v) => [v.id, part.view(v.kind)])),
      anchors: new Map(sheet.dimensions.map((d) => [d.id, { a: part.answer(d.a), ...(d.b ? { b: part.answer(d.b) } : {}), ...(d.more ? { more: d.more.map(part.answer) } : {}) }])),
      facts: part.facts,
    },
    defaults: { title: "Platte", material: "" },
    words,
    format,
    measure,
  };
}
