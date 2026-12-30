// The pixels the encoder is given: worked out by the program, so that a video has the right colours whatever the encoder would make of a picture itself.
import { describe, expect, it } from "vitest";
import { i420Of } from "../../../app/src/video/video-picture.ts";

describe("the pixels of a video picture", () => {
  /** A picture of 4 x 2 pixels: its left and its right half. */
  const halves = (left: number[], right: number[]) => i420Of(new Uint8Array([left, left, right, right, left, left, right, right].flatMap((c) => [...c, 255])), 4, 2);

  it.each<[string, number[], number[]]>([
    ["black", [0, 0, 0], [16, 128, 128]],
    ["white", [255, 255, 255], [235, 128, 128]],
    ["grey", [128, 128, 128], [126, 128, 128]],
    ["red", [255, 0, 0], [63, 102, 240]],
    ["green", [0, 255, 0], [173, 42, 26]],
    ["blue", [0, 0, 255], [32, 240, 118]],
  ])("%s is what BT.709 says", (_, colour, [y, u, v]) => {
    expect([...halves(colour, [0, 0, 0])]).toEqual([y, y, 16, 16, y, y, 16, 16, u, 128, v, 128]);
  });

  it("four pixels share one colour, and other sizes are refused", () => {
    const mixed = i420Of(new Uint8Array([[255, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255]].flat()), 2, 2);
    expect([...mixed]).toEqual([63, 16, 16, 16, 122, 156]);
    expect(() => i420Of(new Uint8Array(12), 3, 1)).toThrow(RangeError);
    expect(() => i420Of(new Uint8Array(15), 2, 2)).toThrow(RangeError);
  });
});
