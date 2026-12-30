// A picture on the paper: from a file or from the rendered pictures of the project, within the limits of a sheet, and what a rendered one says about itself.
import { describe, expect, it } from "vitest";
import { LEAST_PICTURE_WIDTH, newPicture, pictureBox, pictureFits, pictureMarks, pictureWidth, renderedDay } from "../../../../app/src/drawing/by-hand/picture.ts";
import type { SurfacePicture } from "../../../../app/src/document/types.ts";
import { MAX_DRAWING_LOGO_BYTES, MAX_DRAWING_LOGO_PIXELS } from "../../../../app/src/engine/generated/protocol.ts";
import { prepareLogo } from "../../../../app/src/screens/main/drawing/output/logo-file.ts";
import { textBoxOf } from "../../../../app/src/drawing/clear.ts";
import type { SceneText } from "../../../../app/src/drawing/types.ts";
import { measure } from "../sheet-helpers.ts";
import { png } from "./png.ts";

const frame = { x: 20, y: 10, width: 390, height: 277 };
const picture = (width: number, height: number, bytes = 1000): SurfacePicture => ({ checksum: "ab".repeat(32), type: "png", width, height, bytes });

describe("the limits", () => {
  it("are those of a logo, on both sides", () => {
    expect(pictureFits(picture(MAX_DRAWING_LOGO_PIXELS, 10, MAX_DRAWING_LOGO_BYTES))).toBe(true);
    expect(pictureFits(picture(MAX_DRAWING_LOGO_PIXELS + 1, 10))).toBe(false);
    expect(pictureFits(picture(10, MAX_DRAWING_LOGO_PIXELS + 1))).toBe(false);
    expect(pictureFits(picture(10, 10, MAX_DRAWING_LOGO_BYTES + 1))).toBe(false);
    expect(newPicture(picture(8000, 4000), frame)).toBeNull();
  });
});

describe("a new picture", () => {
  it("lies in the middle of the frame and takes a third of it at most", () => {
    const made = newPicture(picture(4000, 2000), frame)!;
    expect(made.width).toBe(130);
    expect(pictureBox(made)).toEqual({ x: 150, y: 116, width: 130, height: 65 });
    expect(made.made).toBeUndefined();
    // A tall one is held by the height.
    expect(pictureBox(newPicture(picture(1000, 3000), frame)!).height).toBeCloseTo(92.33, 1);
  });

  it("does not blow up a small file and stays inside the frame where it was dropped", () => {
    expect(newPicture(picture(300, 150), frame)!.width).toBe(50.8);
    const corner = pictureBox(newPicture(picture(4000, 2000), frame, { middle: { x: 500, y: -20 } })!);
    expect([corner.x, corner.y]).toEqual([280, 10]);
  });

  it("keeps a width that can be grabbed and fits on a sheet", () => {
    expect(pictureWidth(picture(100, 100), 1)).toBe(LEAST_PICTURE_WIDTH);
    expect(pictureWidth(picture(100, 100), 99999)).toBe(2000);
    expect(pictureWidth(picture(100, 400), 99999)).toBe(500);
  });
});

describe("a rendered picture", () => {
  it("tells the day it was finished", () => {
    expect(renderedDay(new Date(2026, 11, 3, 12).toISOString())).toBe("2026-12-03");
    expect(renderedDay("not a time")).toBeNull();
  });

  it("says under itself that day, on paper too", () => {
    const made = newPicture(picture(1200, 600), frame, { made: "2026-12-03" })!;
    const owner = { kind: "frame" } as const;
    const marks = pictureMarks(owner, made, (day) => `rendered ${day}`, frame, measure);
    expect(marks.map((m) => m.kind)).toEqual(["image", "text"]);
    expect(marks[1]).toMatchObject({ text: "rendered 2026-12-03" });
    expect(marks.some((m) => m.screenOnly)).toBe(false);
    // The words are wider than a narrow picture, and stay inside the frame in every corner.
    for (const [x, y] of [[0, 0], [500, 0], [0, 500], [500, 500]] as const) {
      const narrow = { ...newPicture(picture(100, 100), frame, { made: "2026-12-03", middle: { x, y } })!, width: 10 };
      const at = { x: x ? 400 : 20, y: y ? 277 : 10 };
      const box = textBoxOf(pictureMarks(owner, { ...narrow, at }, (day) => `Picture of ${day}, does not follow the model`, frame, measure)[1] as SceneText, measure);
      expect(box.x > frame.x && box.y > frame.y && box.x + box.width < frame.x + frame.width && box.y + box.height < frame.y + frame.height).toBe(true);
      expect(box.y + box.height <= at.y || box.y >= at.y + 10).toBe(true);
    }
    expect(pictureMarks(owner, newPicture(picture(1200, 600), frame)!, () => "x", frame, measure)).toHaveLength(1);
  });

  it("is shrunk the way a logo is before it goes on a sheet", async () => {
    // The largest picture the program renders.
    const rendered = png(8192, 4608);
    const prepared = await prepareLogo(rendered, async (_file, _type, width, height) => png(width, height));
    if (!prepared.ok) throw new Error(prepared.reason);
    expect(newPicture(picture(prepared.width, prepared.height, prepared.bytes.byteLength), frame)).not.toBeNull();
    expect(Math.max(prepared.width, prepared.height)).toBe(MAX_DRAWING_LOGO_PIXELS);
  });
});
