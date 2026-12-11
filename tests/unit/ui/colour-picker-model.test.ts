// The arithmetic of the colour picker: hex <-> RGB <-> HSV (exact round trip over the whole 8-bit cube sampled, the corners and the greys, the limits of every part), the live reading of a
// typed hex text (a wrong character before the length, a leading # optional, capitals kept out of the stored colour) and of a typed number, and what a key or the pointer does to a slider.
import { describe, expect, it } from "vitest";
import {
  checkHex,
  checkNumber,
  hexToHsv,
  hexToRgb,
  hsvToHex,
  hsvToRgb,
  isHex,
  normaliseHex,
  rgbToHex,
  rgbToHsv,
  sliderKeyValue,
  sliderPointerValue,
  trackEnds,
} from "../../../app/src/ui/colour-picker/colour-model.ts";

describe("hex and RGB", () => {
  it("reads #rrggbb in either case and nothing else", () => {
    expect(hexToRgb("#e8741f")).toEqual([232, 116, 31]);
    expect(hexToRgb("#E8741F")).toEqual([232, 116, 31]);
    expect(hexToRgb("#000000")).toEqual([0, 0, 0]);
    expect(hexToRgb("#ffffff")).toEqual([255, 255, 255]);
    for (const bad of ["", "e8741f", "#e8741", "#e8741ff", "#gg0000", "#12345", " #123456", "#12 456"]) expect(hexToRgb(bad)).toBeNull();
    expect(isHex("#a1B2c3")).toBe(true);
    expect(isHex("#a1b2c")).toBe(false);
    expect(isHex(12)).toBe(false);
  });

  it("writes lowercase #rrggbb, rounds and holds the channels inside 0 to 255", () => {
    expect(rgbToHex(232, 116, 31)).toBe("#e8741f");
    expect(rgbToHex(0, 0, 0)).toBe("#000000");
    expect(rgbToHex(254.6, 0.4, 127.5)).toBe("#ff0080");
    expect(rgbToHex(-20, 300, 1000)).toBe("#00ffff");
    expect(normaliseHex("#E8741F")).toBe("#e8741f");
  });
});

describe("hue, saturation and value", () => {
  it("has the known values of the primary colours", () => {
    expect(rgbToHsv(255, 0, 0)).toEqual([0, 1, 1]);
    expect(rgbToHsv(0, 255, 0)).toEqual([120, 1, 1]);
    expect(rgbToHsv(0, 0, 255)).toEqual([240, 1, 1]);
    expect(rgbToHsv(255, 255, 0)).toEqual([60, 1, 1]);
    expect(rgbToHsv(0, 255, 255)).toEqual([180, 1, 1]);
    expect(rgbToHsv(255, 0, 255)).toEqual([300, 1, 1]);
  });

  it("gives a grey no saturation and no hue, and black no value", () => {
    expect(rgbToHsv(128, 128, 128)).toEqual([0, 0, 128 / 255]);
    expect(rgbToHsv(255, 255, 255)).toEqual([0, 0, 1]);
    expect(rgbToHsv(0, 0, 0)).toEqual([0, 0, 0]);
  });

  it("makes the same colour of hue 360 and hue 0 and holds every part inside its range", () => {
    expect(hsvToHex([360, 1, 1])).toBe(hsvToHex([0, 1, 1]));
    expect(hsvToHex([-40, 1, 1])).toBe(hsvToHex([0, 1, 1]));
    expect(hsvToHex([720, 1, 1])).toBe(hsvToHex([0, 1, 1]));
    expect(hsvToHex([120, 2, 1])).toBe("#00ff00");
    expect(hsvToHex([120, -1, 1])).toBe("#ffffff");
    expect(hsvToHex([120, 1, 2])).toBe("#00ff00");
    expect(hsvToHex([120, 1, -1])).toBe("#000000");
    expect(hsvToHex([0, 0, 0])).toBe("#000000");
    expect(hsvToHex([0, 0, 1])).toBe("#ffffff");
    const [r, g, b] = hsvToRgb(60, 0.5, 0.5);
    expect([r, g, b].every((v) => v >= 0 && v <= 255)).toBe(true);
  });

  it("returns every colour of a sampled 8-bit cube to the same hex (hex -> HSV -> hex)", () => {
    const steps = [0, 1, 2, 5, 17, 31, 64, 100, 127, 128, 129, 200, 233, 254, 255];
    let checked = 0;
    for (const r of steps) for (const g of steps) for (const b of steps) {
      const hex = rgbToHex(r, g, b);
      const hsv = hexToHsv(hex);
      expect(hsv).not.toBeNull();
      expect(hsvToHex(hsv!)).toBe(hex);
      checked++;
    }
    expect(checked).toBe(steps.length ** 3);
  });

  it("keeps the parts of a read colour inside 0 to 360 and 0 to 1", () => {
    for (const hex of ["#e8741f", "#1d4f8c", "#c9a24a", "#010203", "#fefefe", "#ff00ff"]) {
      const [h, s, v] = hexToHsv(hex)!;
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(360);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(hexToHsv("not a colour")).toBeNull();
  });

  it("gives the two ends of the track of each slider while the other parts stay", () => {
    expect(trackEnds("saturation", [0, 0.5, 1])).toEqual(["#ffffff", "#ff0000"]);
    expect(trackEnds("value", [120, 1, 0.5])).toEqual(["#000000", "#00ff00"]);
    // A grey base: saturation runs from the grey to the full colour of its hue (0, red) at its brightness.
    expect(trackEnds("saturation", [0, 0, 0.5])).toEqual(["#808080", "#800000"]);
  });
});

describe("a typed hex text", () => {
  it("is calm while it is empty (nothing typed, or only the #)", () => {
    expect(checkHex("")).toEqual({ state: "empty" });
    expect(checkHex("  ")).toEqual({ state: "empty" });
    expect(checkHex("#")).toEqual({ state: "empty" });
  });

  it("accepts six digits with or without the #, in either case, and gives the stored lowercase colour", () => {
    expect(checkHex("#E8741F")).toEqual({ state: "ok", hex: "#e8741f" });
    expect(checkHex("e8741f")).toEqual({ state: "ok", hex: "#e8741f" });
    expect(checkHex("  #00ff7A ")).toEqual({ state: "ok", hex: "#00ff7a" });
  });

  it("says how far an unfinished or too long text is", () => {
    expect(checkHex("#e8741")).toEqual({ state: "short", length: 5 });
    expect(checkHex("e")).toEqual({ state: "short", length: 1 });
    expect(checkHex("#e8741f0")).toEqual({ state: "long", length: 7 });
  });

  it("names a wrong character before the length, with its place", () => {
    expect(checkHex("#e8g41f")).toEqual({ state: "char", char: "g", index: 2 });
    expect(checkHex("#xyz")).toEqual({ state: "char", char: "x", index: 0 });
    expect(checkHex("#e8741f ")).toEqual({ state: "ok", hex: "#e8741f" });
    expect(checkHex("#e8 741f")).toEqual({ state: "char", char: " ", index: 2 });
    expect(checkHex("##e8741f")).toEqual({ state: "char", char: "#", index: 0 });
    expect(checkHex("#12345é")).toEqual({ state: "char", char: "é", index: 5 });
  });
});

describe("a typed number", () => {
  it("reads digits with a decimal comma or point, also one still waiting for its digits", () => {
    expect(checkNumber("25", 0, 360)).toEqual({ state: "ok", value: 25 });
    expect(checkNumber("12,5", 0, 100)).toEqual({ state: "ok", value: 12.5 });
    expect(checkNumber("12.5", 0, 100)).toEqual({ state: "ok", value: 12.5 });
    expect(checkNumber("12,", 0, 100)).toEqual({ state: "ok", value: 12 });
    expect(checkNumber("  7 ", 0, 100)).toEqual({ state: "ok", value: 7 });
  });

  it("is calm while empty and never reads a formula, a unit or an exponent", () => {
    expect(checkNumber("", 0, 100)).toEqual({ state: "empty" });
    for (const bad of ["abc", "1e3", "0x10", "12 %", "1,2,3", "--1", ",5", "5%", "1 000"]) expect(checkNumber(bad, 0, 100)).toEqual({ state: "notNumber" });
  });

  it("holds the limits: both ends are inside, one step beyond is out, a minus sign is read and out", () => {
    expect(checkNumber("0", 0, 360)).toEqual({ state: "ok", value: 0 });
    expect(checkNumber("360", 0, 360)).toEqual({ state: "ok", value: 360 });
    expect(checkNumber("361", 0, 360)).toEqual({ state: "range", value: 361 });
    expect(checkNumber("100", 0, 100)).toEqual({ state: "ok", value: 100 });
    expect(checkNumber("100,1", 0, 100)).toEqual({ state: "range", value: 100.1 });
    expect(checkNumber("-1", 0, 100)).toEqual({ state: "range", value: -1 });
  });

  it("takes only whole numbers when asked, a comma or point is then no number", () => {
    expect(checkNumber("90", 0, 100, true)).toEqual({ state: "ok", value: 90 });
    expect(checkNumber("90,5", 0, 100, true)).toEqual({ state: "notNumber" });
    expect(checkNumber("90.", 0, 100, true)).toEqual({ state: "notNumber" });
  });
});

describe("a slider", () => {
  it("is moved by the arrows by one step and by the Page keys by ten, and stays inside its range", () => {
    expect(sliderKeyValue("ArrowRight", 50, 0, 100, 1)).toBe(51);
    expect(sliderKeyValue("ArrowUp", 50, 0, 100, 1)).toBe(51);
    expect(sliderKeyValue("ArrowLeft", 50, 0, 100, 1)).toBe(49);
    expect(sliderKeyValue("ArrowDown", 50, 0, 100, 1)).toBe(49);
    expect(sliderKeyValue("PageUp", 50, 0, 100, 1)).toBe(60);
    expect(sliderKeyValue("PageDown", 50, 0, 100, 1)).toBe(40);
    expect(sliderKeyValue("ArrowRight", 100, 0, 100, 1)).toBe(100);
    expect(sliderKeyValue("ArrowLeft", 0, 0, 100, 1)).toBe(0);
    expect(sliderKeyValue("PageUp", 95, 0, 100, 1)).toBe(100);
    expect(sliderKeyValue("PageDown", 5, 0, 100, 1)).toBe(0);
    expect(sliderKeyValue("Home", 50, 0, 360, 1)).toBe(0);
    expect(sliderKeyValue("End", 50, 0, 360, 1)).toBe(360);
    expect(sliderKeyValue("a", 50, 0, 100, 1)).toBeNull();
    expect(sliderKeyValue("Tab", 50, 0, 100, 1)).toBeNull();
  });

  it("takes the value under the pointer, rounded to the step and held inside the range", () => {
    expect(sliderPointerValue(0, 0, 360, 1)).toBe(0);
    expect(sliderPointerValue(1, 0, 360, 1)).toBe(360);
    expect(sliderPointerValue(0.5, 0, 360, 1)).toBe(180);
    expect(sliderPointerValue(-0.3, 0, 100, 1)).toBe(0);
    expect(sliderPointerValue(1.7, 0, 100, 1)).toBe(100);
    expect(sliderPointerValue(0.123, 0, 100, 1)).toBe(12);
    expect(sliderPointerValue(0.123, 0, 100, 5)).toBe(10);
  });
});
