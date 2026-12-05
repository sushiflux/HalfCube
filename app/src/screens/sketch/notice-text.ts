// The words of a notice of the hint bar (ctx.notify): one fixed text of sketch.notice.*, or one line per entry of a notice with several lines
// (the notes of a modification that was made, see model/sketch-modify.ts). Pure: text in, text out; nothing is cut here or by the bar.
import type { Translate } from "../../i18n/core.ts";
import { modifyNoteText } from "../../model/texts.ts";
import type { Notice, NoticeLine } from "./tool.ts";

function lineText(t: Translate, line: NoticeLine): string {
  if (typeof line === "string") return t(`sketch.notice.${line}`);
  if (line.kind === "autoSet") return line.count === 0 ? t("sketch.notice.autoNone") : line.count === 1 ? t("sketch.notice.autoSetOne") : t("sketch.notice.autoSetMany", { count: line.count });
  return modifyNoteText(t, line);
}

/** The lines the hint bar shows for the notice, in order (a fixed notice is one line). */
export function noticeLines(t: Translate, notice: Notice): string[] {
  return typeof notice === "string" ? [lineText(t, notice)] : notice.lines.map((line) => lineText(t, line));
}

/** The value of the bar's `data-prompt` attribute for a notice: the id of a fixed notice, "lines" for one with several lines. */
export const noticeKey = (notice: Notice): string => (typeof notice === "string" ? notice : notice.id);
