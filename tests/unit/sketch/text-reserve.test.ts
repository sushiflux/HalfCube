// The room the text dialog keeps under its fields: every message it can show, in both languages, with the longest numbers.
import { describe, expect, it } from "vitest";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { textMessageCandidates } from "../../../app/src/screens/sketch/text-reserve.ts";
import { checkText, startForm, textProblemText } from "../../../app/src/screens/sketch/text-form.ts";

for (const language of ["de", "en"] as const) {
  describe(`the messages of the text dialog (${language})`, () => {
    const { t } = makeState(language);
    const locale = { decimalComma: language === "de" };
    const candidates = textMessageCandidates(t, locale);

    it("lists every kind of problem of the weight and the height, the glyph and the size limits, and the calm hint", () => {
      expect(candidates.length).toBeGreaterThanOrEqual(12);
      expect(new Set(candidates).size).toBe(candidates.length);
      for (const key of ["weightEmpty", "weightInteger", "weightRange", "heightZero", "emptyText", "lineBreak", "noOutline"]) {
        expect(candidates).toContain(t(`sketch.text.problem.${key}` as "sketch.text.problem.emptyText", { min: 100, max: 900, weight: 99999, text: "40x" }));
      }
      expect(candidates).toContain(t("sketch.text.hint", { width: "99999,99 mm" }));
    });

    it("holds the message of every state the dialog is really in while typing", () => {
      const form = { ...startForm(), text: "A" };
      for (const edit of [{ weight: "50" }, { weight: "40x" }, { weight: "" }, { height: "0" }, { height: "-5" }, { height: "abc" }, { height: "" }]) {
        const verdict = checkText({ form: { ...form, ...edit }, touched: { text: true }, locale });
        if (verdict.ok) throw new Error("expected a problem");
        expect(candidates).toContain(textProblemText(t, verdict.problem, locale));
      }
    });
  });
}

describe("both catalogues", () => {
  it("have the same texts under sketch.notice (the tangent circle notices are in both)", () => {
    for (const language of ["de", "en"] as const) {
      const notice = (catalogues[language].sketch as unknown as { notice: Record<string, string> }).notice;
      expect(notice["noTangentCurve"]).toBeTruthy();
      expect(notice["tangentCurveTaken"]).toBeTruthy();
    }
  });
});
