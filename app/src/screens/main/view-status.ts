// The status bar's line about the active view, in words: "Ansicht: Oben (3 von 4) · gekoppelt". The position only with several views,
// "gekoppelt" only while the view holds its direction. The line also gives the longest text it can ever have in the language, which the
// status bar reserves so nothing beside it moves when the view, its name or the count changes.
import type { Translate } from "../../i18n/core.ts";
import { viewContents, type PaneTitle } from "../../viewport/view-layout.ts";
import type { ViewStatus } from "../../viewport/pane-chrome.ts";

export function viewStatusText(t: Translate, status: ViewStatus): string {
  const name = t(`viewport.multi.contents.${status.title}`);
  const text = status.position ? t("main.status.viewOf", { name, n: status.position.n, m: status.position.of }) : t("main.status.view", { name });
  return status.coupled ? t("main.status.viewCoupled", { text }) : text;
}

/** Whether a view can hold its direction: only a standard view can (the perspective view and a turned orthographic view are free). */
export const canBeCoupled = (title: PaneTitle): boolean => title !== "perspective" && title !== "orthographic";

/** The longest line the status can show in this language: every view name, four of four, and "gekoppelt" for the views that can be coupled. */
export function viewStatusReserve(t: Translate): string {
  const titles: PaneTitle[] = [...viewContents, "orthographic"];
  let longest = "";
  for (const title of titles) {
    const text = viewStatusText(t, { title, position: { n: 4, of: 4 }, coupled: canBeCoupled(title) });
    if (text.length > longest.length) longest = text;
  }
  return longest;
}
