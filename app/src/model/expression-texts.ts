// The words for what formulas say about a change: which value a formula belongs to, why a change is refused because of one, and the
// quiet line after opening a document whose values were calculated again. Pure: text in, text out.
import { expressionErrorText } from "../document/expressions.ts";
import { PATTERN_FIELDS, patternFieldName, type BindingRefusal, type BindingWhere, type PatternFieldName } from "../document/expression-bindings.ts";
import type { DocumentValueProblem } from "../document/value-refusal.ts";
import type { Translate } from "../i18n/core.ts";

/** The field names the catalogue knows (expression.binding.fieldName.*); any other field is named by its own key. */
const KNOWN_FIELDS: ReadonlySet<string> = new Set(["distance", ...PATTERN_FIELDS.map(patternFieldName)]);

/** The name of the field in the texts below: "Abstand" / "Distance" for the distance of a step, any other field by its own key. */
export function bindingFieldText(t: Translate, field: string): string {
  return KNOWN_FIELDS.has(field) ? t(`expression.binding.fieldName.${field as "distance" | PatternFieldName}`) : field;
}

/**
 * Where a formula belongs, as the end of a phrase ("Die Formel … vom Maß d3 in Skizze1", "vom Parameter „Breite“", "vom Feld „Abstand“ von
 * Extrusion1"): in German the dative with its preposition, so the catalogue's wording decides the case and this code never joins words.
 */
export function bindingWhereText(t: Translate, where: BindingWhere): string {
  switch (where.kind) {
    case "parameter":
      return t("expression.binding.where.parameter", { name: where.name });
    case "dimension":
      return t("expression.binding.where.dimension", { name: where.name, sketch: where.sketch });
    case "field":
      return t("expression.binding.where.field", { field: bindingFieldText(t, where.field), feature: where.feature });
  }
}

/** The same, as the subject at the start of a sentence ("Das Maß d3 in Skizze1 wird noch gebraucht"). */
export function bindingSubjectText(t: Translate, where: BindingWhere): string {
  switch (where.kind) {
    case "parameter":
      return t("expression.binding.subject.parameter", { name: where.name });
    case "dimension":
      return t("expression.binding.subject.dimension", { name: where.name, sketch: where.sketch });
    case "field":
      return t("expression.binding.subject.field", { field: bindingFieldText(t, where.field), feature: where.feature });
  }
}

/** The sentence of a problem of the document a changed value would cause (document/value-refusal.ts). */
function documentProblemText(t: Translate, problem: DocumentValueProblem): string {
  switch (problem.code) {
    case "patternCountNotWhole":
      return t("expression.binding.document.patternCountNotWhole", { field: t(`steps.pattern.${problem.field}`), step: problem.stepName });
    case "patternCountSmall":
      return t("expression.binding.document.patternCountSmall", { field: t(`steps.pattern.${problem.field}`), step: problem.stepName, value: problem.value });
    case "patternNoCopy":
      return t("expression.binding.document.patternNoCopy", { step: problem.stepName });
    case "step":
      return t("expression.binding.document.step", { step: problem.stepName });
    case "document":
      return t("expression.binding.document.model");
  }
}

/** The sentences of a refused change; the first problem's own reason follows its formula, the others are counted. */
export function bindingRefusalText(t: Translate, refusal: BindingRefusal): string {
  if (refusal.kind === "document") {
    const first = refusal.problems[0];
    const head = first ? documentProblemText(t, first) : t("expression.binding.document.model");
    return refusal.problems.length > 1 ? `${head} ${t("expression.binding.document.more", { count: refusal.problems.length - 1 })}` : head;
  }
  if (refusal.kind === "inUse") {
    return t("expression.binding.inUse", { what: bindingSubjectText(t, refusal.what), users: refusal.users.map((u) => bindingWhereText(t, u)).join(", ") });
  }
  const first = refusal.problems[0];
  if (!first) return t("expression.binding.invalid", { formula: "", where: "", reason: "" });
  const head = t("expression.binding.invalid", { formula: first.expression, where: bindingWhereText(t, first.where), reason: expressionErrorText(first.error, t) });
  return refusal.problems.length > 1 ? `${head} ${t("expression.binding.invalidMore", { count: refusal.problems.length - 1 })}` : head;
}

/** The status line after opening: how many values were calculated again (more than 0). */
export function recalculatedText(t: Translate, count: number): string {
  return count === 1 ? t("expression.binding.recalculatedOne") : t("expression.binding.recalculatedMany", { count });
}
