// The words of the "being saved" notice: shown once a save has been under way for SAVING_NOTICE_DELAY_MS, so an ordinary save never makes it
// flicker. Saving waits its turn when the engine is computing; then the notice of the computation says that the save follows.
import type { Translate } from "../i18n/core.ts";

export const SAVING_NOTICE_DELAY_MS = 1000;

/** "Halter.hcube wird gespeichert … 3 s", or null while nothing is being saved or not for long enough. `since` and `now` in milliseconds of one clock. */
export function savingNoticeText(t: Translate, since: number | null, now: number, name: string): string | null {
  if (since === null || now - since < SAVING_NOTICE_DELAY_MS) return null;
  return t("files.saving.title", { name, s: Math.floor((now - since) / 1000) });
}
