// The context badge over the 3D view (ContextBar.tsx) has its own contrast pairs in contrast.ts: its frame, its words and its marks on its own surface
// (u24, t27, t28, u25) and its frame against the view (u17). themes.test.ts holds every pair to its ratio in all seven themes, light and dark; this file
// holds the pairs to the badge: they are in the list, they name the tokens the component really uses, and the numbers are written out per theme.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contrastPairs, contrastTargets, evaluatePairs } from "../../../app/src/theme/contrast.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";

const repoRoot = join(import.meta.dirname, "../../..");
const BADGE_PAIRS = ["u17", "u24", "t27", "t28", "u25"] as const;

describe("context badge contrast", () => {
  const source = readFileSync(join(repoRoot, "app/src/screens/main/ContextBar.tsx"), "utf8");

  it("the badge is drawn with the tokens its pairs name: surface fill, muted frame and words, text colour, primary strip and pencil", () => {
    const root = /className="(absolute top-2[^"]*)"/.exec(source)?.[1] ?? "";
    expect(root).toContain("border-muted");
    expect(root).toContain("bg-surface");
    expect(source).toContain("text-muted");
    expect(source).toContain("bg-primary");
    expect(source).toContain("text-primary");
    // No other colour classes: a new one needs its own pair. The button "Zur Baugruppe" has the frame of a field on the surface (u1) and the text on surface 2 under
    // the pointer (t3); the strip of an assembly has the colour of the component (component-colours.test.ts).
    const colours = new Set((source.match(/\b(?:text|bg|border)-(?!\[)[a-z0-9-]+/g) ?? []).filter((c) => !/^(text-(?:left|center|right)|border-?)$/.test(c)));
    expect([...colours].sort()).toEqual(["bg-primary", "bg-surface", "bg-surface-2", "border-line-strong", "border-muted", "text-muted", "text-primary"]);
  });

  it("every pair of the badge is in the list, with the kind and the backgrounds the badge has", () => {
    for (const id of BADGE_PAIRS) expect(contrastPairs.some((p) => p.id === id), `${id}`).toBe(true);
    const by = (id: string) => contrastPairs.find((p) => p.id === id)!;
    expect(by("u17")).toMatchObject({ kind: "ui", fg: "muted" });
    expect(by("u17").bgs).toEqual(["viewport", "viewport2"]);
    for (const id of ["u24", "t27", "t28", "u25"]) expect(by(id).bgs, `${id}`).toEqual(["surface"]);
    expect(by("t27")).toMatchObject({ kind: "text", fg: "text" });
    expect(by("t28")).toMatchObject({ kind: "text", fg: "muted" });
  });

  for (const theme of themes) {
    for (const mode of modes) {
      it(`${theme.key} ${mode}: words on the badge surface at least ${contrastTargets.text[theme.highContrast ? "high" : "normal"]}:1, its frame and marks and its frame against the view at least ${contrastTargets.ui[theme.highContrast ? "high" : "normal"]}:1`, () => {
        const results = evaluatePairs(theme, mode).filter((r) => (BADGE_PAIRS as readonly string[]).includes(r.pair.id));
        expect(results.map((r) => r.pair.id).sort()).toEqual([...BADGE_PAIRS].sort());
        const failures = results.filter((r) => r.ratio < r.target).map((r) => `${r.pair.id}: ${r.ratio.toFixed(2)} on ${r.worstBg}, needs ${r.target}`);
        expect(failures).toEqual([]);
      });
    }
  }
});
