// The colour tags in the sequence parameter set. The units are built with the bit writer of the test (helpers.ts).
import { describe, expect, it } from "vitest";
import { H264Error, tagAvcConfiguration, tagPicture, tagSpsBt709 } from "../../../app/src/video/h264.ts";
import { avcC, BT709, hex, sps, toHex, type SpsOptions } from "./helpers.ts";

describe("tagSpsBt709", () => {
  const variants: [string, SpsOptions, SpsOptions["signal"]][] = [
    ["another transfer tag", { signal: { fullRange: 0, colour: [1, 13, 1] } }, { fullRange: 0, colour: [1, 13, 1] }],
    ["no video signal block", { signal: null }, null],
    ["a block without colour description", { signal: { fullRange: 0, colour: null } }, { fullRange: 0, colour: null }],
    ["tags that are already right", { signal: BT709 }, BT709],
    ["timing and aspect ratio around it", { signal: null, timing: true }, null],
    ["a scaling matrix before it", { signal: null, scaling: true }, null],
    ["a profile without the High fields", { signal: null, profile: 77 }, null],
  ];

  it.each(variants)("sets BT.709 limited with %s and keeps every other bit", (_name, options, before) => {
    const result = tagSpsBt709(sps(options));
    expect(toHex(result.unit)).toBe(toHex(sps({ ...options, signal: BT709 })));
    expect(result.before.matrix).toBe(before?.colour?.[2] ?? null);
    expect(result.before.transfer).toBe(before?.colour?.[1] ?? null);
    expect(result.before.fullRange).toBe(before ? before.fullRange === 1 : null);
  });

  // Parameter sets for 1920 x 1080 as a graphics card encoder (names no colour) and the software encoder of Chromium (names
  // the sRGB transfer, 13) write them. The expected results play in Chromium and in Windows.
  it.each([
    ["graphics card", "67640029ac2b403c0113f2e022000007d00001d4c01e385540", "67640029ac2b403c0113f2e02d4040405000003e80000ea600f1c2aa"],
    ["software", "67640c28ac18d00f0044fcb35010d01078442350", "67640c28ac18d00f0044fcb35010101078442350"],
  ])("tags the set of the %s encoder", (_name, written, expected) => {
    const tagged = tagSpsBt709(hex(written)).unit;
    expect(toHex(tagged)).toBe(expected);
    expect(tagSpsBt709(tagged)).toEqual({ unit: tagged, before: { fullRange: false, primaries: 1, transfer: 1, matrix: 1 } });
  });

  it("adds the usability information when there is none", () => {
    const without = tagSpsBt709(sps({ vui: false }));
    expect(toHex(without.unit)).toBe(toHex(sps({ signal: BT709 })));
  });

  it("keeps the bytes that stop a start code from appearing", () => {
    const tagged = tagSpsBt709(sps({ timing: true, signal: null })).unit;
    expect(toHex(tagged)).toContain("000003");
    expect(toHex(tagged)).not.toMatch(/^(..)*?0000(00|01|02)/);
  });

  it("refuses other units and a cut-off one", () => {
    expect(() => tagSpsBt709(hex("68ebe3cb"))).toThrow(H264Error);
    expect(() => tagSpsBt709(sps().subarray(0, 6))).toThrow(H264Error);
  });
});

describe("tagAvcConfiguration", () => {
  it("tags the parameter set in the record and keeps the rest", () => {
    const { record, lengthSize } = tagAvcConfiguration(avcC(sps({ signal: { fullRange: 0, colour: [1, 13, 1] } })));
    expect(toHex(record)).toBe(toHex(avcC(sps({ signal: BT709 }))));
    expect(lengthSize).toBe(4);
  });

  it.each([
    ["full range", { fullRange: 1, colour: [1, 1, 1] as [number, number, number] }],
    ["the BT.601 matrix", { fullRange: 0, colour: [6, 6, 6] as [number, number, number] }],
    ["RGB pictures", { fullRange: 0, colour: [1, 13, 0] as [number, number, number] }],
  ])("refuses an encoder that writes %s", (_name, signal) => {
    expect(() => tagAvcConfiguration(avcC(sps({ signal })))).toThrow(H264Error);
  });

  it("accepts an unnamed matrix", () => {
    expect(() => tagAvcConfiguration(avcC(sps({ signal: { fullRange: 0, colour: [2, 2, 2] } })))).not.toThrow();
  });

  it("refuses a broken record", () => {
    for (const bad of ["", "02640028ffe1", "01640028ffe000", "01640028ffe100ff67"]) expect(() => tagAvcConfiguration(hex(bad))).toThrow(H264Error);
  });
});

describe("tagPicture", () => {
  const unit = (content: Uint8Array) => Uint8Array.from([0, 0, 0, content.length, ...content]);
  const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));

  it("returns the same array when there is no parameter set", () => {
    const data = unit(hex("6588840000"));
    expect(tagPicture(data, 4)).toBe(data);
  });

  it("tags a parameter set inside a picture and rewrites its length", () => {
    const delimiter = unit(hex("0910"));
    const slice = unit(hex("6588840000"));
    const out = tagPicture(join(delimiter, unit(sps({ signal: null })), slice), 4);
    expect(toHex(out)).toBe(toHex(join(delimiter, unit(sps({ signal: BT709 })), slice)));
  });

  it("refuses a picture that is not made of whole units", () => {
    expect(() => tagPicture(hex("0000000965"), 4)).toThrow(H264Error);
    expect(() => tagPicture(hex("00000000"), 4)).toThrow(H264Error);
  });
});
