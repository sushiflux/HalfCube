// The words of the dialog "insert mesh" besides its labels: what is wrong with a file, why a preview or OK failed, and the room these texts need. Pure:
// text in, text out.
import type { HalfCubeDocument } from "../../document/types.ts";
import { isCommandError } from "../../engine/errors.ts";
import { problemFromBridge, problemText as fileProblemText } from "../../files/problem.ts";
import { formatBytes } from "../../files/when.ts";
import type { Translate } from "../../i18n/core.ts";
import type { Language } from "../../i18n/types.ts";
import { localeOf, usesDecimalComma } from "../../i18n/registry.ts";
import { problemText } from "../../model/index.ts";
import { describeDocumentId } from "../../screens/sketch/describe.ts";
import { unitName } from "../../screens/main/unit-labels.ts";
import type { ErrorBlock } from "../../ui/errorText.ts";
import { failureReserveOf, type FeatureFailure } from "../../ui/feature-dialog/index.ts";
import { quantityReserve } from "../common/message-reserve.ts";
import type { CommandFailure } from "./command.ts";
import type { MeshFileFailure } from "./file.ts";
import { MESH_UNITS } from "./spec.ts";

/** Why a file did not come into the document: the sentences for the user, the code, and the technical lines. */
export interface FileWords {
  code: string;
  text: string;
  details: readonly ErrorBlock[];
}

/** The place the engine's sentence names ("line 12", "triangle 7"), in the language; empty without one. */
function placeOf(t: Translate, message: string): string {
  const found = /\b(line|triangle) (\d+)\b/.exec(message);
  if (!found) return "";
  return ` ${t(found[1] === "line" ? "steps.meshImport.atLine" : "steps.meshImport.atTriangle", { n: found[2]! })}`;
}

const numberOf = (n: number, language: Language): string => new Intl.NumberFormat(localeOf(language)).format(n);

export function fileFailureWords(t: Translate, language: Language, failure: MeshFileFailure): FileWords {
  const name = failure.name === "" ? t("steps.meshImport.aFile") : failure.name;
  switch (failure.kind) {
    case "bridge": {
      const words = fileProblemText(t, language, problemFromBridge(failure.error, name));
      return { code: words.code, text: `${words.headline}. ${words.text}`, details: words.details.slice(1) };
    }
    case "empty":
      return { code: "HC-MESH-EMPTY", text: t("steps.meshImport.unreadable_empty", { name }), details: [] };
    case "documentBytes":
      return { code: "HC-MESH-TOO-MUCH", text: t("steps.meshImport.tooMuch", { name, bytes: formatBytes(failure.bytes, language), allowed: formatBytes(failure.allowed, language) }), details: [] };
    case "engine": {
      const { error } = failure;
      const details: ErrorBlock[] = [{ kind: "code", text: `${error.name}: ${error.message}` }];
      // otherFiles is a reason of STEP and IGES files only.
      if (isCommandError(error) && error.code === "mesh_unreadable" && error.reason !== undefined && error.reason !== "otherFiles") {
        const text = t(`steps.meshImport.unreadable_${error.reason}`, { name }) + placeOf(t, error.message);
        return { code: `HC-MESH-${error.reason.toUpperCase()}`, text, details };
      }
      if (isCommandError(error) && error.limit?.what === "meshTriangles") return { code: "HC-MESH-LIMIT", text: t("steps.meshImport.tooManyTriangles", { name, allowed: numberOf(error.limit.allowed, language) }), details };
      if (isCommandError(error) && error.limit?.what === "meshBytes") return { code: "HC-MESH-LIMIT", text: t("steps.meshImport.tooLarge", { name, allowed: formatBytes(error.limit.allowed, language) }), details };
      return { code: "HC-MESH-ENGINE", text: t("steps.meshImport.fileEngine", { name }), details };
    }
  }
}

function reasonOf(t: Translate, problem: Parameters<typeof problemText>[1], doc: HalfCubeDocument, decimalComma: boolean): string {
  try {
    return problemText(t, problem, (id) => describeDocumentId(t, doc, id, decimalComma), { settings: doc.settings, decimalComma });
  } catch {
    // A code this version does not know: the engine's own text is better than nothing.
    return problem.message;
  }
}

export function failureText(t: Translate, language: Language, failure: CommandFailure, doc: HalfCubeDocument): FeatureFailure {
  switch (failure.kind) {
    case "preview":
    case "rejected": {
      const rejected = failure.kind === "rejected";
      const { problem } = failure;
      return {
        headline: t(rejected ? "steps.meshImport.commitFailedTitle" : "steps.meshImport.previewFailedTitle"),
        reason: reasonOf(t, problem, doc, usesDecimalComma(language)),
        code: `HC-MESHIMPORT-${problem.code.toUpperCase()}`,
        details: [
          ...(rejected ? [{ kind: "text" as const, text: t("steps.meshImport.commitFailedLead") }] : []),
          { kind: "code", text: t("sketch.reject.engineMessage", { message: problem.message }), copyOnly: true },
        ],
      };
    }
    case "engine":
      return {
        headline: t("steps.meshImport.engineTitle"),
        code: "HC-MESHIMPORT-ENGINE",
        details: [
          { kind: "text", text: t("steps.meshImport.engineText") },
          { kind: "code", text: `${failure.error.name}: ${failure.error.message}` },
        ],
      };
    case "invalid":
      return { headline: t("steps.meshImport.invalidTitle"), code: "HC-MESHIMPORT-INVALID", details: [{ kind: "code", text: failure.message }] };
    case "file": {
      const { code, text, details } = fileFailureWords(t, language, failure.failure);
      return { headline: t("steps.meshImport.fileFailedTitle"), reason: text, code, details: [{ kind: "text", text: t("steps.meshImport.fileKept") }, ...details] };
    }
  }
}

/** The room under the dialog for the folded notice of a failure. */
export function failureReserve(t: Translate): { headline: string; code: string }[] {
  return [
    ...failureReserveOf("HC-MESHIMPORT", {
      problem: [t("steps.meshImport.previewFailedTitle"), t("steps.meshImport.commitFailedTitle")],
      engine: t("steps.meshImport.engineTitle"),
      invalid: t("steps.meshImport.invalidTitle"),
    }),
    { headline: t("steps.meshImport.fileFailedTitle"), code: "HC-MESH-NOTFINITE" },
  ];
}

/** Every text the dialog's message line can show. */
export function messageReserve(t: Translate, decimalComma: boolean): string[] {
  return [
    t("steps.meshImport.hint"),
    t("steps.meshImport.hintOpen"),
    t("steps.meshImport.reading"),
    t("steps.meshImport.fileLost"),
    ...MESH_UNITS.map((unit) => t("steps.meshImport.unitGuessed", { unit: unitName(t, unit) })),
    ...quantityReserve(t, ["length"], decimalComma),
  ];
}

/** A file name for the field: the beginning and the end of a long one, so the ending stays readable. */
export function shortName(name: string, max = 24): string {
  const letters = Array.from(name);
  if (letters.length <= max) return name;
  const end = Math.floor((max - 1) / 2);
  return `${letters.slice(0, max - 1 - end).join("")}…${letters.slice(-end).join("")}`;
}
