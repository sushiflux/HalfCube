// The words of a refused sketch edit: what the user did, why the engine refused, which constraints are involved, and the
// technical lines for the copy button. Complete sentences, never cut. Pure: text in, text out.
import { idsInText } from "../../document/id-number.ts";
import { formatQuantity } from "../../document/index.ts";
import type { DocumentSettings } from "../../document/types.ts";
import { EngineCommandError, isRefused } from "../../engine/errors.ts";
import { limitValue } from "../../files/problem.ts";
import type { Translate } from "../../i18n/core.ts";
import { bindingRefusalText, distinctNames, problemText, refusalText } from "../../model/index.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";
import { describeElement, dimensionKindLabel, knowsConstraint } from "./describe.ts";
import type { Rejection } from "./session.ts";

export interface RejectText {
  title: string;
  code: string;
  blocks: ErrorBlock[];
  /** The dialog offers "Als Referenzmaß anlegen" next to "Abbrechen". */
  offerReference: boolean;
}

/** The numbers of a refusal's text; the elements it is about (moveBound) are named like in the sketch, never by their ids. */
function namedParams(t: Translate, outcome: { params?: Readonly<Record<string, string | number>>; ids?: readonly string[]; code?: string }, view: Rejection["view"], decimalComma: boolean, settings?: DocumentSettings) {
  if (outcome.code !== "moveBound" || !outcome.ids || outcome.ids.length === 0) return outcome.params;
  return { ...outcome.params, name: outcome.ids.map((id) => describeElement(t, view, id, decimalComma, settings)).join("; ") };
}

/** sketchName: the name of the open sketch ("Skizze1"), for the refusal of a sketch state that stopped the engine twice. */
export function rejectText(t: Translate, rejection: Rejection, decimalComma: boolean, settings?: DocumentSettings, sketchName?: string): RejectText {
  const { action, outcome, view } = rejection;
  if (outcome.reason === "engine" && isRefused(outcome.error)) {
    // The same sketch state stopped the engine twice; the client did not send it again (HC-MAIN-026). The refused change was never committed
    // (a sketch edit is solved before it is), so the text must not advise an undo: that would take back the change before it.
    const what = sketchName ? t("engineWatch.refused.whatSketch", { sketch: sketchName }) : t("engineWatch.refused.whatSketchUnnamed");
    return {
      title: t("engineWatch.refused.changeHeadline"),
      code: "HC-MAIN-026",
      blocks: [
        { kind: "text", text: t("engineWatch.refused.sketchText", { what }) },
        { kind: "code", text: `${outcome.error.name}: ${outcome.error.message}` },
      ],
      offerReference: false,
    };
  }
  // The engine refused because the connected group the solver would have to solve is too large (limit_exceeded, what solverGroup): not a
  // failure of the engine, it answers the same again. Nothing was committed; the advice is the one of the file message.
  if (outcome.reason === "engine" && outcome.error instanceof EngineCommandError && outcome.error.code === "limit_exceeded" && outcome.error.limit?.what === "solverGroup") {
    const { limit } = outcome.error;
    const language = t.language ?? (decimalComma ? "de" : "en");
    return {
      title: t("sketch.reject.solverGroupTitle"),
      code: "HC-SKETCH-SOLVER-GROUP",
      blocks: [
        { kind: "text", text: t("sketch.reject.solverGroupText", { actual: limitValue("solverGroup", limit.actual, language), allowed: limitValue("solverGroup", limit.allowed, language, "mm", true) }) },
        { kind: "text", text: t("files.limit.solverGroupHint") },
        { kind: "code", text: t("sketch.reject.engineMessage", { message: outcome.error.message }), copyOnly: true },
      ],
      offerReference: false,
    };
  }
  if (outcome.reason === "engine") {
    return {
      title: t("sketch.reject.engineTitle"),
      code: "HC-SKETCH-ENGINE",
      blocks: [
        { kind: "text", text: t("sketch.reject.engineText") },
        { kind: "code", text: `${outcome.error.name}: ${outcome.error.message}` },
      ],
      offerReference: false,
    };
  }
  if (outcome.reason === "invalid") {
    // A refusal because of formulas, and one that has a code, is said in the interface's words (which value, which formula; the advice in the
    // user's language); other messages are the editor's own (only a command or script can bring one, see INVALID_CODES).
    const message = outcome.binding
      ? bindingRefusalText(t, outcome.binding)
      : outcome.code
        ? refusalText(t, outcome.code, namedParams(t, outcome, view, decimalComma, settings), { settings, decimalComma })
        : outcome.message;
    return {
      // What the user was making names the refusal ("Ellipse nicht übernommen", "Spiegeln nicht möglich"); the general title is for a dimension,
      // which has no title of its own for this, and for a formula that stands in the way.
      title: action.kind === "dimension" || outcome.binding ? t("sketch.reject.invalidTitle") : t(`sketch.reject.${action.kind}Title`),
      code: "HC-SKETCH-INVALID",
      blocks: [{ kind: "text", text: t("sketch.reject.invalidText", { message }) }],
      offerReference: false,
    };
  }
  const { problem } = outcome;
  const dimension = action.kind === "dimension" ? action.dimension : null;
  const name = dimension
    ? `${dimensionKindLabel(t, dimension.dimKind)}${dimension.value ? ` ${formatQuantity(dimension.value, decimalComma, settings)}` : ""}`
    : "";
  // A constraint or dimension the sketch does not know is the proposed one itself (the engine named it while solving, and it names only that
  // one, never the constraint that already says the same): when the sketch has one of the same kind on the same things, that one is named
  // ("Fest: Punkt 1"), else "diese Abhängigkeit". Every other element is named like in the sketch (Rechteck 1, d3 · 40 mm), never by its id.
  const sameThings = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().join("\u0000") === [...b].sort().join("\u0000");
  // What the engine names itself is not named twice: a twin it lists already is not the missing one.
  const named = new Set([...outcome.conflicting, ...outcome.redundant, ...(problem.refs ?? [])]);
  const alreadyThere = (): string[] => {
    if (dimension) return view.dimensions.filter((d) => d.kind === dimension.dimKind && sameThings(d.refs, dimension.refs) && !named.has(d.id)).map((d) => d.id);
    if (action.kind === "constraint" && "constraint" in action) {
      const asked = action.constraint;
      return view.constraints.filter((c) => c.kind === asked.kind && sameThings(c.refs, asked.refs) && !named.has(c.id)).map((c) => c.id);
    }
    return [];
  };
  const describe = (id: string): string => {
    if (!knowsConstraint(view, id)) {
      const same = alreadyThere();
      if (same.length > 0) return same.map((other) => describeElement(t, view, other, decimalComma, settings)).join("; ");
      if (dimension && id.startsWith("d")) return t("sketch.reject.thisDimension", { name });
      if (!dimension && action.kind === "constraint" && id.startsWith("k")) return t("sketch.reject.thisConstraint");
    }
    return describeElement(t, view, id, decimalComma, settings);
  };
  // The engine's own sentence names ids too (k3, d16): the technical lines say the same words as the rest of the dialog.
  const engineText = problem.message.replace(idsInText("plckdfs"), describe);
  // What the engine found out about the other constraints that take part (sketch.solve explain): the smallest set that already says what the
  // new one says (redundant) or contradicts it (conflicting). It only names them, it proposes no swap. Without it the lists below stay as they were.
  const overdetermined = problem.code === "sketch_conflicting" || problem.code === "sketch_redundant";
  const asConflict = problem.code === "sketch_conflicting";
  const explained = overdetermined ? (outcome.explained ?? []).filter((id) => knowsConstraint(view, id)) : [];
  const listOf = (ids: readonly string[], name: (id: string) => string): string => distinctNames(t, ids.map(name)).join("; ");
  const explainedList = listOf(explained, (id) => describeElement(t, view, id, decimalComma, settings));
  // "Involved, among others: {refs}" takes the explained ones when the engine named no refs of its own.
  const shown = (problem.refs ?? []).length === 0 && explained.length > 0 ? { ...problem, refs: explained } : problem;
  let headline: string;
  try {
    headline = problemText(t, shown, describe, { settings, decimalComma });
  } catch {
    headline = problem.message;
  }
  // A refusal that names nothing at all (no refs, no lists, nothing explained) gets the fallback sentence instead of "Involved: ." with an empty list.
  const namesNothing = (problem.refs ?? []).length === 0 && outcome.conflicting.length === 0 && outcome.redundant.length === 0 && explained.length === 0;
  if (overdetermined && namesNothing) headline = t("sketch.reject.unnamed");
  const blocks: ErrorBlock[] = [
    { kind: "text", text: dimension ? t(dimension.switchToDriving ? "sketch.reject.dimensionDrivingLead" : "sketch.reject.dimensionLead", { name }) : t(`sketch.reject.${action.kind}Lead`) },
    { kind: "text", text: headline },
  ];
  if (explained.length > 0) blocks.push({ kind: "text", text: t(asConflict ? "sketch.reject.conflicting" : "sketch.reject.redundant", { list: explainedList }) });
  // The offset dimension is no measured value to show alone: it is the distance a copy was made at, so no reference dimension is offered for it, in the buttons or in the text.
  // Nor is one offered for a reference dimension that was switched to a driving one: it is a reference dimension already.
  const reference = dimension !== null && dimension.dimKind !== "offset" && !dimension.switchToDriving;
  if (reference) blocks.push({ kind: "text", text: t("sketch.reject.dimensionChoice") });
  // The lists the engine named itself are said in the words of the interface language. The engine's own sentence is English whatever the language
  // is: it stays out of the dialog and goes only into the copied text, as the technical line of the report (ErrorBlock.copyOnly).
  const technical: string[] = [];
  // The explained set (said in its own text block above) replaces the engine's own list of the same kind: it is the more exact one, the others and not the new one itself.
  if (outcome.conflicting.length > 0 && !(explained.length > 0 && asConflict)) technical.push(t("sketch.reject.conflicting", { list: listOf(outcome.conflicting, describe) }));
  if (outcome.redundant.length > 0 && !(explained.length > 0 && !asConflict)) technical.push(t("sketch.reject.redundant", { list: listOf(outcome.redundant, describe) }));
  if (technical.length > 0) blocks.push({ kind: "code", text: technical.join("\n") });
  blocks.push({ kind: "code", text: t("sketch.reject.engineMessage", { message: engineText }), copyOnly: true });
  return {
    title: dimension ? t("sketch.reject.dimensionTitle") : t(`sketch.reject.${action.kind}Title`),
    code: `HC-${problem.code.toUpperCase().replaceAll("_", "-")}`,
    blocks,
    offerReference: reference,
  };
}
