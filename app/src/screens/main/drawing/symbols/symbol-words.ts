// What the list of notices of a sheet says about its tolerance frames, datum letters and surface signs.
import type { SheetScene } from "../../../../drawing/types.ts";
import type { Translate } from "../../../../i18n/core.ts";
import type { SheetNotice } from "../drawing-words.ts";

const KINDS = [
  ["symbolLost", "lost", "error"],
  ["symbolChanged", "changed", "remark"],
  ["symbolUnknown", "unknown", "remark"],
  ["symbolNoSize", "noSize", "error"],
] as const;

export function symbolNotices(t: Translate, scene: Pick<SheetScene, "warnings">): SheetNotice[] {
  return KINDS.flatMap(([kind, word, tone]) => {
    const count = scene.warnings.filter((w) => w.kind === kind).length;
    if (count === 0) return [];
    return [{ id: kind, tone, text: count === 1 ? t(`main.drawingSymbols.notice.${word}One`) : t(`main.drawingSymbols.notice.${word}Many`, { count }) }];
  });
}
