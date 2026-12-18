// The live helper's frame and card in all seven themes, light and dark. The pairs that sit on the page's own surfaces are in contrast.ts (u30, u31 and the text pairs the
// card uses: t2, t6, t8) and held by themes.test.ts. Here the part that is about the dimming: the frame and the card must stand out from the dimmed page. What stands out
// differs by mode, so the rule is that the best of the two parts is enough: in light the white halo of the frame and the card's surface against the dark scrim, in dark
// the primary line of the frame and the card's strong border.
import { describe, expect, it } from "vitest";
import { contrastRatio, contrastTargets, dimmedByHint, evaluatePairs } from "../../../app/src/theme/contrast.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";

for (const theme of themes) {
  for (const mode of modes) {
    const tokens = theme.tokens[mode];
    const ui = contrastTargets.ui[theme.highContrast ? "high" : "normal"];
    const dimmed = [tokens.bg, tokens.surface, tokens.viewport, tokens.viewport2].map(dimmedByHint);
    const worst = (colour: string) => Math.min(...dimmed.map((d) => contrastRatio(colour, d)));

    describe(`${theme.key} ${mode}`, () => {
      it(`the frame (the primary line and its halo in the surface colour) stands out from the dimmed page by at least ${ui}:1`, () => {
        expect(Math.max(worst(tokens.primary), worst(tokens.surface))).toBeGreaterThanOrEqual(ui);
      });

      it(`the card (its surface and its strong border) stands out from the dimmed page by at least ${ui}:1`, () => {
        expect(Math.max(worst(tokens.surface), worst(tokens.lineStrong))).toBeGreaterThanOrEqual(ui);
      });

      it(`the frame's primary line is told from its halo and from the control by at least ${ui}:1 (u30, u31)`, () => {
        const results = evaluatePairs(theme, mode).filter((r) => r.pair.id === "u30" || r.pair.id === "u31");
        expect(results.map((r) => r.pair.id)).toEqual(["u30", "u31"]);
        for (const r of results) expect(r.ratio, `${r.pair.id} on ${r.worstBg}`).toBeGreaterThanOrEqual(r.target);
      });

      it("the card's words are the text and muted colours on the surface at the text ratio (t2, t6)", () => {
        const results = evaluatePairs(theme, mode).filter((r) => r.pair.id === "t2" || r.pair.id === "t6");
        expect(results).toHaveLength(2);
        for (const r of results) expect(r.ratio).toBeGreaterThanOrEqual(r.target);
      });
    });
  }
}
