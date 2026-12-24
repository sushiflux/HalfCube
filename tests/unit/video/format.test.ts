import { describe, expect, it } from "vitest";
import { estimateVideoBytes, frameTimestampUs, videoBitrate, videoCodec, videoFormatProblem, VIDEO_FPS, VIDEO_SIZES } from "../../../app/src/video/format.ts";

describe("video format", () => {
  it("offers every size with 30 and 60 pictures, but 4K only with 30", () => {
    const offered = VIDEO_SIZES.flatMap((s) => VIDEO_FPS.filter((fps) => videoFormatProblem({ ...s, fps }) === null).map((fps) => `${s.height}p${fps}`));
    expect(offered).toEqual(["720p30", "720p60", "1080p30", "1080p60", "2160p30"]);
    expect(videoFormatProblem({ width: 3840, height: 2160, fps: 60 })).toBe("fps");
    expect(videoFormatProblem({ width: 1920, height: 1080, fps: 25 })).toBe("fps");
    expect(videoFormatProblem({ width: 1000, height: 1000, fps: 30 })).toBe("size");
  });

  it("names High profile with the level of the format", () => {
    const codec = (width: number, height: number, fps: 30 | 60) => videoCodec({ width, height, fps });
    expect(codec(1280, 720, 30)).toBe("avc1.64001f");
    expect(codec(1280, 720, 60)).toBe("avc1.640020");
    expect(codec(1920, 1080, 30)).toBe("avc1.640028");
    expect(codec(1920, 1080, 60)).toBe("avc1.64002a");
    expect(codec(3840, 2160, 30)).toBe("avc1.640033");
    expect(() => codec(3840, 2160, 60)).toThrow(RangeError);
  });

  it("has 0.12 bits per pixel and picture", () => {
    expect(videoBitrate({ width: 1920, height: 1080, fps: 30 })).toBe(7_464_960);
    expect(videoBitrate({ width: 3840, height: 2160, fps: 30 })).toBe(29_859_840);
    // A minute of 1080p30 is about 56 MB.
    expect(estimateVideoBytes({ width: 1920, height: 1080, fps: 30 }, 1800)).toBe(55_987_200);
  });

  it("gives whole microseconds without drift", () => {
    expect([0, 1, 2, 3].map((i) => frameTimestampUs(i, 30))).toEqual([0, 33_333, 66_667, 100_000]);
    expect(frameTimestampUs(36_000, 60)).toBe(600_000_000);
  });
});
