// The words of a refusal of copying or pasting: from the reason a command gave (`details.reason`, see commands/builtin-clipboard.ts) to the calm sentence of
// the notice over the view (steps.clipboard.notice…). Pure; the window decides where it is shown. A refusal with no reason of ours (the engine did not
// answer, a step failed) has no notice: the window shows its usual failure dialog for it.
import type { CommandError } from "../commands/registry.ts";
import { commandErrorText } from "../commands/common.ts";
import type { Translate } from "../i18n/core.ts";
import type { ClipboardContent } from "./store.ts";

export interface NoticeFacts {
  /** What is on the clipboard now (the names of copied bodies, the sketch of copied elements). */
  content: ClipboardContent | null;
  /** The name of the sketch the copied elements belong to, when it is known. */
  sketchName: (sketchId: string) => string;
}

const textOf = (details: Readonly<Record<string, unknown>> | undefined, key: string): string => {
  const value = details?.[key];
  return typeof value === "string" ? value : "";
};

/** The sentence for a reason, or null when the reason is none of ours. */
export function noticeOfReason(t: Translate, reason: string, details: Readonly<Record<string, unknown>> | undefined, facts: NoticeFacts): string | null {
  switch (reason) {
    case "nothing_chosen":
      return t("steps.clipboard.noticeNothingChosen");
    case "clipboard_empty":
      return t("steps.clipboard.noticeClipboardEmpty");
    case "no_open_sketch":
      return t("steps.clipboard.noticeNoOpenSketch");
    case "sketch_open":
      return t(facts.content?.kind === "part" ? "steps.occurrence.sketchOpen" : "steps.clipboard.noticeSketchOpen");
    case "part_gone":
      return t("steps.occurrence.partGone", { name: textOf(details, "name") });
    case "other_part":
      return t("steps.occurrence.pasteOtherPart", { name: textOf(details, "name"), component: textOf(details, "component") });
    case "other_sketch": {
      const id = typeof details?.["sketch"] === "string" ? details["sketch"] : facts.content?.kind === "sketch" ? facts.content.sketchId : "";
      return t("steps.clipboard.noticeOtherSketch", { name: facts.sketchName(id) });
    }
    case "source_gone": {
      if (facts.content?.kind === "bodies") {
        const names = Array.isArray(details?.["names"]) ? (details["names"] as unknown[]).map(String) : facts.content.names;
        return t(names.length === 1 ? "steps.clipboard.noticeSourceGoneBody" : "steps.clipboard.noticeSourceGoneBodies", { names: names.map((name) => t("steps.clipboard.nameQuoted", { name })).join(", ") });
      }
      return t("steps.clipboard.noticeSourceGoneElements");
    }
    // A copy that did not happen: it says nothing of a paste and does not look at what the clipboard held before.
    case "copy_source_gone":
      return t("steps.clipboard.noticeCopySourceGone");
    case "constraints_only":
      return t("steps.clipboard.noticeConstraintsOnly");
    case "on_original":
      return t("steps.clipboard.noticeOnOriginal");
    case "out_of_range":
      return t("steps.clipboard.noticeOutOfRange");
    case "not_over_view":
      return t("steps.clipboard.noticeNotOverView");
    case "no_target":
      return t("steps.clipboard.noticeNoTarget");
    case "projected_only":
      return t("steps.clipboard.noticeProjectedOnly");
    default:
      return null;
  }
}

/**
 * The notice for a failed command, or null when the failure is a real one that the failure dialog must show. A busy answer (a change is still running)
 * is a notice too. A choice the sketch cannot copy is worded by the sketch's own refusal text when it has a code, else by the general sentence.
 */
export function noticeOfError(t: Translate, error: CommandError, facts: NoticeFacts): string | null {
  if (error.code === "busy") return t("steps.clipboard.noticeBusy");
  const reason = typeof error.details?.["reason"] === "string" ? error.details["reason"] : null;
  if (reason === null) return null;
  if (reason === "not_copyable") return typeof error.details?.["invalidCode"] === "string" ? commandErrorText(t, error) : t("steps.clipboard.noticeNotCopyable");
  return noticeOfReason(t, reason, error.details, facts);
}
