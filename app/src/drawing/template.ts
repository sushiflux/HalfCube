// What new sheets begin with, as the user kept it: paper, fields, way of dimensioning, the fields of the title block that fit every sheet, and the notes. Values only:
// nothing of one part (title, material, number, revision, date, views, dimensions, scale) is ever in it, and name and logo stay with the program settings.
// The stored text comes from a file anyone can edit: every value is checked, unknown fields are dropped, and one bad value refuses the whole. Pure functions.
import { drawingTextIssue } from "../document/drawings.ts";
import type { Drawing, DrawingSheet, DrawingTitle } from "../document/types.ts";
import { MAX_DRAWING_NOTES, MAX_DRAWING_PAPER_MM, MIN_DRAWING_PAPER_MM } from "../engine/generated/protocol.ts";
import type { SheetTemplate } from "./types.ts";

const VERSION = 1;

/** A record, so that a paper added to the document type does not compile until it is listed here. */
const PAPERS: Readonly<Record<DrawingSheet["paper"], true>> = {
  A0: true, A1: true, A2: true, A3: true, A4: true, A5: true, ansiA: true, ansiB: true, ansiC: true, ansiD: true, ansiE: true,
  legal: true, archA: true, archB: true, archC: true, archD: true, archE: true, archE1: true, custom: true,
};

const WAYS: readonly unknown[] = ["base", "chain", "table"] satisfies Drawing["way"][];
const GRADES: readonly unknown[] = ["f", "m", "c", "v"];
/** The largest general tolerance the document takes, in mm. */
const MOST_GENERAL = 10_000_000;

type Fields = Readonly<Record<string, unknown>>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && drawingTextIssue(value) === null;
const isWithin = (value: unknown, min: number, max: number): value is number => typeof value === "number" && value >= min && value <= max;

function generalOf(value: unknown): DrawingTitle["general"] | null {
  if (!isFields(value)) return null;
  if (value.kind === "value") return isWithin(value.value, 0, MOST_GENERAL) && value.value > 0 ? { kind: "value", value: value.value } : null;
  if (value.kind !== "iso2768_1989" || !GRADES.includes(value.grade)) return null;
  return { kind: "iso2768_1989", grade: value.grade as "f" | "m" | "c" | "v" };
}

function titleOf(value: unknown): SheetTemplate["title"] | null {
  if (!isFields(value)) return null;
  const { edges, tolerance, general, mass } = value;
  if ((edges !== undefined && !isText(edges)) || (tolerance !== undefined && !isText(tolerance)) || (mass !== undefined && mass !== true)) return null;
  const read = general === undefined ? undefined : generalOf(general);
  // A sheet says its general tolerance once, in words or as a class.
  if (read === null || (read && tolerance !== undefined)) return null;
  return { ...(edges === undefined ? {} : { edges }), ...(tolerance === undefined ? {} : { tolerance }), ...(read ? { general: read } : {}), ...(mass ? { mass } : {}) };
}

function templateOf(value: unknown): SheetTemplate | null {
  if (!isFields(value)) return null;
  const { paper, size, landscape, zones, way, notes } = value;
  if (typeof paper !== "string" || !Object.hasOwn(PAPERS, paper) || typeof landscape !== "boolean" || (zones !== undefined && zones !== true) || !WAYS.includes(way)) return null;
  // A size of its own belongs to the paper custom, and only there; it lies the way landscape says.
  if ((paper === "custom") !== (size !== undefined)) return null;
  let own: DrawingSheet["size"];
  if (size !== undefined) {
    if (!isFields(size) || !isWithin(size.width, MIN_DRAWING_PAPER_MM, MAX_DRAWING_PAPER_MM) || !isWithin(size.height, MIN_DRAWING_PAPER_MM, MAX_DRAWING_PAPER_MM)) return null;
    if (landscape ? size.width < size.height : size.width > size.height) return null;
    own = { width: size.width, height: size.height };
  }
  if (!Array.isArray(notes) || notes.length > MAX_DRAWING_NOTES || !notes.every(isText)) return null;
  const title = titleOf(value.title);
  if (!title) return null;
  return {
    paper: paper as DrawingSheet["paper"],
    ...(own ? { size: own } : {}),
    landscape,
    ...(zones ? { zones } : {}),
    notes: [...notes],
    way: way as Drawing["way"],
    title,
  };
}

/** The template a stored text holds, or null when the text is damaged anywhere. */
export function parseTemplate(text: string): SheetTemplate | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isFields(value) && value.v === VERSION ? templateOf(value) : null;
}

export const formatTemplate = (template: SheetTemplate): string => JSON.stringify({ v: VERSION, ...template });

/** What a sheet gives new ones; null for the sheet of the parts list, whose paper is the program's own. */
export function templateOfSheet(sheet: DrawingSheet, way: Drawing["way"]): SheetTemplate | null {
  if (sheet.list) return null;
  // Through the same check as a stored one, which also takes only the fields a template has.
  return templateOf({ ...sheet, way });
}

/**
 * The title block of a new sheet with what the template says laid over it: over what the settings give (date, name, tolerance, logo), else over nothing. A general
 * tolerance of the template replaces one in words and the other way round, since a sheet says it once.
 */
export function templateTitle(title: DrawingTitle, { title: own }: SheetTemplate): DrawingTitle {
  const { tolerance, general, ...rest } = title;
  const kept = own.general || own.tolerance !== undefined ? {} : { ...(tolerance === undefined ? {} : { tolerance }), ...(general ? { general } : {}) };
  return { ...rest, ...kept, ...own, ...(own.general ? { general: { ...own.general } } : {}) };
}
