// Reads the videos the program makes: the index of the MP4 file, read here without the program's own writer, and single pictures decoded by the page.
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Image } from "./png.ts";

export interface Mp4 {
  width: number;
  height: number;
  /** The one duration all pictures have, in units of `timescale`. */
  delta: number;
  timescale: number;
  /** Seconds, as the file says it. */
  duration: number;
  /** One entry for each picture, in the order of the file. */
  samples: { offset: number; size: number; key: boolean }[];
  avcC: Buffer;
  codec: string;
  file: Buffer;
}

interface Box {
  type: string;
  /** Where its content starts and ends. */
  from: number;
  to: number;
}

function* boxes(file: Buffer, from: number, to: number): Generator<Box> {
  for (let at = from; at < to; ) {
    const small = file.readUInt32BE(at);
    const size = small === 1 ? Number(file.readBigUInt64BE(at + 8)) : small;
    if (size < 8 || at + size > to) throw new Error(`A box of ${size} bytes at ${at} does not fit.`);
    yield { type: file.toString("latin1", at + 4, at + 8), from: at + (small === 1 ? 16 : 8), to: at + size };
    at += size;
  }
}

const inside = (file: Buffer, start: Box, ...path: string[]): Box =>
  path.reduce((parent, type) => {
    const found = [...boxes(file, parent.from, parent.to)].find((b) => b.type === type);
    if (!found) throw new Error(`No box "${type}" in "${parent.type}".`);
    return found;
  }, start);

export function readMp4(path: string): Mp4 {
  const file = readFileSync(path);
  const u32 = (at: number): number => file.readUInt32BE(at);
  const all: Box = { type: "file", from: 0, to: file.length };
  const media = inside(file, all, "moov", "trak", "mdia");
  const header = inside(file, media, "mdhd").from;
  const table = inside(file, media, "minf", "stbl");
  const times = inside(file, table, "stts").from;
  if (u32(times + 4) !== 1) throw new Error("The pictures do not all last equally long.");
  const sizes = inside(file, table, "stsz").from;
  const count = u32(sizes + 8);
  if (u32(times + 8) !== count) throw new Error(`${u32(times + 8)} times for ${count} pictures.`);
  const sync = inside(file, table, "stss").from;
  const keys = new Set(Array.from({ length: u32(sync + 4) }, (_, i) => u32(sync + 8 + i * 4)));
  const runs = inside(file, table, "stsc").from;
  const places = inside(file, table, "co64").from;
  const perChunk = (chunk: number): number => {
    let n = 0;
    for (let i = 0; i < u32(runs + 4); i++) if (u32(runs + 8 + i * 12) <= chunk) n = u32(runs + 12 + i * 12);
    return n;
  };
  const samples: Mp4["samples"] = [];
  for (let chunk = 1; chunk <= u32(places + 4); chunk++) {
    let offset = Number(file.readBigUInt64BE(places + 8 + (chunk - 1) * 8));
    for (let i = perChunk(chunk); i > 0; i--) {
      const size = u32(sizes + 12 + samples.length * 4);
      samples.push({ offset, size, key: keys.has(samples.length + 1) });
      offset += size;
    }
  }
  if (samples.length !== count) throw new Error(`${samples.length} pictures in the chunks, ${count} in the list.`);
  const entry = inside(file, table, "stsd").from + 8;
  const picture: Box = { type: "avc1", from: entry + 8 + 78, to: entry + u32(entry) };
  const record = inside(file, picture, "avcC");
  const avcC = file.subarray(record.from, record.to);
  return {
    width: file.readUInt16BE(entry + 8 + 24),
    height: file.readUInt16BE(entry + 8 + 26),
    delta: u32(times + 12),
    timescale: u32(header + 12),
    duration: u32(header + 16) / u32(header + 12),
    samples,
    avcC,
    codec: `avc1.${avcC.toString("hex", 1, 4)}`,
    file,
  };
}

/** The seconds at which each picture is shown, as the decoder of the page gives them back, and the pictures asked for. Every picture of the file is decoded. */
export async function decodeVideo(page: Page, video: Mp4, wanted: readonly number[]): Promise<{ times: number[]; images: Map<number, Image> }> {
  const pictures = video.samples.map((s) => ({ key: s.key, size: s.size }));
  const data = Buffer.concat(video.samples.map((s) => video.file.subarray(s.offset, s.offset + s.size))).toString("base64");
  const out = await page.evaluate(
    async ({ pictures, data, avcC, codec, step, wanted }) => {
      const bytes = (text: string) => (Uint8Array as unknown as { fromBase64(text: string): Uint8Array<ArrayBuffer> }).fromBase64(text);
      const all = bytes(data);
      const times: number[] = [];
      const images: { index: number; width: number; height: number; rgba: string }[] = [];
      const work: Promise<void>[] = [];
      let failed: unknown = null;
      const base64 = (blob: Blob) =>
        new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve((reader.result as string).split(",")[1]!);
          reader.readAsDataURL(blob);
        });
      const decoder = new VideoDecoder({
        output: (frame) => {
          const index = times.push(frame.timestamp / 1e6) - 1;
          if (wanted.includes(index)) {
            const canvas = new OffscreenCanvas(frame.displayWidth, frame.displayHeight);
            const c = canvas.getContext("2d", { willReadFrequently: true })!;
            c.drawImage(frame, 0, 0);
            const { width, height } = canvas;
            work.push(base64(new Blob([c.getImageData(0, 0, width, height).data])).then((rgba) => void images.push({ index, width, height, rgba })));
          }
          frame.close();
        },
        error: (e) => (failed = e),
      });
      decoder.configure({ codec, description: bytes(avcC), hardwareAcceleration: "prefer-software" });
      let at = 0;
      for (const [i, p] of pictures.entries()) {
        decoder.decode(new EncodedVideoChunk({ type: p.key ? "key" : "delta", timestamp: i * step, data: all.subarray(at, (at += p.size)) }));
        while (decoder.decodeQueueSize > 20 && !failed) await new Promise((r) => setTimeout(r, 5));
      }
      await decoder.flush();
      if (failed) throw failed as Error;
      await Promise.all(work);
      return { times, images };
    },
    { pictures, data, avcC: video.avcC.toString("base64"), codec: video.codec, step: (video.delta / video.timescale) * 1e6, wanted: [...wanted] },
  );
  return { times: out.times, images: new Map(out.images.map((i) => [i.index, { width: i.width, height: i.height, data: Buffer.from(i.rgba, "base64") }])) };
}
