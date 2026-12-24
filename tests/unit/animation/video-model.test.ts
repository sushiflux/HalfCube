// What the window "Video ausgeben" works out: the choices that are possible, the estimate and the progress with the time that is left.
import { describe, expect, it } from "vitest";
import type { Animation, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { EncoderKind } from "../../../app/src/video/encoder.ts";
import { boxShadowsOf } from "../../../app/src/screens/main/animation/text-painter.ts";
import { contentOf, DEFAULT_VIDEO_CHOICE, estimatedBytes, formatOf, fpsPossible, roundedTime, VIDEO_SIZE_IDS, VideoPace } from "../../../app/src/screens/main/animation/video-model.ts";
import { animationOf } from "./scene.ts";

const moving = (id: string, duration = 1000): Animation => animationOf([{ kind: "turntable", by: 90, duration }], { id });
const docOf = (...animations: Animation[]): Pick<HalfCubeDocument, "animations"> => ({ animations });

describe("size and rate", () => {
  it("60 per second are kept while the largest size is chosen, and count again afterwards", () => {
    expect(VIDEO_SIZE_IDS).toEqual(["1280x720", "1920x1080", "3840x2160"]);
    expect(VIDEO_SIZE_IDS.map((s) => fpsPossible(s, 60))).toEqual([true, true, false]);
    const choice = { ...DEFAULT_VIDEO_CHOICE, fps: 60 as const };
    expect(formatOf(choice)).toEqual({ width: 1920, height: 1080, fps: 60 });
    expect(formatOf({ ...choice, size: "3840x2160" })).toEqual({ width: 3840, height: 2160, fps: 30 });
  });
});

describe("what is shown", () => {
  it("the shown animation, or all with a movement in their order", () => {
    const doc = docOf(moving("a"), { ...moving("b"), moves: [] }, moving("c", 2000));
    expect(contentOf(doc, "c", "this")).toMatchObject({ content: "this", animations: ["c"], thisPossible: true, allPossible: true });
    const all = contentOf(doc, "c", "all");
    expect(all).toMatchObject({ content: "all", animations: ["a", "c"] });
    expect(all.frames(30)).toBe(31 + 61);
  });

  it("only one with a movement: there is no choice, whatever was wanted", () => {
    expect(contentOf(docOf(moving("a")), "a", "all")).toMatchObject({ content: "this", animations: ["a"], allPossible: false });
    expect(contentOf(docOf(moving("a"), { ...moving("b"), moves: [] }), "b", "this")).toMatchObject({ content: "all", animations: ["a"], thisPossible: false });
  });

  it("nothing moves: nothing to show", () => {
    expect(contentOf(docOf({ ...moving("b"), moves: [] }), "b", "this").animations).toEqual([]);
    expect(contentOf({}, null, "all").animations).toEqual([]);
  });

  it("the estimate grows with length and size", () => {
    const [short, long] = [contentOf(docOf(moving("a")), "a", "this"), contentOf(docOf(moving("a", 10_000)), "a", "this")];
    expect(estimatedBytes(DEFAULT_VIDEO_CHOICE, long)).toBeGreaterThan(estimatedBytes(DEFAULT_VIDEO_CHOICE, short));
    expect(estimatedBytes({ ...DEFAULT_VIDEO_CHOICE, size: "3840x2160" }, short)).toBeGreaterThan(estimatedBytes(DEFAULT_VIDEO_CHOICE, short));
  });
});

describe("progress", () => {
  const at = (done: number, encoder: EncoderKind = "hardware") => ({ done, total: 200, encoder });

  it("says nothing about the time at first, then what the pace so far gives", () => {
    const pace = new VideoPace();
    expect(pace.next(at(1), 5000)).toEqual({ percent: 0, remaining: null, again: false });
    expect(pace.next(at(10), 6000).remaining).toBeNull();
    // 50 pictures in 5 s, 149 to go.
    expect(pace.next(at(51), 10_000)).toEqual({ percent: 25, remaining: { unit: "s", count: 15 }, again: false });
    expect(pace.next(at(199), 25_000)).toMatchObject({ percent: 99 });
    expect(pace.next(at(200), 25_100)).toMatchObject({ percent: 100 });
  });

  it("begins anew when the encoder of the graphics card failed, and says so until the end", () => {
    const pace = new VideoPace();
    pace.next(at(1), 0);
    pace.next(at(100), 10_000);
    expect(pace.next(at(1, "software"), 11_000)).toEqual({ percent: 0, remaining: null, again: true });
    expect(pace.next(at(101, "software"), 31_000)).toEqual({ percent: 50, remaining: { unit: "s", count: 20 }, again: true });
  });

  it("rounds so that it stands still for a while", () => {
    expect([0.2, 3.1, 10, 10.1, 47, 89, 90, 200].map((s) => Object.values(roundedTime(s)).join(" "))).toEqual(["s 1", "s 4", "s 10", "s 15", "s 50", "s 90", "min 2", "min 3"]);
  });
});

describe("the shadows of the text card", () => {
  it("are read out of the computed style, without inner and empty ones", () => {
    expect(boxShadowsOf("rgba(16, 24, 40, 0.06) 0px 1px 2px 0px, rgb(0, 0, 0) 0px 12px 24px -8px")).toEqual([
      { color: "rgba(16, 24, 40, 0.06)", x: 0, y: 1, blur: 2, spread: 0 },
      { color: "rgb(0, 0, 0)", x: 0, y: 12, blur: 24, spread: -8 },
    ]);
    expect(boxShadowsOf("rgba(0, 0, 0, 0) 0px 0px 0px 0px, rgb(1, 2, 3) 0px 1px 0px 0px inset, oklab(0.5 0 0 / 0.2) -1px 2.5px 3px 0px")).toEqual([{ color: "oklab(0.5 0 0 / 0.2)", x: -1, y: 2.5, blur: 3, spread: 0 }]);
    expect(boxShadowsOf("none")).toEqual([]);
  });
});
