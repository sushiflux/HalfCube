// The section "Einzeln einstellen" of the "Grafik" tab: closed at first, open at the level "Benutzerdefiniert" or after the user opened it,
// and remembered while the program runs.
import { afterEach, describe, expect, it } from "vitest";
import { graphicsQualitySettings, individualOptionsMemory, individualOptionsOpen } from "../../../app/src/prefs/graphics-settings.ts";

afterEach(() => individualOptionsMemory.set(false));

describe("individualOptionsOpen", () => {
  it("is closed for every level but the custom one, unless the user opened it", () => {
    expect(graphicsQualitySettings.map((level) => individualOptionsOpen(level, false))).toEqual(graphicsQualitySettings.map((level) => level === "custom"));
    expect(graphicsQualitySettings.map((level) => individualOptionsOpen(level, true))).toEqual(graphicsQualitySettings.map(() => true));
  });
});

describe("individualOptionsMemory", () => {
  it("starts closed and keeps what the user chose", () => {
    expect(individualOptionsMemory.get()).toBe(false);
    individualOptionsMemory.set(true);
    expect(individualOptionsMemory.get()).toBe(true);
    individualOptionsMemory.set(false);
    expect(individualOptionsMemory.get()).toBe(false);
  });
});
