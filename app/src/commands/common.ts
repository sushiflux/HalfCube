// Shared pieces of the built-in commands: availability checks, mapping editor outcomes to command errors, and the ids a
// sketch edit added (what a command answers, so a caller can refer to the new elements in the next command).
import { OPTIONAL_LISTS, type OptionalList } from "../document/sketch-elements.ts";
import type { NoSketchReason } from "../drawing/types.ts";
import type { BindingRefusal } from "../document/expression-bindings.ts";
import type { SketchData } from "../document/types.ts";
import { isRefused } from "../engine/errors.ts";
import type { Problem } from "../engine/generated/protocol.ts";
import { LinkedPartLocked, type LinkedRefusal } from "../document/link-lock.ts";
import type { AnimationRefusal } from "../model/animation-edit.ts";
import { someNames } from "../drawing/words.ts";
import { sketchFeature } from "../model/doc-edit.ts";
import { linkedText } from "../model/linked-text.ts";
import type { EditOutcome } from "../model/editors.ts";
import type { Translate } from "../i18n/core.ts";
import { usesDecimalComma } from "../i18n/registry.ts";
import type { Messages } from "../i18n/types.ts";
import { isSheetSketchProblem } from "../model/problem-variants.ts";
import { problemText, refusalText } from "../model/texts.ts";
import { INVALID_CODES, type InvalidCode } from "../model/sketch-shape.ts";
import { fail, failParams, type AvailabilityContext, type CommandError, type Unavailable } from "./registry.ts";

type DrawingWords = keyof Messages["main"]["drawing"]["refused"];

export const noOpenSketch: Unavailable = { reason: "no_open_sketch", message: "No sketch is open; open one with sketch.create or sketch.edit." };
export const sketchIsOpen: Unavailable = { reason: "sketch_open", message: "A sketch is open; finish it with sketch.finish first." };

export const needsOpenSketch = (ctx: AvailabilityContext): true | Unavailable => (ctx.workspace.sketch ? true : noOpenSketch);
export const needsNoOpenSketch = (ctx: AvailabilityContext): true | Unavailable => (ctx.workspace.sketch ? sketchIsOpen : true);

/** Answers a refused edit with its command error; does nothing for { ok: true }. */
export function expectOk(outcome: EditOutcome): void {
  if (outcome.ok) return;
  switch (outcome.reason) {
    case "rejected": {
      // The other constraints and dimensions that take part (redundant or conflicting with the new one) are named in the message and in
      // details.explained, as the dialog of the mouse path names them. A command that adds a constraint or dimension gets them; others have none.
      const explained = outcome.explained ?? [];
      const taking = explained.length > 0 ? ` Taking part with it: ${explained.join(", ")}.` : "";
      return fail("refused", `The change was refused: ${outcome.problem.message}${taking}`, {
        problem: outcome.problem,
        conflicting: outcome.conflicting,
        redundant: outcome.redundant,
        ...(explained.length > 0 ? { explained } : {}),
      });
    }
    case "engine":
      // The editor hands on whatever stopped it; the document store saying no for a linked part is not the engine, and the registry answers it.
      if (outcome.error instanceof LinkedPartLocked) throw outcome.error;
      return fail("engine", `The engine did not answer, nothing was changed: ${outcome.error.message}`, { error: outcome.error.message });
    case "invalid":
      // A malformed input of a modification (an unknown id, pieces out of order) is the caller's parameters, not a refusal of the sketch.
      if (outcome.malformed) return failParams([{ path: "", message: outcome.message }]);
      // The code and the numbers of a refusal the interface words itself go with it (invalidCommandText), the message stays English.
      return fail("invalid", outcome.message, outcome.code ? { invalidCode: outcome.code, ...(outcome.params ? { invalidParams: outcome.params } : {}) } : undefined);
  }
}

/**
 * What to show a user of a command that failed: the sentence of the language for a part that comes from a file and for a refusal that has a code
 * (sketch.reject.invalidCode.*, the code and numbers are in the error's details) or that the registry gives, else the error's own English message, which scripts and logs read.
 */
export const commandErrorText = (t: Translate, error: CommandError): string => commandErrorWords(t, error) ?? error.message;

/** The same for a place that must not show the English message: null when there is no sentence for it. */
export function commandErrorWords(t: Translate, error: CommandError): string | null {
  const reason = error.details?.["reason"], linked = error.details?.["linked"] as LinkedRefusal | undefined;
  if (reason === "linked" && linked !== undefined) return linkedText(t, linked);
  // What the registry itself says no to, before the command begins.
  if (error.code === "busy" && reason === "dialog_open") return t("main.toolbar.dialogOpen");
  if (error.code === "busy" && reason === "undo_group_open") return t("main.toolbar.changeRunning");
  if (error.code === "unavailable" && reason === "workspace") return t("main.workspace.locked");
  if (error.code === "unavailable" && reason === "sketch_open") return t("main.workspace.lockedSketch");
  if (error.code === "unavailable" && reason === "not_on_sheet") return t("main.drawing.refused.sketchTool");
  const problem = error.details?.["problem"] as Problem | undefined;
  if (error.code === "refused" && problem !== undefined && isSheetSketchProblem(problem)) return problemText(t, problem, undefined, { decimalComma: usesDecimalComma(t.language ?? "en") });
  const noSketch = error.details?.["noSketch"];
  if (reason === "drawing" && typeof noSketch === "string") return t(`model.problem.sheet_sketch_on_${noSketch as NoSketchReason}`);
  const drawing = error.details?.["drawing"];
  if (reason === "drawing" && typeof drawing === "string") return t(`main.drawing.refused.${drawing as DrawingWords}`, { limit: Number(error.details?.["limit"] ?? 0), names: someNames(t, (error.details?.["names"] ?? []) as string[]) });
  const animations = error.details?.["refusal"] as AnimationRefusal | undefined;
  if (reason === "too_many" && animations?.reason === "too_many" && animations.what === "animations") return t("steps.animation.tooManyAnimations", { limit: animations.limit });
  const code = error.details?.["invalidCode"];
  if (error.code !== "invalid" || typeof code !== "string" || !Object.hasOwn(INVALID_CODES, code)) return null;
  const params = error.details?.["invalidParams"];
  return refusalText(t, code as InvalidCode, typeof params === "object" && params !== null ? (params as Record<string, string | number>) : undefined);
}

/**
 * An exception from an engine request (crash, restart, time limit) as a command error. details.refused is true when the engine client did
 * not send the request because the same work stopped the engine twice (EngineRefusedError): a caller with a window can say so.
 */
export function engineFailure(e: unknown, what: string): never {
  if (e instanceof LinkedPartLocked) throw e;
  const text = e instanceof Error ? e.message : String(e);
  return fail("engine", `${what}: ${text}`, { error: text, ...(isRefused(e) ? { refused: true } : {}) });
}

/**
 * The ids a command added, per kind. The lists of points, lines, circles and constraints are always there; the lists of the other curves
 * (arcs, ellipses, elliptical arcs, splines, conics, texts) and of the patterns only when the command added something to them, like the document.
 */
export interface SketchIds {
  points: string[];
  lines: string[];
  circles: string[];
  constraints: string[];
  arcs?: string[];
  ellipses?: string[];
  ellipseArcs?: string[];
  splines?: string[];
  conics?: string[];
  texts?: string[];
  patterns?: string[];
}

const idsOf = (s: SketchData | undefined, list: "points" | "lines" | "circles" | "constraints" | OptionalList): string[] => (s?.[list] as readonly { id: string }[] | undefined)?.map((e) => e.id) ?? [];

/** The ids that are in after but not in before, per kind, in document order. */
export function addedIds(before: SketchData | undefined, after: SketchData | undefined): SketchIds {
  const added = (list: Parameters<typeof idsOf>[1]) => {
    const old = new Set(idsOf(before, list));
    return idsOf(after, list).filter((id) => !old.has(id));
  };
  const out: SketchIds = { points: added("points"), lines: added("lines"), circles: added("circles"), constraints: added("constraints") };
  for (const list of OPTIONAL_LISTS) {
    const ids = added(list);
    if (ids.length > 0) out[list] = ids;
  }
  return out;
}

/** The data of the open sketch as its document holds it now. */
export function openSketchData(ctx: AvailabilityContext): SketchData | undefined {
  const editor = ctx.workspace.sketch;
  return editor ? sketchFeature(ctx.workspace.sketchStore.getSnapshot(), editor.sketchId)?.sketch : undefined;
}

/**
 * The details of a refused value change (parameter.set, parameter.setModelValue): reason "formula_failed" when a formula cannot follow,
 * "document_invalid" when the formulas follow but the model would be invalid (a pattern count of 1, no copy left), with the problems by code
 * and step so a caller with a window can word them itself.
 */
export function refusedDetails(refusal: BindingRefusal): Record<string, unknown> {
  if (refusal.kind !== "document") return { reason: "formula_failed" };
  return { reason: "document_invalid", problems: refusal.problems, details: refusal.details };
}
