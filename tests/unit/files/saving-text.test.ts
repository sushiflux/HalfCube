// The notice of a save that takes longer than a second.
import { expect, it } from "vitest";
import { SAVING_NOTICE_DELAY_MS, savingNoticeText } from "../../../app/src/files/saving-text.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

it("shows only after a second, names the file and counts whole seconds, in both languages", () => {
  const { t } = makeState("de");
  expect(savingNoticeText(t, null, 9000, "Halter.hcube")).toBeNull();
  expect(savingNoticeText(t, 1000, 1000 + SAVING_NOTICE_DELAY_MS - 1, "Halter.hcube")).toBeNull();
  expect(savingNoticeText(t, 1000, 4500, "Halter.hcube")).toBe("Halter.hcube wird gespeichert … 3 s");
  expect(savingNoticeText(makeState("en").t, 1000, 4500, "Halter.hcube")).toBe("Saving Halter.hcube … 3 s");
});
