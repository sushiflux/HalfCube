// The strip of pictures keeps its size whatever a project file says about the shape of a picture.
import { describe, expect, it } from "vitest";
import { thumbSize, tileWidth } from "../../../app/src/screens/main/render/tile-size.ts";

describe("the tile of a picture", () => {
  it("has the shape of the picture", () => {
    expect([tileWidth({ width: 1920, height: 1080 }), tileWidth({ width: 1000, height: 1000 }), tileWidth({ width: 800, height: 1000 })]).toEqual([121, 68, 54]);
    expect(thumbSize({ width: 1920, height: 1080 })).toEqual({ resizeHeight: 136, resizeWidth: 242 });
  });

  it("stays small for a picture of one row or one column", () => {
    expect([tileWidth({ width: 8192, height: 1 }), tileWidth({ width: 1, height: 8192 })]).toEqual([272, 54]);
    expect([thumbSize({ width: 8192, height: 1 }).resizeWidth, thumbSize({ width: 1, height: 8192 }).resizeWidth]).toEqual([544, 1]);
  });
});
