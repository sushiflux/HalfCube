// The tint of a hovered or selected face: strong enough to read on a light body, left thin on a dark one, and the figures are the checks' own contrast.
import { describe, expect, it } from "vitest";
import { contrastRatio } from "../../../app/src/theme/contrast.ts";
import { blendOver, chooseTint, seenColour, TINT_RULES } from "../../../app/src/viewport/selection-tint.ts";

const SELECTION_LIGHT = "#1f75ae";
const SELECTION_DARK = "#4cd1e0";
const HOVER_LIGHT = "#b05f00";
const BASE_SELECTION = 0.22;
const BASE_HOVER = 0.14;

/** The contrast the tint really makes on a body: the tinted face against the same face untinted (the figure chooseTint aims at). */
function made(ink: string, base: number, body: string, metalness: number, kind: "selection" | "hover") {
  const t = chooseTint(ink, base, body, metalness, TINT_RULES[kind]);
  const face = seenColour(body, metalness);
  return { ...t, check: contrastRatio(blendOver(face, t.color, t.opacity), face) };
}

describe("chooseTint", () => {
  it("reaches 3:1 for a selected face on light grey and white bodies, in the light and in the dark colour", () => {
    for (const body of ["#c7d2dc", "#f2f2ee", "#ffffff", "#e9eef3"]) {
      for (const ink of [SELECTION_LIGHT, SELECTION_DARK]) {
        const t = made(ink, BASE_SELECTION, body, 0, "selection");
        expect(t.check, `${body} ${ink}`).toBeGreaterThanOrEqual(3);
        expect(t.contrast).toBeCloseTo(t.check, 6);
        expect(t.opacity).toBeLessThanOrEqual(TINT_RULES.selection.cap);
      }
    }
  });
  it("makes a hovered face clearly visible on a light body too (2:1), less strong than a selected one", () => {
    const hover = made(HOVER_LIGHT, BASE_HOVER, "#c7d2dc", 0, "hover");
    const selected = made(SELECTION_LIGHT, BASE_SELECTION, "#c7d2dc", 0, "selection");
    expect(hover.check).toBeGreaterThanOrEqual(2);
    expect(hover.opacity).toBeLessThan(selected.opacity);
  });
  it("keeps the theme's plain tint on a dark body that shows it already (nothing is covered up)", () => {
    const t = chooseTint(SELECTION_DARK, BASE_SELECTION, "#3d4c5a", 0, TINT_RULES.selection);
    expect(t).toMatchObject({ color: SELECTION_DARK, opacity: BASE_SELECTION });
  });
  it("never goes beyond the cap of its kind, and keeps it low on a dark body", () => {
    for (const body of ["#ffffff", "#808080", "#000000", "#f5e4ae", "#1c1c1c"]) {
      expect(chooseTint(SELECTION_LIGHT, BASE_SELECTION, body, 0, TINT_RULES.selection).opacity).toBeLessThanOrEqual(TINT_RULES.selection.cap);
      expect(chooseTint(HOVER_LIGHT, BASE_HOVER, body, 0, TINT_RULES.hover).opacity).toBeLessThanOrEqual(TINT_RULES.hover.cap);
    }
    // A body so dark that the plain tint hardly shows gets a stronger one, but at most DARK_CAP, so the body stays itself.
    const nearBlack = chooseTint("#2a2a2a", BASE_SELECTION, "#000000", 0, TINT_RULES.selection);
    expect(nearBlack.opacity).toBeGreaterThan(BASE_SELECTION);
    expect(nearBlack.opacity).toBeLessThanOrEqual(0.45);
  });
  it("sees a metal brighter than its colour, so a bright metal gets a strong tint", () => {
    expect(contrastRatio(seenColour("#f5e4ae", 1), "#000000")).toBeGreaterThan(contrastRatio(seenColour("#f5e4ae", 0), "#000000"));
    expect(made(SELECTION_LIGHT, BASE_SELECTION, "#f5f6f6", 1, "selection").check).toBeGreaterThanOrEqual(3);
  });
  it("judges a colour that is already seen as it is, without lighting it (a preview over the view colour)", () => {
    const seen = "#f4f1e8";
    const t = chooseTint(HOVER_LIGHT, BASE_HOVER, seen, 0, TINT_RULES.hover, true);
    expect(contrastRatio(blendOver(seen, t.color, t.opacity), seen)).toBeGreaterThanOrEqual(1.5);
    expect(t.opacity).toBeLessThanOrEqual(TINT_RULES.hover.cap);
  });
});
