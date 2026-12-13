// The model of the side panel "Wird benutzt von" of the parameter dialog (roadmap 2.3, Konzept E148): for the chosen row, which dimensions, fields of steps and
// formulas of other parameters use its value (named in their formula, directly), and which only through another formula; for a value of the model also
// which parameters its own formula uses. Pure: the usage index of the document (document/expression-bindings.ts, the same set that makes "Löschen" refuse),
// the row and the language in, finished texts and what a click does out. The dialog draws it (ParametersUsage.tsx) and runs the clicks.
//
// Only direct uses are counted, like the refusal of "Löschen" ("5 Verwendungen"); the uses through another formula stand below in groups and are named
// "dazu N mittelbar" next to the count. Nothing here changes the document.
import { parameterSlotId, type UsageGroup, type UsageIndex, type UsePlace, type ValueUse } from "../../document/expression-bindings.ts";
import { nameKey, parseExpression } from "../../document/expressions.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { Translate } from "../../i18n/core.ts";
import type { MessageKey } from "../../i18n/types.ts";
import { bindingFieldText } from "../../model/expression-texts.ts";
import { modelRowLabel, plainText, type ParameterRow } from "./parameters-model.ts";

/** A piece of a formula: the names of the used value are marked (mark), everything else is plain. */
export interface FormulaPart {
  text: string;
  mark: boolean;
}

/**
 * The formula split at the places that name `name` (the same rule renaming uses: a name matches its text without regard to case, never a part of a longer
 * name). A formula that does not read, or a value without a name, is one plain piece.
 */
export function formulaParts(expression: string, name: string | undefined): FormulaPart[] {
  const parsed = name === undefined ? null : parseExpression(expression);
  if (!parsed || !parsed.ok) return [{ text: expression, mark: false }];
  const key = nameKey(name as string);
  const hits = parsed.references.filter((r) => r.key === key).sort((a, b) => a.position - b.position);
  if (hits.length === 0) return [{ text: expression, mark: false }];
  const parts: FormulaPart[] = [];
  let at = 0;
  for (const hit of hits) {
    if (hit.position > at) parts.push({ text: expression.slice(at, hit.position), mark: false });
    parts.push({ text: expression.slice(hit.position, hit.position + hit.length), mark: true });
    at = hit.position + hit.length;
  }
  if (at < expression.length) parts.push({ text: expression.slice(at), mark: false });
  return parts;
}

/** What a click on an entry does: go to a place of the model (the dialog closes, the window shows it), or choose a row of the table (the dialog stays). */
export type UseGo = { kind: "place"; place: Exclude<UsePlace, { kind: "parameter" }> } | { kind: "row"; rowKey: string };

export interface UsageEntry {
  /** The id of the value that uses it. */
  key: string;
  kind: UsePlace["kind"];
  /** "Maß d1 in Skizze1", "Feld „Abstand“ von Extrusion1", "Parameter „Innenmaß“". */
  title: string;
  /** The formula with the used name marked. */
  parts: FormulaPart[];
  /** What the formula gives, with its unit ("72 mm"). */
  result: string;
  go: UseGo;
  /** The visible hint and the end of the accessible name: where a click leads. */
  tip: string;
}

export interface UsageGroupView {
  key: string;
  /** "Mittelbar, über „Innenmaß“". */
  label: string;
  entries: UsageEntry[];
}

/** A parameter or dimension a value of the model uses; a click chooses its row. */
export interface UsageReference {
  key: string;
  name: string;
  rowKey: string;
  tip: string;
}

export type UsagePanel =
  | { kind: "none"; title: string; text: string }
  | {
      kind: "row";
      /** The key of the row the panel is about. */
      rowKey: string;
      /** "Wird benutzt von" for a parameter, "Wert im Modell" for a value of the model. */
      title: string;
      /** The name of the parameter, or "Skizze1 › d3" for a value of the model. */
      name: string;
      /** "80 mm", or "Breite - 10 = 70 mm". */
      formula: string;
      /** A value of the model: the parameters its own formula uses (null for a parameter, which shows no such list). */
      references: { heading: string; items: UsageReference[]; none: string | null } | null;
      /** The count of the direct uses with its breakdown, or null when nothing uses the value. */
      count: { total: string; detail: string } | null;
      direct: UsageEntry[];
      groups: UsageGroupView[];
      /** What is said when nothing uses the value (a headline and a sentence), or null. */
      unused: { head: string; text: string } | null;
      footer: string;
    };

/** The panel for the chosen row (null: nothing is chosen). */
export function usagePanel(input: { doc: HalfCubeDocument; index: UsageIndex; row: ParameterRow | null; rows: readonly ParameterRow[]; t: Translate; decimalComma: boolean }): UsagePanel {
  const { doc, index, row, rows, t, decimalComma } = input;
  if (row === null) return { kind: "none", title: t("main.parameters.usesTitle"), text: t("main.parameters.usesNothingChosen") };
  const slot = row.kind === "user" ? parameterSlotId(row.id) : row.id;
  const own = index.valueOf(slot);
  const usage = index.usage(slot);
  const rowKeys = new Set(rows.map((r) => r.key));
  const rowResult = row.unit === "" ? row.value : row.quantity === "angle" ? `${row.value}${row.unit}` : `${row.value} ${row.unit}`;

  const entryOf = (use: ValueUse, usedName: string | undefined): UsageEntry => {
    const where = use.where;
    const title =
      where.kind === "parameter"
        ? t("main.parameters.useTitleParameter", { name: where.name })
        : where.kind === "dimension"
          ? t("main.parameters.useTitleDimension", { name: where.name, sketch: where.sketch })
          : t("main.parameters.useTitleField", { field: bindingFieldText(t, where.field), feature: where.feature });
    let go: UseGo;
    let tip: string;
    if (use.place.kind === "parameter") {
      go = { kind: "row", rowKey: `user:${use.place.id}` };
      tip = t("main.parameters.useGoRow", { name: where.kind === "parameter" ? where.name : "" });
    } else if (use.place.kind === "dimension") {
      go = { kind: "place", place: use.place };
      tip = t("main.parameters.useGoDimension", { name: where.kind === "dimension" ? where.name : "", sketch: where.kind === "dimension" ? where.sketch : "" });
    } else {
      go = { kind: "place", place: use.place };
      tip = t("main.parameters.useGoField", { field: where.kind === "field" ? bindingFieldText(t, where.field) : "", feature: where.kind === "field" ? where.feature : "" });
    }
    return {
      key: use.slot,
      kind: use.place.kind,
      title,
      parts: formulaParts(use.expression ?? "", usedName),
      result: plainText(use.value, use.kind, doc, decimalComma),
      go,
      tip,
    };
  };

  const viaLabel = (via: ValueUse): string =>
    t("main.parameters.usesVia", { via: via.where.kind === "parameter" ? t("main.parameters.usesViaName", { name: via.where.name }) : via.where.kind === "dimension" ? via.name ?? via.where.name : via.where.field });
  const groupOf = (g: UsageGroup): UsageGroupView => ({ key: g.via.slot, label: viaLabel(g.via), entries: g.uses.map((u) => entryOf(u, g.via.name)) });

  const direct = usage.direct.map((u) => entryOf(u, own?.name));
  const groups = usage.indirect.map(groupOf);
  const indirectCount = usage.indirect.reduce((n, g) => n + g.uses.length, 0);

  // The count: "5 Verwendungen" and what they are ("3 Maße, 2 Formeln"), with the indirect ones named next to it.
  const kinds = { dimension: 0, field: 0, parameter: 0 };
  for (const u of usage.direct) kinds[u.place.kind]++;
  const many = (n: number, one: MessageKey, other: MessageKey): string => (n === 1 ? t(one) : t(other, { n }));
  const breakdown = [
    kinds.dimension > 0 ? many(kinds.dimension, "main.parameters.kindDimensionOne", "main.parameters.kindDimensionMany") : "",
    kinds.field > 0 ? many(kinds.field, "main.parameters.kindFieldOne", "main.parameters.kindFieldMany") : "",
    kinds.parameter > 0 ? many(kinds.parameter, "main.parameters.kindFormulaOne", "main.parameters.kindFormulaMany") : "",
  ].filter((s) => s !== "");
  // "3 Maße, 2 Formeln · dazu 3 mittelbar"
  const detail = indirectCount > 0 ? [breakdown.join(", "), t("main.parameters.usesIndirect", { n: indirectCount })].join(" · ") : breakdown.join(", ");
  const count = direct.length > 0 ? { total: many(direct.length, "main.parameters.usesOne", "main.parameters.usesMany"), detail } : null;

  if (row.kind === "user") {
    return {
      kind: "row",
      rowKey: row.key,
      title: t("main.parameters.usesTitle"),
      name: row.name,
      formula: row.expression === rowResult ? row.expression : `${row.expression} = ${rowResult}`,
      references: null,
      count,
      direct,
      groups,
      unused: direct.length === 0 ? { head: t("main.parameters.usesNone"), text: t("main.parameters.usesNoneText", { name: row.name }) } : null,
      footer: t("main.parameters.usesFooter"),
    };
  }

  // A value of the model: the parameters its formula uses, and (a numbered dimension can be named in formulas too) what uses it.
  const items = index.references(slot).flatMap((use): UsageReference[] => {
    const rowKey = use.place.kind === "parameter" ? `user:${use.place.id}` : `model:${use.slot}`;
    if (!rowKeys.has(rowKey)) return [];
    const name = use.name ?? "";
    return [{ key: use.slot, name, rowKey, tip: t(use.place.kind === "parameter" ? "main.parameters.useGoRow" : "main.parameters.useGoValue", { name }) }];
  });
  return {
    kind: "row",
    rowKey: row.key,
    title: t("main.parameters.usesModelTitle"),
    name: modelRowLabel(t, row),
    formula: row.expression === rowResult ? row.expression : `${row.expression} = ${rowResult}`,
    references: {
      heading: items.length === 0 ? t("main.parameters.usesRefsNone") : items.length === 1 ? t("main.parameters.usesRefsOne") : t("main.parameters.usesRefsMany", { n: items.length }),
      items,
      none: items.length === 0 ? t("main.parameters.usesRefsNoneText") : null,
    },
    count,
    direct,
    groups,
    unused: direct.length === 0 ? { head: t("main.parameters.usesNone"), text: t("main.parameters.usesNoneModel") } : null,
    footer: t("main.parameters.usesFooterModel"),
  };
}
