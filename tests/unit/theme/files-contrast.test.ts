// WCAG pairs of the elements the file functions added, in the default theme (Präzision), light and dark: text 4.5:1, the marks
// that carry meaning (the unsaved dot, the select field's frame, the check mark, the accent lines) 3:1. Computed against the real
// background each element stands on.
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { themes } from "../../../app/src/theme/themes.ts";

const praezision = themes.find((t) => t.key === "praezision")!;

interface Pair {
  what: string;
  fg: string;
  bg: string;
  min: number;
}

const pairs = (mode: "light" | "dark"): Pair[] => {
  const c = praezision.tokens[mode] as Record<string, string>;
  const t = (name: string): string => c[name]!;
  return [
    { what: "menu entry, dialog text, select face (text on surface)", fg: t("text"), bg: t("surface"), min: 4.5 },
    { what: "shortcut, notes, details (muted text on surface)", fg: t("muted"), bg: t("surface"), min: 4.5 },
    { what: "file extension in the tab and the lock facts (muted on bg)", fg: t("muted"), bg: t("bg"), min: 4.5 },
    { what: "document name in the tab (text on bg)", fg: t("text"), bg: t("bg"), min: 4.5 },
    { what: "recovery rows and lock facts (text on bg)", fg: t("text"), bg: t("bg"), min: 4.5 },
    { what: "menu entry under the pointer (text on primary-soft)", fg: t("text"), bg: t("primarySoft"), min: 4.5 },
    { what: "chosen unit (text on primary-soft)", fg: t("text"), bg: t("primarySoft"), min: 4.5 },
    { what: "Speichern, the main action (on-primary on primary)", fg: t("onPrimary"), bg: t("primary"), min: 4.5 },
    { what: "Nicht speichern (destructive text on surface)", fg: t("destructive"), bg: t("surface"), min: 4.5 },
    { what: "Verwerfen on the recovery row (destructive text on bg)", fg: t("destructive"), bg: t("bg"), min: 4.5 },
    { what: "the unsaved dot (muted on bg)", fg: t("muted"), bg: t("bg"), min: 3 },
    { what: "the frame of the select field (line-strong on surface)", fg: t("lineStrong"), bg: t("surface"), min: 3 },
    { what: "the check mark of the chosen unit (primary on primary-soft)", fg: t("primary"), bg: t("primarySoft"), min: 3 },
    { what: "the accent line of a row (primary on surface)", fg: t("primary"), bg: t("surface"), min: 3 },
    { what: "the notice's info icon and accent (primary on surface)", fg: t("primary"), bg: t("surface"), min: 3 },
    { what: "the unit chip at the closed node (text on bg)", fg: t("text"), bg: t("bg"), min: 4.5 },
  ];
};

describe.each(["light", "dark"] as const)("contrast of the file functions in Präzision, %s", (mode) => {
  for (const pair of pairs(mode)) {
    it(`${pair.what} reaches ${pair.min}:1`, () => {
      expect(contrastRatio(pair.fg, pair.bg)).toBeGreaterThanOrEqual(pair.min);
    });
  }
});
