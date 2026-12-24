// The MP4 writer, byte for byte. The expected bytes are spelled out here field by field after ISO/IEC 14496-12 and -15,
// without using anything of the writer.
import { describe, expect, it } from "vitest";
import { Mp4Writer, type Mp4Ending } from "../../../app/src/video/mp4.ts";
import { hex, toHex } from "./helpers.ts";

const n32 = (value: number) => value.toString(16).padStart(8, "0");
const n16 = (value: number) => value.toString(16).padStart(4, "0");
const str = (text: string) => toHex(new TextEncoder().encode(text));
const box = (type: string, ...parts: string[]) => {
  const body = parts.join("").replace(/\s+/g, "");
  return n32(body.length / 2 + 8) + str(type) + body;
};
const zero = (bytes: number) => "00".repeat(bytes);
const MATRIX = `${n32(0x10000)} ${n32(0)} ${n32(0)} ${n32(0)} ${n32(0x10000)} ${n32(0)} ${n32(0)} ${n32(0)} ${n32(0x40000000)}`;

const AVCC = "01640028ffe1000467640028010004 68ebe3cb";

function file(writer: Mp4Writer, pictures: Uint8Array[], keys: boolean[]): Uint8Array {
  const head = writer.head();
  const placed = pictures.map((data, i) => ({ data, at: writer.addSample(data.length, keys[i] ?? false) }));
  const ending = writer.finish(hex(AVCC));
  const out = new Uint8Array(ending.fileSize);
  out.set(head, 0);
  for (const p of placed) out.set(p.data, p.at);
  out.set(ending.index, ending.indexPosition);
  out.set(ending.header, ending.headerPosition);
  return out;
}

/** The boxes on one level, by type. */
function boxes(data: Uint8Array): Map<string, Uint8Array> {
  const found = new Map<string, Uint8Array>();
  for (let at = 0; at < data.length; ) {
    const size = new DataView(data.buffer, data.byteOffset + at).getUint32(0);
    found.set(new TextDecoder().decode(data.subarray(at + 4, at + 8)), data.subarray(at + 8, at + size));
    at += size;
  }
  return found;
}

function inside(data: Uint8Array, ...path: string[]): Uint8Array {
  let at = data;
  for (const type of path) {
    const next = boxes(at).get(type);
    if (!next) throw new Error(`no box ${type}`);
    at = next;
  }
  return at;
}

const table = (ending: Mp4Ending, type: string) => toHex(inside(ending.index, "moov", "trak", "mdia", "minf", "stbl", type));

describe("Mp4Writer", () => {
  it("writes a small video byte for byte", () => {
    const pictures = [hex("0000000165"), hex("000000024141"), hex("00000001 41")];
    const writer = new Mp4Writer({ width: 1280, height: 720, fps: 30 });
    const out = file(writer, pictures, [true, false, false]);

    const ftyp = box("ftyp", str("isom"), n32(0x200), str("isom"), str("iso2"), str("avc1"), str("mp41"));
    const dataStart = 32 + 16;
    const mdatLength = 16 + 5 + 6 + 5;
    const mdat = `00000001 ${str("mdat")} ${n32(0)} ${n32(mdatLength)} 0000000165 000000024141 0000000141`;

    const mvhd = box("mvhd", n32(0), n32(0), n32(0), n32(30000), n32(3000), n32(0x10000), "0100", "0000", zero(8), MATRIX, zero(24), n32(2));
    const tkhd = box("tkhd", "00000007", n32(0), n32(0), n32(1), n32(0), n32(3000), zero(8), "0000 0000 0000 0000", MATRIX, n32(1280 * 65536), n32(720 * 65536));
    const mdhd = box("mdhd", n32(0), n32(0), n32(0), n32(30000), n32(3000), "55c4", "0000");
    const hdlr = box("hdlr", n32(0), n32(0), str("vide"), zero(12), str("Video\0"));
    const vmhd = box("vmhd", "00000001", zero(8));
    const dinf = box("dinf", box("dref", n32(0), n32(1), box("url ", "00000001")));
    const avc1 = box(
      "avc1",
      zero(6),
      "0001",
      zero(16),
      n16(1280),
      n16(720),
      n32(0x00480000),
      n32(0x00480000),
      n32(0),
      "0001",
      zero(32),
      "0018",
      "ffff",
      box("avcC", AVCC),
      box("colr", str("nclx"), "0001 0001 0001", "00"),
    );
    const stbl = box(
      "stbl",
      box("stsd", n32(0), n32(1), avc1),
      box("stts", n32(0), n32(1), n32(3), n32(1000)),
      box("stss", n32(0), n32(1), n32(1)),
      box("stsc", n32(0), n32(1), n32(1), n32(3), n32(1)),
      box("stsz", n32(0), n32(0), n32(3), n32(5), n32(6), n32(5)),
      box("co64", n32(0), n32(1), n32(0), n32(dataStart)),
    );
    const moov = box("moov", mvhd, box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", vmhd, dinf, stbl))));

    expect(toHex(out)).toBe(toHex(hex(ftyp + mdat + moov)));
  });

  it("leaves the length of the picture data open until the end", () => {
    const head = new Mp4Writer({ width: 1280, height: 720, fps: 30 }).head();
    expect(toHex(head.subarray(32))).toBe(`00000001${str("mdat")}0000000000000000`);
    expect(head.length).toBe(48);
  });

  it("groups pictures into chunks of one second and lists the key pictures", () => {
    const writer = new Mp4Writer({ width: 1280, height: 720, fps: 3 });
    const at = Array.from({ length: 8 }, (_, i) => writer.addSample(10 + i, i % 4 === 0));
    const ending = writer.finish(hex(AVCC));
    expect(at).toEqual([48, 58, 69, 81, 94, 108, 123, 139]);
    expect(table(ending, "stsc")).toBe([0, 2, 1, 3, 1, 3, 2, 1].map(n32).join(""));
    expect(table(ending, "co64")).toBe([0, 3, 0, 48, 0, 81, 0, 123].map(n32).join(""));
    expect(table(ending, "stss")).toBe([0, 2, 1, 5].map(n32).join(""));
  });

  it("keeps positions and lengths beyond 4 GiB", () => {
    const writer = new Mp4Writer({ width: 3840, height: 2160, fps: 2 });
    const GIB = 1024 ** 3;
    const at = Array.from({ length: 10 }, (_, i) => writer.addSample(GIB, i === 0));
    expect(at[9]).toBe(48 + 9 * GIB);
    const ending = writer.finish(hex(AVCC));
    expect(ending.indexPosition).toBe(48 + 10 * GIB);
    expect(ending.fileSize).toBe(48 + 10 * GIB + ending.index.length);
    // 10 GiB of pictures and 16 bytes of header: 0x2_8000_0010.
    expect(toHex(ending.header)).toBe(`00000001${str("mdat")}0000000280000010`);
    // The chunk positions 48, 2 GiB + 48, ... 8 GiB + 48, as two 32-bit halves each.
    expect(table(ending, "co64")).toBe([0, 5, 0, 48, 0, 0x80000030, 1, 48, 1, 0x80000030, 2, 48].map(n32).join(""));
  });

  it("refuses what it cannot store", () => {
    const writer = new Mp4Writer({ width: 1280, height: 720, fps: 30 });
    expect(() => writer.finish(hex(AVCC))).toThrow(RangeError);
    for (const size of [0, -1, 1.5, 2 ** 32]) expect(() => writer.addSample(size, true)).toThrow(RangeError);
    expect(writer.sampleCount).toBe(0);
  });
});
