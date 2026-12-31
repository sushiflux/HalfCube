// User-facing texts of the model layer, built from the engine's problem codes (the engine writes English technical
// text only; the UI shows the translated text and the engine text under "technical details").
import type { Problem } from "../engine/generated/protocol.ts";
import type { Translate } from "../i18n/core.ts";
import { localeOf } from "../i18n/registry.ts";
import { angleNumberText } from "../document/display.ts";
import { expressionErrorText } from "../document/expressions.ts";
import { MAX_ANGLE_DEG, formatLengthLimit, formatQuantity, typedUnitLists, type CountParse, type QuantityKind, type QuantityParse } from "../document/quantity.ts";
import { MAX_MODEL_EXTENT_MM } from "../document/model-limits.ts";
import { isPlainValueText } from "../document/expression-input.ts";
import { elementKindOfId } from "../document/element-kind.ts";
import { PROJECTED_CENTER, PROJECTED_EDGE, PROJECTED_VERTEX, type DocumentSettings } from "../document/types.ts";
import type { InvalidCode } from "./sketch-shape.ts";
import type { FeatureNames } from "./halfcube-model.ts";
import { problemKey } from "./problem-variants.ts";
import type { ModifyNote } from "./sketch-modify.ts";

export function featureNames(t: Translate): FeatureNames & { root: string } {
  return {
    root: t("model.names.root"),
    sketch: (n) => t("model.names.sketch", { n }),
    extrude: (n) => t("model.names.extrude", { n }),
    body: (n) => t("model.names.body", { n }),
  };
}

const round = (v: number, decimalComma = false): string => {
  const text = String(Number(v.toFixed(3)));
  return decimalComma ? text.replace(".", ",") : text;
};

/** How numbers of a text are written: the document settings give the length unit and decimals; absent: mm. */
export interface TextFormat {
  settings?: DocumentSettings | undefined;
  decimalComma?: boolean | undefined;
}

/** Problem values that are lengths in mm, per problem code: they are shown in the document unit. */
const LENGTH_VALUES: Readonly<Partial<Record<Problem["code"], readonly string[]>>> = {
  extent_exceeded: ["extent", "allowed"],
  offset_too_large: ["distance", "minRadius"],
  // thread_not_cylinder: the offset and the length of the face it reaches past; pattern_path_too_short: the way to the last place and the path's length.
  thread_not_cylinder: ["faceLength", "offset"],
  // thread_size_mismatch: the diameter of the face and the minor and nominal diameter of the size the text names side by side.
  // With `allowed` it is the pitch that is too large: the pitch and the largest one.
  thread_size_mismatch: ["faceDiameter", "minorDiameter", "majorDiameter", "pitch", "allowed"],
  pattern_path_too_short: ["needed", "length"],
  // chamfer_failed: the distances of the set that failed (its angle in degrees and its number stay plain numbers).
  chamfer_failed: ["distance", "distance2"],
  // offset_face_failed and offset_face_through: the distance the faces were to move (signed) and the largest one checked as safe.
  offset_face_failed: ["distance"],
  offset_face_through: ["distance", "allowed"],
  // shell_too_thick: the smallest radius of curvature and the wall thickness as given; shell_failed: the thickness and the depth to the part the walls would meet.
  shell_too_thick: ["radius", "thickness"],
  shell_failed: ["thickness", "depth"],
  // fillet_failed: the radius of the set that failed (the start radius of a variable one; the numbers of the set and of the edge stay plain numbers), and
  // by its reason the length of the edge, the room the fillet needs, how far that is missing and the gap it would leave.
  fillet_failed: ["radius", "edgeLength", "reach", "narrow", "gap"],
  // datum_degenerate (by its reason): the distances and the path length the refusal names. Its angles, share and determinant stay plain numbers.
  // datum_point_beyond_curve: how far the point lies beyond the end of the curve.
  datum_degenerate: ["distance", "length"],
  datum_point_beyond_curve: ["distance"],
};

/** Problem values that count things and are shown as whole numbers, per problem code (thread_too_long: the turns a modelled thread would have). */
const COUNT_VALUES: Readonly<Partial<Record<Problem["code"], readonly string[]>>> = {
  thread_too_long: ["turns"],
  // sketch_unsupported of a sketch on a sheet: what it would have and how much is allowed.
  sketch_unsupported: ["sheetElements", "sheetConstraints", "allowed"],
  // kernel_failed of a mesh step: the triangles there would be and how many are allowed.
  kernel_failed: ["meshTriangles", "allowed"],
  // chamfer_chain_shared: the numbers of the two sets, as the dialog counts them.
  chamfer_chain_shared: ["set", "otherSet"],
  // datum_degenerate: the crossings there are and the number that was asked for.
  datum_degenerate: ["count", "crossing"],
};

/** Problem values that are angles in degrees, per problem code: they are written with the angle decimals of the document and its decimal separator. */
const ANGLE_VALUES: Readonly<Partial<Record<Problem["code"], readonly string[]>>> = {
  // datum_degenerate: how far an axis turns out of its plane, the angle between two axes and the least angle they need.
  datum_degenerate: ["angle", "minimum"],
  // reference_unsuitable (revolve_axis_tilted): how far the axis of a revolution turns out of the plane of the areas.
  reference_unsuitable: ["angle"],
};

/**
 * The word for what an internal id stands for, by its kind letter ("Linie", "Kreis", "Bogen", "Schritt"); the fixed references of a sketch
 * (@origin, @axisU, @axisV) and the projected geometry of a face sketch (@edge:, @vertex:, @center:) by what they are. An id is never
 * shown to the user: where nothing better is known (no numbered shape, no
 * document at hand) this word is what a text says.
 */
export function elementWord(t: Translate, id: string): string {
  const key =
    id === "@origin" ? "origin" : id === "@axisU" ? "axisU" : id === "@axisV" ? "axisV"
    : id.startsWith(PROJECTED_EDGE) ? "projectedEdge" : id.startsWith(PROJECTED_VERTEX) ? "projectedVertex" : id.startsWith(PROJECTED_CENTER) ? "projectedCentre"
    : (elementKindOfId(id) ?? "unknown");
  return t(`sketch.element.${key}`);
}

/**
 * The names a message lists, in order; a name that comes more than once (two fixed ends of one line are both "Fixiert: Linie 1") is written once
 * with how often it comes ("Fixiert: Linie 1 (2×)"), so no entry of a list repeats another and none is left out unseen.
 */
export function distinctNames(t: Translate, names: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => (count > 1 ? t("sketch.reject.repeated", { name, count }) : name));
}

/**
 * The translated headline of a problem. describe turns an id into what the user sees (e.g. "Senkrecht" or "Breite 20 mm"); without
 * it every id is named by its kind ("Linie, Kreis"), never shown.
 *
 * The problems of the steps draft, offset face, shell and replace face name faces by their stored names, which no text can show as the user knows
 * them. Their texts therefore list no faces: the dialog marks the chosen ones in the view, and the engine's own sentence goes with its copied details.
 */
export function problemText(t: Translate, problem: Problem, describe: (id: string) => string = (id) => elementWord(t, id), format: TextFormat = {}): string {
  const refs = distinctNames(t, (problem.refs ?? []).map(describe)).join(", ");
  const values: Record<string, string> = {};
  const lengths = LENGTH_VALUES[problem.code] ?? [];
  const counts = COUNT_VALUES[problem.code] ?? [];
  const angles = ANGLE_VALUES[problem.code] ?? [];
  for (const [k, v] of Object.entries(problem.values ?? {})) {
    if (counts.includes(k)) values[k] = new Intl.NumberFormat(localeOf(t.language ?? (format.decimalComma ? "de" : "en"))).format(Math.round(v));
    else if (angles.includes(k)) values[k] = format.settings ? angleNumberText(v, format.settings, format.decimalComma ?? false) : round(v, format.decimalComma);
    else if (!lengths.includes(k)) values[k] = round(v, format.decimalComma);
    // A limit is rounded down so the text never names more than is allowed; a found value is shown like every length.
    else if (k === "allowed") values[k] = formatLengthLimit(v, format.settings?.lengthUnit ?? "mm", format.decimalComma);
    else values[k] = formatQuantity({ value: v, unit: "mm" }, format.decimalComma, format.settings);
  }
  return t(problemKey(problem), { refs, ...values });
}

/**
 * The sentence of the language for a refusal that has a code (sketch.reject.invalidCode.*). Most take their numbers as they are; a length
 * is written here, in the document unit and with the decimal separator of the language, rounded down so that the text never names a
 * distance the engine would still refuse (offsetTooLargeMax: the largest distance the curve allows, in mm). A limit that is not a usable
 * number, or that is nothing at all in the unit shown, says it without a number (offsetTooLarge).
 */
export function refusalText(t: Translate, code: InvalidCode, params: Readonly<Record<string, string | number>> | undefined, format: TextFormat = {}): string {
  if (code === "offsetTooLargeMax") {
    const limit = params?.["limit"];
    const shown = typeof limit === "number" && Number.isFinite(limit) && limit > 0 ? formatLengthLimit(limit, format.settings?.lengthUnit ?? "mm", format.decimalComma) : null;
    if (shown === null || /^0(?:\s|$)/.test(shown)) return t("sketch.reject.invalidCode.offsetTooLarge");
    return t("sketch.reject.invalidCode.offsetTooLargeMax", { limit: shown });
  }
  return t(`sketch.reject.invalidCode.${code}`, params);
}

/** The failure of a count field: what is wrong, with the limits and the number that was typed. */
export type CountFailure = Extract<CountParse, { ok: false }>;

/**
 * The translated text for a count that is not allowed (sketch.count.*): not a whole number, below or above the limits of what is counted
 * (sides, places), or too many or too few places together. The text names the number the user typed, so the message is true while typing.
 */
export function countErrorText(t: Translate, failure: CountFailure): string {
  const { rule } = failure;
  const typed = failure.value !== undefined && Number.isSafeInteger(failure.value) ? String(failure.value) : failure.text.trim();
  const params = {
    text: failure.text.trim(),
    min: rule.min,
    max: rule.max,
    value: typed,
    a: failure.total?.a ?? 0,
    b: failure.total?.b ?? 0,
    total: failure.total?.product ?? 0,
    places: failure.values?.places ?? 0,
    perPlace: failure.values?.perPlace ?? 0,
    limit: failure.values?.max ?? 0,
  };
  switch (failure.error) {
    case "notWhole":
      return t("sketch.count.notWhole", params);
    case "tooFew":
      return t(rule.word === "sides" ? "sketch.count.minSides" : rule.min === 1 ? "sketch.count.minPlace" : "sketch.count.minPlaces", params);
    case "tooMany":
      return t(rule.word === "sides" ? "sketch.count.maxSides" : "sketch.count.maxPlaces", params);
    case "totalTooFew":
      return t("sketch.count.totalMin", params);
    case "totalTooMany":
      return t("sketch.count.totalMax", params);
    case "valuesTooMany":
      // No room for even one copy: "at most 1 places" would be no sentence.
      return t(failure.values !== undefined && failure.values.places < 2 ? "sketch.count.valuesNone" : "sketch.count.valuesMax", params);
  }
}

/**
 * Whether a factor field's text failed because of a unit or because it is no number: a word right behind a number ("2x"), a plain value that
 * has a unit ("2 mm", "30°": the formula reader calls it a result of the wrong kind), or no readable number. A formula that merely yields a
 * length ("d1 * 2 mm") is not plain and says what it yields.
 */
function isUnitOrNoNumber(failure: Extract<QuantityParse, { ok: false }>): boolean {
  if (failure.error === "notANumber" || failure.error === "unknownUnit" || failure.error === "wrongUnit") return true;
  const code = failure.expression?.code;
  return code === "unknownUnit" || (code === "resultKind" && isPlainValueText(failure.text));
}

/** The text of whatever a typed field could not read: a count field says it in its own words, any other field as quantityErrorText does. */
export function fieldErrorText(t: Translate, failure: CountFailure | Extract<QuantityParse, { ok: false }>, kind: QuantityKind | "count" | "factor", decimalComma = false): string {
  if ("rule" in failure) return countErrorText(t, failure);
  // A factor has no unit: a text with a unit ("2 mm", "2x") or that is no number at all gets the factor's own words (the length and angle
  // texts, which list the units, would mislead). A name that is no parameter ("abc") and a formula that fails keep their own messages.
  if (kind === "factor" && isUnitOrNoNumber(failure)) return t("model.quantity.notAFactor", { text: failure.text });
  return quantityErrorText(t, failure, kind === "count" || kind === "factor" ? "length" : kind, decimalComma);
}

/** The translated text for a value that could not be read: a number, or a formula (then the text says what is wrong in it). */
export function quantityErrorText(t: Translate, parse: Extract<QuantityParse, { ok: false }>, kind: QuantityKind, decimalComma = false): string {
  const params = {
    text: parse.text,
    unit: parse.unit ?? "",
    // tooLarge names both limits, the length one in the document unit the parse used.
    maxLength: formatLengthLimit(MAX_MODEL_EXTENT_MM, parse.limitUnit ?? "mm", decimalComma),
    maxAngle: `${MAX_ANGLE_DEG}°`,
    max: String(parse.max ?? 0),
    // The lists of the "unknown unit" and "wrong unit" texts come from the parser's own tables.
    lengthUnits: typedUnitLists().lengths,
    angleUnits: typedUnitLists().angles,
  };
  if (parse.error === "expression" && parse.expression) return expressionErrorText(parse.expression, t);
  if (parse.error === "wrongUnit") return t(kind === "length" ? "model.quantity.wrongUnitLength" : "model.quantity.wrongUnitAngle", params);
  // A formula that reached its error through "tooLarge" keeps the number text, which names both limits.
  return t(`model.quantity.${parse.error === "expression" ? "notANumber" : parse.error}`, params);
}

/**
 * A note of a modification in words, for the status line after the step (model/sketch-modify.ts, ModifyNote): "Entfallen: d0 (Länge),
 * Mittelpunkt" for what the rules took away, "Kontur nicht geschlossen: ..." for an offset whose copies do not meet at a corner.
 */
export function modifyNoteText(t: Translate, note: ModifyNote): string {
  if (note.kind === "offsetOpen") return t("sketch.notice.offsetOpen");
  const items = note.items.map((item) =>
    item.what === "dimension"
      ? `${item.name} (${t(`sketch.dim.${item.kind as "distance"}`)})`
      : t(`main.timeline.constraints.${item.kind as "coincident"}`),
  );
  return t("sketch.notice.modifyDropped", { list: items.join(t("sketch.dropped.separator")) });
}
