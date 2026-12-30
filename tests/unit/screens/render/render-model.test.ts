// The rules of the render workspace: where the frame lies, that a rest time is only said once it is measured, the sliders and the lens.
import { describe, expect, it } from "vitest";
import { DEFAULT_RENDER_SETUP, RENDER_ASPECTS } from "../../../../app/src/document/render-setup.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../../app/src/i18n/core.ts";
import { boxOfRatio, FOCAL_LENGTH, frameBox, LENSES, lensOf, LIGHT_RESET, LIGHT_SLIDERS, lightChanged, lightText, needsPerspective, percentOf, photoBrightnessText, progressText, ratioOf, ratioText, timeText, valueAt, valueOfKey } from "../../../../app/src/screens/main/render/render-model.ts";

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);

describe("the frame", () => {
  it("lies in the middle, keeps its shape and leaves room for the badge and the bar", () => {
    for (const view of [{ width: 896, height: 642 }, { width: 445, height: 442 }, { width: 2200, height: 900 }]) {
      for (const aspect of RENDER_ASPECTS) {
        const box = frameBox(view, aspect);
        expect(box.width / box.height).toBeCloseTo(ratioOf(aspect), 6);
        expect(box.left).toBeGreaterThan(23.999);
        expect(box.top).toBeGreaterThan(65.999);
        expect(box.left * 2 + box.width).toBeCloseTo(view.width, 6);
        expect(box.top * 2 + box.height).toBeCloseTo(view.height, 6);
        // The picture takes its place exactly.
        expect(boxOfRatio(view, ratioOf(aspect))).toEqual(box);
      }
    }
    expect(ratioText("wide")).toBe("16 : 9");
  });
});

describe("the time", () => {
  it("says the rest only when there is something to say", () => {
    expect(progressText(de, "rendering", null)).toBe("Restzeit folgt");
    expect(progressText(de, "rendering", 30_000)).toBe("noch etwa 30 s");
    expect(progressText(de, "stopping", 30_000)).toBe("Wird abgebrochen");
  });

  it("seconds, minutes and hours", () => {
    expect([100, 4_000, 43_000, 60_000, 150_000, 3_900_000].map((ms) => timeText(de, ms))).toEqual(["1 s", "4 s", "45 s", "1 min", "3 min", "1 h 5 min"]);
  });

  it("100 % is only the finished picture", () => {
    expect(percentOf("preparing", { part: 0.5 })).toBe(0);
    expect(percentOf("rendering", { part: 1 })).toBe(99);
    expect(percentOf("finishing", { part: 1 })).toBe(99);
  });
});

describe("the sliders", () => {
  it("whole steps, a middle that is easy to hit, and never outside", () => {
    const direction = LIGHT_SLIDERS.find((s) => s.key === "direction")!;
    expect(valueAt(direction, 0.51)).toBe(0);
    expect(valueAt(direction, 2)).toBe(180);
    expect(valueAt(direction, -1)).toBe(-180);
    expect(valueAt(direction, 0.8) % 5).toBe(0);
    expect(valueOfKey(direction, "ArrowRight", 180)).toBe(180);
    expect(valueOfKey(direction, "PageDown", 0)).toBe(-25);
    expect(valueOfKey(direction, "a", 0)).toBeNull();
  });

  it("words instead of numbers for the shadow and the colour", () => {
    expect(lightText(de, "de", "direction", -45)).toBe("−45°");
    expect(lightText(de, "de", "brightness", 0)).toMatch(/^0\s%$/);
    expect(lightText(de, "de", "brightness", 20)).toMatch(/^\+20\s%$/);
    expect([0, 50, 100].map((v) => lightText(de, "de", "shadow", v))).toEqual(["hart", "mittel", "weich"]);
    expect([-100, 0, 100].map((v) => lightText(de, "de", "warmth", v))).toEqual(["kühl", "neutral", "warm"]);
  });

  it("with a picture of the user the brightness is a factor on its light", () => {
    expect([-100, -50, 0, 50, 100].map((v) => photoBrightnessText("de", v))).toEqual(["× 0,031", "× 0,42", "× 1", "× 2,4", "× 32"]);
  });

  it("reset leads to a light that counts as unchanged", () => {
    expect(lightChanged(DEFAULT_RENDER_SETUP)).toBe(false);
    expect(lightChanged({ ...DEFAULT_RENDER_SETUP, mood: "dark" })).toBe(false);
    expect(lightChanged({ ...DEFAULT_RENDER_SETUP, warmth: 5 })).toBe(true);
    expect(lightChanged({ ...DEFAULT_RENDER_SETUP, mirror: true })).toBe(true);
    expect(lightChanged({ ...DEFAULT_RENDER_SETUP, ...LIGHT_RESET })).toBe(false);
    // With a picture of the user as light, what has no effect is no change of the light.
    const surroundings = { name: "Hof", checksum: "a".repeat(64), width: 512, height: 256, bytes: 1 };
    expect(lightChanged({ ...DEFAULT_RENDER_SETUP, surroundings, warmth: 5, shadow: 90, mirror: true })).toBe(false);
    for (const patch of [{ direction: 5 }, { brightness: 5 }, { transparent: true }]) expect(lightChanged({ ...DEFAULT_RENDER_SETUP, surroundings, ...patch })).toBe(true);
  });

  it("a lens or a blur needs a perspective view", () => {
    expect(needsPerspective(DEFAULT_RENDER_SETUP)).toBe(false);
    expect(needsPerspective({ blur: 0, focalLength: 24 })).toBe(true);
    expect(needsPerspective({ blur: 5 })).toBe(true);
  });

  it("every lens is found again by its focal length", () => {
    for (const lens of LENSES) expect(lensOf(FOCAL_LENGTH[lens] ?? undefined)).toBe(lens);
  });
});
