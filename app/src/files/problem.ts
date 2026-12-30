// What went wrong with a file, as data, and the words for it. Every failure of opening, saving, recovering and the lock notice
// becomes one FileProblem; problemText turns it into the headline, the sentences and the technical details the error notice
// shows (and copies). Specific and complete: the file name in the headline, what happened and what it means for the
// document, and the cause (system code and text, the engine's own message, the limit with found and allowed) under the details.
import type { Translate } from "../i18n/core.ts";
import type { Language, MessageKey } from "../i18n/types.ts";
import { localeOf, usesDecimalComma } from "../i18n/registry.ts";
import type { ErrorBlock } from "../ui/errorText.ts";
import { EngineCommandError, EngineCrashedError, EngineNotRunningError, isCommandError } from "../engine/errors.ts";
import type { LimitDetail } from "../engine/generated/protocol.ts";
import { formatLengthLimit, formatQuantity } from "../document/quantity.ts";
import type { LengthUnit } from "../document/types.ts";
import type { InsertRefusal } from "./insert-project.ts";
import { HistoryTooLong, MeshFileMissing } from "./pack.ts";
import type { FileError, FileErrorCode } from "./types.ts";
import { formatBytes } from "./when.ts";

export interface FileProblem {
  code: FileErrorCode;
  /** The name of the file for the headline ("Halter.hcube", or "Unbenannt"). */
  name: string;
  /** Where the file is, when it is known (shown under the details only). */
  path?: string | undefined;
  /** Operating system error code ("ENOSPC") and the raw system text. */
  systemCode?: string | undefined;
  systemText?: string | undefined;
  /** HC-FILE-002: size found and size allowed, in bytes. */
  size?: number | undefined;
  maxSize?: number | undefined;
  /** The engine's own complete message (English), shown under the details. */
  engineMessage?: string | undefined;
  /** HC-FILE-006: which limit; absent for a refused structure. HC-FILE-015: the limit the saved file would break. */
  limit?: LimitDetail | undefined;
  /** HC-FILE-006 with a modelExtent limit: the document unit the lengths are shown in (mm when absent). */
  lengthUnit?: LengthUnit | undefined;
  /** HC-FILE-005: the file's format version, the highest this version reads, and the program version that wrote it. */
  fileFormat?: number | undefined;
  supportedFormat?: number | undefined;
  writtenBy?: string | undefined;
  /** More lines for the details (the first problems of a history that failed the document check). */
  extra?: readonly string[] | undefined;
  /**
   * HC-FILE-007: what became of the document. notOpened: refused before it replaced anything; closed: it was open and was closed
   * again; kept: a restored backup with unsaved work, kept open without bodies.
   */
  refusal?: "notOpened" | "closed" | "kept" | undefined;
  /** HC-FILE-017: the file has no body of its own and only refers to other files. */
  onlyOtherFiles?: boolean | undefined;
  /** HC-FILE-003: the file was chosen as the file of a part, which has to be a project. */
  forPart?: boolean | undefined;
  /** HC-FILE-019: a limit of the document that is none of the engine's, with what the document would have and what is allowed. */
  beyond?: { what: keyof typeof BEYOND_KEY; actual: number; allowed: number } | undefined;
  /** HC-FILE-015: the steps whose mesh file is not there, so that the document cannot be packed. */
  missingMeshes?: readonly string[] | undefined;
  /** HC-FILE-015: the appearances of which a picture is not there any more. */
  missingPictures?: readonly string[] | undefined;
  /** HC-FILE-015: the picture of the surroundings that is not there any more. */
  missingSurroundings?: string | undefined;
}

/** HC-FILE-007: the engine client refused to compute the document (it stopped the engine twice); `error` is its complete text. */
export function problemFromRefusal(error: Error, name: string, refusal: "notOpened" | "closed" | "kept"): FileProblem {
  return { code: "HC-FILE-007", name, refusal, engineMessage: error.message };
}

export interface ProblemText {
  /** "HC-FILE-004". */
  code: string;
  headline: string;
  /** The sentences that say what it means. */
  text: string;
  /** What the error notice unfolds: the sentences first, then file, system code and text, engine message, limit. */
  details: ErrorBlock[];
}

/** A failure of the bridge (the main process) as a problem. */
export function problemFromBridge(error: FileError, name: string): FileProblem {
  return {
    code: error.code,
    name,
    path: error.path === "" ? undefined : error.path,
    systemCode: error.systemCode === "" ? undefined : error.systemCode,
    systemText: error.systemText === "" ? undefined : error.systemText,
    size: error.size,
    maxSize: error.maxSize,
  };
}

/** The problem that the engine reports for a file it was asked to read. `supportedFormat` is FileEngine.supportedFormat. */
export function problemFromUnpack(error: unknown, name: string, supportedFormat: number | undefined, path?: string): FileProblem {
  const base = { name, path };
  if (isCommandError(error)) {
    const engineMessage = [error.message, error.detail].filter((x): x is string => typeof x === "string" && x !== "").join("\n");
    if (error.code === "not_a_project_file") return { code: "HC-FILE-003", ...base, engineMessage };
    if (error.code === "damaged_project_file") return { code: "HC-FILE-004", ...base, engineMessage };
    if (error.code === "newer_format") {
      return { code: "HC-FILE-005", ...base, engineMessage, fileFormat: error.fileFormat, supportedFormat, writtenBy: writtenByOf(error.message) };
    }
    if (error.code === "refused_structure") return { code: "HC-FILE-006", ...base, engineMessage };
    if (error.code === "limit_exceeded") return { code: "HC-FILE-006", ...base, engineMessage, limit: error.limit };
    return { code: "HC-FILE-016", ...base, engineMessage };
  }
  return { code: "HC-FILE-016", ...base, engineMessage: engineErrorText(error) };
}

/**
 * The problem when the engine could not read a file to import (HC-FILE-017): its code and reason under the details, a limit with its numbers. Anything that is
 * no engine answer (the engine not running) is the same code with the error's text.
 */
export function problemFromImport(error: unknown, name: string): FileProblem {
  if (isCommandError(error)) {
    const engineMessage = [error.message, error.detail].filter((x): x is string => typeof x === "string" && x !== "").join("\n");
    const systemCode = error.reason !== undefined ? `${error.code} (${error.reason})` : error.code;
    return { code: "HC-FILE-017", name, systemCode, engineMessage, limit: error.code === "limit_exceeded" ? error.limit : undefined, onlyOtherFiles: error.reason === "otherFiles" };
  }
  return { code: "HC-FILE-017", name, engineMessage: engineErrorText(error) };
}

/** The text for each limit of the document that is none of the engine's. */
const BEYOND_KEY = { depth: "textDepth", materials: "textMaterials", appearances: "textAppearances", lamps: "textLamps", lightGroups: "textLightGroups" } as const;

/** The problem when a project was not inserted (HC-FILE-019). The name and the parent component are asked in the dialog, so a refusal of those reads as the general text. */
export function problemFromInsert(refusal: InsertRefusal, name: string): FileProblem {
  const base = { code: "HC-FILE-019" as const, name };
  switch (refusal.reason) {
    case "limit":
      return { ...base, limit: refusal.limit };
    case "depth":
    case "materials":
    case "appearances":
    case "lamps":
    case "lightGroups":
      return { ...base, beyond: { what: refusal.reason, actual: refusal.actual, allowed: refusal.allowed } };
    case "invalid":
      return { ...base, extra: refusal.problems.slice(0, 8) };
    case "not_found":
      return { ...base, extra: [`The document has no component "${refusal.id}".`] };
    case "name":
      return { ...base, extra: [`The name "${refusal.name}" cannot be used (${refusal.error}).`] };
  }
}

/** The problem when the engine could not pack the document (nothing was written). */
export function problemFromPack(error: unknown, name: string): FileProblem {
  if (isCommandError(error)) {
    const engineMessage = [error.message, error.detail].filter((x): x is string => typeof x === "string" && x !== "").join("\n");
    return { code: "HC-FILE-015", name, engineMessage, limit: error.code === "limit_exceeded" ? error.limit : undefined };
  }
  if (error instanceof MeshFileMissing) return { code: "HC-FILE-015", name, missingMeshes: error.steps, ...(error.appearances.length > 0 ? { missingPictures: error.appearances } : {}), ...(error.surroundings === null ? {} : { missingSurroundings: error.surroundings }) };
  if (error instanceof HistoryTooLong) return { code: "HC-FILE-015", name, limit: error.limit };
  return { code: "HC-FILE-015", name, engineMessage: engineErrorText(error) };
}

/**
 * A history that the engine unpacked but the document check refuses: the file is damaged (HC-FILE-004), or, when it breaks a
 * model limit (a length beyond 500 m, too many constraints or elements in a sketch), refused with that limit (HC-FILE-006).
 */
export function problemFromDocumentCheck(
  problems: readonly string[],
  name: string,
  path?: string,
  limit?: { detail: LimitDetail; lengthUnit: LengthUnit },
): FileProblem {
  if (limit) return { code: "HC-FILE-006", name, path, limit: limit.detail, lengthUnit: limit.lengthUnit, extra: problems.slice(0, 8) };
  return { code: "HC-FILE-004", name, path, extra: problems.slice(0, 8) };
}

function engineErrorText(error: unknown): string {
  if (error instanceof EngineCrashedError || error instanceof EngineNotRunningError || error instanceof EngineCommandError) return error.message;
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** The engine's newer_format message names the writing program as "... saved by a newer HalfCube (<version>); update ..."; absent when it does not. */
function writtenByOf(message: string): string | undefined {
  const m = /saved by a newer [^(;]*\(([^)]+)\)/i.exec(message);
  return m?.[1];
}

const KEY: Record<
  Exclude<FileErrorCode, "HC-FILE-007">,
  "e001" | "e002" | "e003" | "e004" | "e005" | "e006" | "e008" | "e009" | "e010" | "e011" | "e012" | "e013" | "e014" | "e015" | "e016" | "e017" | "e018" | "e019" | "e020" | "e021" | "e030"
> = {
  "HC-FILE-001": "e001",
  "HC-FILE-002": "e002",
  "HC-FILE-003": "e003",
  "HC-FILE-004": "e004",
  "HC-FILE-005": "e005",
  "HC-FILE-006": "e006",
  "HC-FILE-008": "e008",
  "HC-FILE-009": "e009",
  "HC-FILE-010": "e010",
  "HC-FILE-011": "e011",
  "HC-FILE-012": "e012",
  "HC-FILE-013": "e013",
  "HC-FILE-014": "e014",
  "HC-FILE-015": "e015",
  "HC-FILE-016": "e016",
  "HC-FILE-017": "e017",
  "HC-FILE-018": "e018",
  "HC-FILE-019": "e019",
  "HC-FILE-020": "e020",
  "HC-FILE-021": "e021",
  "HC-FILE-030": "e030",
};

const LIMIT_KEY: Record<LimitDetail["what"], MessageKey> = {
  fileBytes: "files.limit.fileBytes",
  entries: "files.limit.entries",
  manifestBytes: "files.limit.manifestBytes",
  historyBytes: "files.limit.historyBytes",
  thumbnailBytes: "files.limit.thumbnailBytes",
  thumbnailPixels: "files.limit.thumbnailPixels",
  pictureCount: "files.limit.pictureCount",
  pictureBytes: "files.limit.pictureBytes",
  picturesBytes: "files.limit.picturesBytes",
  picturePixels: "files.limit.picturePixels",
  surfacePictures: "files.limit.surfacePictures",
  surfacePictureBytes: "files.limit.surfacePictureBytes",
  surfacePicturesBytes: "files.limit.surfacePicturesBytes",
  surfacePictureSide: "files.limit.surfacePictureSide",
  surfacePixels: "files.limit.surfacePixels",
  unpackedBytes: "files.limit.unpackedBytes",
  compressionRatio: "files.limit.compressionRatio",
  jsonDepth: "files.limit.jsonDepth",
  entryNameBytes: "files.limit.entryNameBytes",
  modelExtent: "files.limit.modelExtent",
  sketchConstraints: "files.limit.sketchConstraints",
  sketchGeometry: "files.limit.sketchGeometry",
  projectedGeometry: "files.limit.projectedGeometry",
  patternInstances: "files.limit.patternInstances",
  patternValues: "files.limit.patternValues",
  solverGroup: "files.limit.solverGroup",
  curveCuts: "files.limit.curveCuts",
  meshBytes: "files.limit.meshBytes",
  meshTriangles: "files.limit.meshTriangles",
  interferencePairs: "files.limit.interferencePairs",
  exportBytes: "files.limit.exportBytes",
  cadBytes: "files.limit.cadBytes",
  shapeBytes: "files.limit.shapeBytes",
  importBodies: "files.limit.importBodies",
  importFaces: "files.limit.importFaces",
  importComponents: "files.limit.importComponents",
  assemblyDepth: "files.limit.assemblyDepth",
};

/**
 * A number of a limit in its own unit: sizes in KiB/MiB, pixels, a ratio, plain counts, lengths (mm) in the document unit.
 * allowed: the value is the limit itself, rounded down so the text never names more than is allowed.
 */
export function limitValue(what: LimitDetail["what"], value: number, language: Language, lengthUnit: LengthUnit = "mm", allowed = false): string {
  const number = new Intl.NumberFormat(localeOf(language)).format(value);
  switch (what) {
    case "modelExtent":
      return allowed
        ? formatLengthLimit(value, lengthUnit, usesDecimalComma(language))
        : formatQuantity({ value, unit: "mm" }, usesDecimalComma(language), { lengthUnit, lengthDecimals: 3, angleDecimals: 3 });
    case "fileBytes":
    case "manifestBytes":
    case "historyBytes":
    case "thumbnailBytes":
    case "pictureBytes":
    case "picturesBytes":
    case "surfacePictureBytes":
    case "surfacePicturesBytes":
    case "unpackedBytes":
    case "meshBytes":
    case "exportBytes":
    case "cadBytes":
    case "shapeBytes":
      return formatBytes(value, language);
    case "thumbnailPixels":
    case "picturePixels":
    case "surfacePictureSide":
      return `${number} px`;
    case "compressionRatio":
      return `${number} : 1`;
    case "entryNameBytes":
      return `${number} B`;
    case "entries":
    case "pictureCount":
    case "surfacePictures":
    case "surfacePixels":
    case "jsonDepth":
    case "sketchConstraints":
    case "sketchGeometry":
    case "projectedGeometry":
    case "patternInstances":
    case "patternValues":
    case "solverGroup":
    case "curveCuts":
    case "meshTriangles":
    case "interferencePairs":
    case "importBodies":
    case "importFaces":
    case "importComponents":
    case "assemblyDepth":
      return number;
  }
}

/** What was found and what is allowed, for a sentence. Two sizes that round to the same text are given in bytes, so it never says "12 MiB, allowed 12 MiB". */
export function limitValues(limit: LimitDetail, language: Language, lengthUnit: LengthUnit = "mm"): { actual: string; allowed: string } {
  const actual = limitValue(limit.what, limit.actual, language, lengthUnit);
  const allowed = limitValue(limit.what, limit.allowed, language, lengthUnit, true);
  if (actual !== allowed || limit.actual === limit.allowed) return { actual, allowed };
  const exact = (n: number): string => new Intl.NumberFormat(localeOf(language), { maximumFractionDigits: 6 }).format(n);
  return BYTE_LIMITS.has(limit.what) ? { actual: `${exact(limit.actual)} B`, allowed: `${exact(limit.allowed)} B` } : { actual, allowed };
}

const BYTE_LIMITS: ReadonlySet<LimitDetail["what"]> = new Set(["fileBytes", "manifestBytes", "historyBytes", "thumbnailBytes", "pictureBytes", "picturesBytes", "surfacePictureBytes", "surfacePicturesBytes", "unpackedBytes", "meshBytes", "exportBytes", "cadBytes", "shapeBytes"]);

/** The words of a problem in the language of the page. */
export function problemText(t: Translate, language: Language, problem: FileProblem): ProblemText {
  if (problem.code === "HC-FILE-007") return refusalText(t, problem);
  const key = KEY[problem.code];
  const k = (suffix: string) => `files.problem.${key}.${suffix}` as MessageKey;
  const params: Record<string, string | number> = { name: problem.name };
  let textKey = k("text");
  let headlineKey = k("headline");

  if (problem.code === "HC-FILE-002") {
    params.size = formatBytes(problem.size ?? 0, language);
    params.max = formatBytes(problem.maxSize ?? 0, language);
  } else if (problem.code === "HC-FILE-005") {
    params.fileFormat = problem.fileFormat ?? "?";
    params.supported = problem.supportedFormat ?? "?";
    params.writtenBy = problem.writtenBy !== undefined ? t("files.problem.e005.writtenBy", { version: problem.writtenBy }) : "";
  } else if (problem.code === "HC-FILE-015" && problem.missingPictures && !problem.missingMeshes?.length) {
    headlineKey = k("headlinePicture");
    textKey = k("textPicture");
    params.appearances = problem.missingPictures.join(", ");
  } else if (problem.code === "HC-FILE-015" && problem.missingSurroundings !== undefined && !problem.missingMeshes?.length) {
    headlineKey = k("headlineSurroundings");
    textKey = k("textSurroundings");
    params.picture = problem.missingSurroundings;
  } else if (problem.code === "HC-FILE-015" && problem.missingMeshes) {
    headlineKey = k("headlineMesh");
    textKey = k("textMesh");
    params.steps = problem.missingMeshes.join(", ");
  } else if (problem.code === "HC-FILE-015" && problem.limit) {
    headlineKey = k("headlineLimit");
    textKey = k(problem.limit.what === "historyBytes" ? "textHistory" : "textLimit");
    params.what = t(LIMIT_KEY[problem.limit.what]);
    Object.assign(params, limitValues(problem.limit, language, problem.lengthUnit));
  } else if (problem.code === "HC-FILE-019" && problem.beyond) {
    const { what, actual, allowed } = problem.beyond;
    textKey = k(BEYOND_KEY[what]);
    Object.assign(params, { actual, allowed });
  } else if ((problem.code === "HC-FILE-017" || problem.code === "HC-FILE-019") && problem.limit) {
    textKey = k("textLimit");
    params.what = t(LIMIT_KEY[problem.limit.what]);
    Object.assign(params, limitValues(problem.limit, language, problem.lengthUnit));
  } else if (problem.code === "HC-FILE-017" && problem.onlyOtherFiles) {
    textKey = k("textOtherFiles");
  } else if (problem.code === "HC-FILE-006") {
    if (problem.limit) {
      textKey = k("textLimit");
      params.what = t(LIMIT_KEY[problem.limit.what]);
      Object.assign(params, limitValues(problem.limit, language, problem.lengthUnit));
    } else {
      textKey = k("textStructure");
    }
  }

  if (problem.code === "HC-FILE-003" && problem.forPart) textKey = k("textPart");

  const blocks: ErrorBlock[] = [];
  if (problem.path) blocks.push({ kind: "code", text: `${t("files.problem.file")}: ${problem.path}` });
  if (problem.systemCode) blocks.push({ kind: "code", text: `${t("files.problem.systemCode")}: ${problem.systemCode}` });
  if (problem.systemText) blocks.push({ kind: "code", text: `${t("files.problem.systemText")}: ${problem.systemText}` });
  if (problem.fileFormat !== undefined) blocks.push({ kind: "code", text: `${t("files.problem.fileFormat")}: ${problem.fileFormat}` });
  if (problem.supportedFormat !== undefined && problem.code === "HC-FILE-005") blocks.push({ kind: "code", text: `${t("files.problem.supportedFormat")}: ${problem.supportedFormat}` });
  if (problem.writtenBy) blocks.push({ kind: "code", text: `${t("files.problem.writtenBy")}: ${problem.writtenBy}` });
  if (problem.limit) {
    blocks.push({ kind: "code", text: `${t("files.problem.limit")}: ${problem.limit.what}; ${t("files.problem.found")}: ${problem.limit.actual}; ${t("files.problem.allowed")}: ${problem.limit.allowed}` });
  }
  if (problem.engineMessage) blocks.push({ kind: "code", text: `${t("files.problem.engineMessage")}: ${problem.engineMessage}` });
  for (const line of problem.extra ?? []) blocks.push({ kind: "code", text: line });

  let text = t(textKey, params);
  // Too many copied values: besides the limit, how many places a pattern of the source the engine named may have (files.limit.patternValuesPlaces).
  const limit = problem.code === "HC-FILE-006" ? problem.limit : undefined;
  if (limit?.what === "patternValues" && limit.perPlace !== undefined && limit.maxPlaces !== undefined) {
    text = `${text} ${t(limit.maxPlaces < 2 ? "files.limit.patternValuesNone" : "files.limit.patternValuesPlaces", { places: limit.maxPlaces, perPlace: limit.perPlace, max: limit.allowed })}`;
  }
  // A connected group too large for the solver: what the user can do about it (files.limit.solverGroupHint).
  if (limit?.what === "solverGroup") text = `${text} ${t("files.limit.solverGroupHint")}`;
  return { code: problem.code, headline: t(headlineKey, params), text, details: [{ kind: "text", text }, ...blocks] };
}

/** HC-FILE-007 (engine hang guard): the words live in the engineWatch block of the catalogue. */
function refusalText(t: Translate, problem: FileProblem): ProblemText {
  const params = { name: problem.name, what: t("engineWatch.refused.whatModel") };
  const variant = problem.refusal ?? "notOpened";
  const headline = t(variant === "kept" ? "engineWatch.refused.fileHeadlineKept" : "engineWatch.refused.fileHeadline", params);
  const text = t(
    variant === "kept" ? "engineWatch.refused.fileTextKept" : variant === "closed" ? "engineWatch.refused.fileTextClosed" : "engineWatch.refused.fileText",
    params,
  );
  const details: ErrorBlock[] = [{ kind: "text", text }];
  if (problem.engineMessage) details.push({ kind: "code", text: `${t("files.problem.engineMessage")}: ${problem.engineMessage}` });
  return { code: problem.code, headline, text, details };
}
