// The light of a picture as the 3D view shows it: it follows the mood and the sliders, and the background has the colour of the picture.
import { describe, expect, it } from "vitest";
import { DEFAULT_RENDER_SETUP, RENDER_MOODS } from "../../../app/src/document/render-setup.ts";
import { fovOfFocalLength, shareOfPose } from "../../../app/src/render/camera.ts";
import { photoStrengthOf, surroundingsLightOf } from "../../../app/src/render/light.ts";
import { cssOf, toned, viewFovOf, viewLight } from "../../../app/src/render/view-light.ts";

const setup = (over: object = {}) => ({ ...DEFAULT_RENDER_SETUP, ...over });
const sum = (c: readonly number[]) => c.reduce((a, b) => a + b, 0);
const bright = (hex: string) => sum([1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)));

describe("the light in the view", () => {
  it("every mood gives finite light, a lamp from above the ground and a background", () => {
    for (const mood of RENDER_MOODS) {
      const look = viewLight(setup({ mood }));
      for (const v of [...look.sky, ...look.skyGround, ...look.lamp.light, ...look.lamp.direction, look.surroundings, look.exposure]) expect([mood, Number.isFinite(v)]).toEqual([mood, true]);
      expect(Math.hypot(...look.lamp.direction)).toBeCloseTo(1, 6);
      expect(look.lamp.direction[2]).toBeGreaterThan(0);
      expect(look.background).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(bright(viewLight(setup({ mood: "dark" })).background!)).toBeLessThan(bright(viewLight(setup()).background!) / 4);
  });

  it("the direction turns the lamp around the model and leaves its height", () => {
    const a = viewLight(setup()).lamp.direction, b = viewLight(setup({ direction: 180 })).lamp.direction;
    expect(b[0]).toBeCloseTo(-a[0], 6);
    expect(b[1]).toBeCloseTo(-a[1], 6);
    expect(b[2]).toBeCloseTo(a[2], 6);
  });

  it("brighter is brighter, warmer has more red than blue, and without a background there is none", () => {
    const power = (over: object) => {
      const { lamp, exposure } = viewLight(setup(over));
      return sum(lamp.light) * exposure;
    };
    expect(power({ brightness: 50 })).toBeGreaterThan(power({}));
    expect(power({ brightness: -50 })).toBeLessThan(power({}));
    const share = (warmth: number) => {
      const [r, , b] = viewLight(setup({ warmth })).lamp.light;
      return r / b;
    };
    expect(share(100)).toBeGreaterThan(share(0));
    expect(share(-100)).toBeLessThan(share(0));
    expect(viewLight(setup({ transparent: true })).background).toBeNull();
  });

  it("a picture of the user takes the place of the mood, turned like its lamps; until it is there the mood gives the light", () => {
    const surroundings = { name: "Hof", checksum: "a".repeat(64), width: 64, height: 32, bytes: 9 }, pixels = { width: 64, height: 32, data: new Uint16Array(64 * 32 * 4) };
    const own = setup({ mood: "evening", direction: 90, brightness: 0, surroundings });
    expect(viewLight(own)).toEqual(viewLight(setup({ mood: "evening", direction: 90, brightness: 0 })));
    expect(viewLight(own, null)).toEqual(viewLight(own));
    const lit = viewLight(own, pixels);
    expect(lit).toMatchObject({ sky: [0, 0, 0], lamp: { light: [0, 0, 0] }, exposure: 1, photo: { width: 64, height: 32, data: pixels.data, strength: 1, shown: true } });
    expect(lit.photo!.rotation).toBeCloseTo(Math.PI / 2, 9);
    for (const brightness of [-100, -35, 50, 100]) expect(viewLight({ ...own, brightness }, pixels).photo!.strength).toBe(surroundingsLightOf({ ...own, brightness })!.strength);
    expect(viewLight({ ...own, transparent: true }, pixels)).toMatchObject({ background: null, photo: { shown: false } });
    expect(viewLight(setup({}), pixels)).not.toHaveProperty("photo");
  });

  it("the brightness of a photograph reaches from 1/32 to 32, always upwards and as fine around the middle as with a mood", () => {
    const at = (brightness: number): number => photoStrengthOf({ brightness });
    expect([at(-100), at(0), at(100)]).toEqual([expect.closeTo(1 / 32, 12), 1, expect.closeTo(32, 9)]);
    for (let b = -99; b <= 100; b++) expect(at(b)).toBeGreaterThan(at(b - 1));
    // The next place of the slider is 5 further: 6 % brighter, as with a mood.
    expect(at(5) / 2 ** (5 / 60)).toBeCloseTo(1, 3);
    expect(at(-5) * at(5)).toBeCloseTo(1, 12);
  });

  it("the tone curve never leaves white, and colours are written as the page reads them", () => {
    for (const v of [0, 0.1, 0.5, 0.9, 2, 50]) for (const c of toned([v, v, v])) expect(c >= -1e-9 && c <= 1).toBe(true);
    expect(cssOf([0, 1, 9])).toBe("#00ffff");
    expect(cssOf([0.21586, 0.21586, 0.21586])).toBe("#808080");
  });
});

describe("the lens", () => {
  it("the frame in the view and the picture see the same angle, whatever share of the view the frame takes", () => {
    expect(viewFovOf({}, 0.7)).toBeNull();
    for (const share of [0.5, 0.75, 1]) {
      const view = viewFovOf({ focalLength: 24 }, share)!;
      const pose = { target: [0, 0, 0], eye: [0, -300, 0], up: [0, 0, 1], projection: "perspective", orthoHeight: 100 } as const;
      expect(shareOfPose(pose as never, share, view).viewFovY).toBeCloseTo(fovOfFocalLength(24), 9);
    }
  });
});
