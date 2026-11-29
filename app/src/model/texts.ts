// User-facing texts of the model layer, built from the engine's problem codes (the engine writes English technical
// text only; the UI shows the translated text and the engine text under "technical details").
import type { Problem } from "../engine/generated/protocol.ts";
import type { Translate } from "../i18n/core.ts";
import { MAX_ANGLE_DEG, formatLengthLimit, formatQuantity, type QuantityKind, type QuantityParse } from "../document/quantity.ts";
import { MAX_MODEL_EXTENT_MM } from "../document/model-limits.ts";
import type { DocumentSettings } from "../document/types.ts";
import type { FeatureNames } from "./halfcube-model.ts";

export function featureNames(t: Translate): FeatureNames & { root: string } {
  return {
    root: t("model.names.root"),
    sketch: (n) => t("model.names.sketch", { n }),
    extrude: (n) => t("model.names.extrude", { n }),
    body: (n) => t("model.names.body", { n }),
  };
}

const round = (v: number): string => String(Number(v.toFixed(3)));

/** How numbers of a text are written: the document settings give the length unit and decimals; absent: mm. */
export interface TextFormat {
  settings?: DocumentSettings | undefined;
  decimalComma?: boolean | undefined;
}

/** Problem values that are lengths in mm, per problem code: they are shown in the document unit. */
const LENGTH_VALUES: Readonly<Partial<Record<Problem["code"], readonly string[]>>> = { extent_exceeded: ["extent", "allowed"] };

/**
 * The word for what an internal id stands for, by its kind letter ("Linie", "Kreis", "Schritt"); the fixed references of a sketch
 * (@origin, @axisU, @axisV) by their names. An id is never shown to the user: where nothing better is known (no numbered shape, no
 * document at hand) this word is what a text says.
 */
export function elementWord(t: Translate, id: string): string {
  const key =
    id === "@origin" ? "origin" : id === "@axisU" ? "axisU" : id === "@axisV" ? "axisV"
    : id.startsWith("p") ? "point" : id.startsWith("l") ? "line" : id.startsWith("c") ? "circle"
    : id.startsWith("k") ? "constraint" : id.startsWith("d") ? "dimension" : id.startsWith("f") ? "step" : "unknown";
  return t(`sketch.element.${key}`);
}

/**
 * The translated headline of a problem. describe turns an id into what the user sees (e.g. "Senkrecht" or "Breite 20 mm"); without
 * it every id is named by its kind ("Linie, Kreis"), never shown.
 */
export function problemText(t: Translate, problem: Problem, describe: (id: string) => string = (id) => elementWord(t, id), format: TextFormat = {}): string {
  const refs = (problem.refs ?? []).map(describe).join(", ");
  const values: Record<string, string> = {};
  const lengths = LENGTH_VALUES[problem.code] ?? [];
  for (const [k, v] of Object.entries(problem.values ?? {})) {
    if (!lengths.includes(k)) values[k] = round(v);
    // A limit is rounded down so the text never names more than is allowed; a found value is shown like every length.
    else if (k === "allowed") values[k] = formatLengthLimit(v, format.settings?.lengthUnit ?? "mm", format.decimalComma);
    else values[k] = formatQuantity({ value: v, unit: "mm" }, format.decimalComma, format.settings);
  }
  return t(`model.problem.${problem.code}`, { refs, ...values });
}

/** The translated text for a value that could not be read. */
export function quantityErrorText(t: Translate, parse: Extract<QuantityParse, { ok: false }>, kind: QuantityKind, decimalComma = false): string {
  const params = {
    text: parse.text,
    unit: parse.unit ?? "",
    // tooLarge names both limits, the length one in the document unit the parse used.
    maxLength: formatLengthLimit(MAX_MODEL_EXTENT_MM, parse.limitUnit ?? "mm", decimalComma),
    maxAngle: `${MAX_ANGLE_DEG}°`,
  };
  if (parse.error === "wrongUnit") return t(kind === "length" ? "model.quantity.wrongUnitLength" : "model.quantity.wrongUnitAngle", params);
  return t(`model.quantity.${parse.error}`, params);
}
