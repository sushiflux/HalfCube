// The pictures of a project: the PNG written without a canvas, the store with its limits, the setup in the document, and the words of every failure.
import { inflateSync, crc32 } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RENDER_SETUP, renderSetupOf, withRenderSetup } from "../../../app/src/document/render-setup.ts";
import { DOCUMENT_FORMAT_PLAIN, DOCUMENT_FORMAT_RENDER, MAX_PICTURE_BYTES, MAX_PICTURES_BYTES, MAX_PROJECT_PICTURES } from "../../../app/src/engine/generated/protocol.ts";
import { encodePng } from "../../../app/src/render/png.ts";
import { ProjectPictures, type ProjectPicture } from "../../../app/src/render/pictures.ts";
import { docWith } from "./helpers.ts";

/** Reads a PNG the way the format says, only for filter "up" of RGBA. */
function decode(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  const buffer = Buffer.from(png);
  expect(buffer.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  const data: Buffer[] = [];
  let width = 0, height = 0;
  for (let at = 8; at < buffer.length; ) {
    const length = buffer.readUInt32BE(at), type = buffer.toString("latin1", at + 4, at + 8), body = buffer.subarray(at + 8, at + 8 + length);
    expect(buffer.readUInt32BE(at + 8 + length)).toBe(crc32(buffer.subarray(at + 4, at + 8 + length)));
    if (type === "IHDR") [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
    if (type === "IDAT") data.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * 4, rgba = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    expect(raw[y * (stride + 1)]).toBe(2);
    for (let i = 0; i < stride; i++) rgba[y * stride + i] = raw[y * (stride + 1) + 1 + i]! + (y > 0 ? rgba[(y - 1) * stride + i]! : 0);
  }
  return { width, height, rgba };
}

const picture = (n: number, byteLength = 4): ProjectPicture => ({
  checksum: n.toString(16).padStart(64, "0"), width: 16, height: 16, createdAt: "2026-12-24T10:00:00.000Z", mood: "studio", quality: "draft", samples: 8, transparent: false, stopped: false,
  bytes: { byteLength } as Uint8Array<ArrayBuffer>,
});

describe("encodePng", () => {
  it("keeps every pixel, also the colour of those that are nearly see-through", async () => {
    const width = 37, height = 150;
    const rgba = new Uint8Array(width * height * 4).map((_, i) => (i * 7 + (i >> 5) * 13) & 255);
    rgba.set([200, 100, 50, 1], 0);
    expect(decode(await encodePng(width, height, rgba))).toEqual({ width, height, rgba });
  });
  it("refuses pixels that do not fit the size", async () => {
    await expect(encodePng(2, 2, new Uint8Array(15))).rejects.toThrow("16 bytes");
  });
});

describe("the pictures of a project", () => {
  it("are kept until they are deleted, each once, and say when something changed", () => {
    const pictures = new ProjectPictures();
    const heard = vi.fn<() => void>();
    pictures.subscribe(heard);
    expect(pictures.add(picture(1))).toBe(true);
    expect(pictures.add(picture(1))).toBe(false);
    pictures.add(picture(2));
    expect(pictures.remove(picture(3).checksum)).toBe(false);
    expect(pictures.remove(picture(1).checksum)).toBe(true);
    expect(pictures.list().map((p) => p.checksum)).toEqual([picture(2).checksum]);
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("read again from the file they come before those made since", () => {
    const pictures = new ProjectPictures();
    pictures.add(picture(3));
    pictures.restore([picture(1), picture(3)]);
    expect(pictures.list()).toEqual([picture(1), picture(3)]);
  });

  it("have limits: how many, how large, how large together", () => {
    const pictures = new ProjectPictures();
    expect(pictures.limitFor(MAX_PICTURE_BYTES + 1)).toEqual({ what: "pictureBytes", actual: MAX_PICTURE_BYTES + 1, allowed: MAX_PICTURE_BYTES });
    pictures.add(picture(0, MAX_PICTURE_BYTES));
    const rest = MAX_PICTURES_BYTES - MAX_PICTURE_BYTES;
    expect(pictures.limitFor(rest)).toBeNull();
    expect(pictures.limitFor(rest + 1)).toMatchObject({ what: "picturesBytes" });
    expect(() => pictures.add(picture(1, rest + 1))).toThrow(RangeError);
    for (let i = 1; i < MAX_PROJECT_PICTURES; i++) pictures.add(picture(i));
    expect(pictures.limitFor(0)).toEqual({ what: "pictureCount", actual: MAX_PROJECT_PICTURES + 1, allowed: MAX_PROJECT_PICTURES });
  });
});

describe("the setup in the document", () => {
  it("raises the format only while it differs from the defaults", () => {
    const doc = docWith([]);
    expect(renderSetupOf(doc)).toBe(DEFAULT_RENDER_SETUP);
    expect(withRenderSetup(doc, { ...DEFAULT_RENDER_SETUP })).toBe(doc);
    const dark = withRenderSetup(doc, { ...DEFAULT_RENDER_SETUP, mood: "dark", focalLength: 85 });
    expect(dark).toMatchObject({ format: DOCUMENT_FORMAT_RENDER, render: { mood: "dark", focalLength: 85 } });
    const back = withRenderSetup(dark, DEFAULT_RENDER_SETUP);
    expect(back).toEqual(doc);
    expect(back.format).toBe(DOCUMENT_FORMAT_PLAIN);
    expect("render" in back).toBe(false);
  });
});
