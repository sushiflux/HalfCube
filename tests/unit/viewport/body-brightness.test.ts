// The brightness of lit bodies: with the light strengths and the exposure of the themes, a colour picked for a body comes out close to
// itself on a face that faces the light, white is clearly white without burning out, the faces of a white body stay apart, saturated colours
// keep their hue and dark colours stay dark. The lit levels are what the program measured on a box (tests/e2e/specs/viewport-body-colour.spec.ts):
// the share of its colour that a face gets from the sky and the key light before the exposure, for the top face and the two faces below it.
import { describe, expect, it } from "vitest";
import { getTheme, themeKeys } from "../../../app/src/theme/themes.ts";
import { SKY_DIRECTION, TONE_KNEE, toneCurve } from "../../../app/src/viewport/graphics.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

const modes = ["light", "dark"] as const;
/** The lit share of the colour (linear light, before the exposure): top face, a face that faces the camera, a face turned away from the light. */
const LIT_TOP = 0.77;
const LIT_FRONT = 0.61;
const LIT_SIDE = 0.44;

const encode = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const decode = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
/** What the view shows for a body of the sRGB colour `rgb` on a face lit at `level`, as 0 .. 255 values. */
function shown(rgb: Vec3, level: number, exposure: number): Vec3 {
  const out = toneCurve([decode(rgb[0]) * level, decode(rgb[1]) * level, decode(rgb[2]) * level], exposure);
  return [encode(out[0]), encode(out[1]), encode(out[2])];
}
function hue([r, g, b]: Vec3): number {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

describe("the brightness of lit bodies", () => {
  for (const key of themeKeys) {
    for (const mode of modes) {
      const exposure = getTheme(key).viewport.lighting[mode].exposure;
      const where = `${key} ${mode}`;

      it(`${where}: white is clearly white on the top face and does not burn out`, () => {
        const top = shown([255, 255, 255], LIT_TOP, exposure);
        for (const c of top) {
          expect(c).toBeGreaterThanOrEqual(235);
          expect(c).toBeLessThanOrEqual(245);
        }
        // Even a face lit twice as strongly stays below 255: the curve rolls the highlight off instead of clipping it.
        expect(shown([255, 255, 255], 2 * LIT_TOP, exposure)[0]).toBeLessThan(254);
      });

      it(`${where}: a mid grey comes out close to the grey that was picked`, () => {
        expect(Math.abs(shown([128, 128, 128], LIT_TOP, exposure)[0] - 128)).toBeLessThanOrEqual(4);
      });

      it(`${where}: the three faces of a white body stay apart, the brighter face always brighter`, () => {
        const [top, front, side] = [LIT_TOP, LIT_FRONT, LIT_SIDE].map((l) => shown([255, 255, 255], l, exposure)[0]);
        expect(top! - front!).toBeGreaterThanOrEqual(8);
        expect(front! - side!).toBeGreaterThanOrEqual(8);
      });

      it(`${where}: saturated colours keep their hue and their strength, and dark colours stay dark`, () => {
        for (const rgb of [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [255, 128, 0], [0, 200, 220]] as Vec3[]) {
          const out = shown(rgb, LIT_TOP, exposure);
          expect(Math.abs(hue(out) - hue(rgb))).toBeLessThanOrEqual(2);
          expect(Math.max(...out)).toBeGreaterThanOrEqual(215);
          expect(Math.max(...out)).toBeLessThanOrEqual(246);
        }
        expect(shown([0, 0, 0], LIT_TOP, exposure)).toEqual([0, 0, 0]);
        // A dark colour below the knee of the curve is only scaled: it is not brighter than the colour that was picked.
        const dark: Vec3 = [32, 40, 48];
        const out = shown(dark, LIT_TOP, exposure);
        for (let i = 0; i < 3; i++) expect(out[i]! - dark[i]!).toBeLessThanOrEqual(6);
        expect(Math.max(...out)).toBeLessThan(encode(TONE_KNEE));
      });
    }
  }

  it("the sky shines from above: the world is Z up", () => {
    expect(SKY_DIRECTION).toEqual([0, 0, 1]);
    expect(Math.hypot(...SKY_DIRECTION)).toBe(1);
  });

  it("the exposure and the strengths of light and dark mode are the same, so a colour looks the same in both", () => {
    for (const key of themeKeys) {
      const { light, dark } = getTheme(key).viewport.lighting;
      expect({ ...light, shadowOpacity: 0, shadowTint: 0, reflectionBody: 0, reflectionGround: 0 }).toEqual({ ...dark, shadowOpacity: 0, shadowTint: 0, reflectionBody: 0, reflectionGround: 0 });
    }
  });
});
