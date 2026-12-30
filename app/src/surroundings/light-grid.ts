// Takes the light of a picture pixel by pixel, in any order, and gives it in the size it is wanted in: every pixel of a smaller picture is the average of the area it
// covers, so the light of all of it together stays the same, also that of a sun of a few pixels.
import { cleanLight, putLight } from "./rgbe.ts";

/** Where each of `from` pixels falls among `to` of them (to <= from): the first one it touches, and its share of it; the rest goes to the next one. */
function places(from: number, to: number): { first: Uint32Array; share: Float32Array } {
  const first = new Uint32Array(from), share = new Float32Array(from);
  for (let i = 0; i < from; i++) {
    const start = (i * to) / from, end = ((i + 1) * to) / from;
    const at = Math.min(to - 1, Math.floor(start));
    first[i] = at;
    share[i] = end <= at + 1 || at === to - 1 ? 1 : (at + 1 - start) / (end - start);
  }
  return { first, share };
}

export class LightGrid {
  readonly width: number;
  readonly height: number;
  private readonly from: { width: number; height: number };
  /** Of the same size: written straight away. */
  private readonly rgbe: Uint8Array<ArrayBuffer>;
  private readonly sums: Float32Array | null;
  private readonly across: { first: Uint32Array; share: Float32Array };
  private readonly down: { first: Uint32Array; share: Float32Array };

  /** The size of what comes in, and of what is wanted: not larger. */
  constructor(from: { width: number; height: number }, to: { width: number; height: number } = from) {
    this.from = from;
    this.width = to.width;
    this.height = to.height;
    const same = from.width === to.width && from.height === to.height;
    this.rgbe = new Uint8Array(same ? to.width * to.height * 4 : 0);
    this.sums = same ? null : new Float32Array(to.width * to.height * 3);
    this.across = places(from.width, to.width);
    this.down = places(from.height, to.height);
  }

  /** `count` pixels of row y (from the top) from x on; three numbers each. What is no light is made clean here. */
  put(x: number, y: number, count: number, light: Float32Array): void {
    if (!this.sums) {
      let at = (y * this.width + x) * 4;
      for (let i = 0; i < count * 3; i += 3, at += 4) putLight(this.rgbe, at, cleanLight(light[i]!), cleanLight(light[i + 1]!), cleanLight(light[i + 2]!));
      return;
    }
    const row = this.down.first[y]!, upper = this.down.share[y]!;
    this.add(x, row, count, light, upper);
    if (upper < 1) this.add(x, row + 1, count, light, 1 - upper);
  }

  private add(x: number, row: number, count: number, light: Float32Array, share: number): void {
    const sums = this.sums!, { first, share: left } = this.across;
    for (let i = 0; i < count; i++) {
      const r = cleanLight(light[i * 3]!), g = cleanLight(light[i * 3 + 1]!), b = cleanLight(light[i * 3 + 2]!);
      const at = (row * this.width + first[x + i]!) * 3;
      const here = left[x + i]! * share;
      sums[at] = sums[at]! + r * here;
      sums[at + 1] = sums[at + 1]! + g * here;
      sums[at + 2] = sums[at + 2]! + b * here;
      if (left[x + i]! < 1) {
        const next = (1 - left[x + i]!) * share;
        sums[at + 3] = sums[at + 3]! + r * next;
        sums[at + 4] = sums[at + 4]! + g * next;
        sums[at + 5] = sums[at + 5]! + b * next;
      }
    }
  }

  /** How much of what comes in one pixel takes. */
  private get area(): number {
    return (this.from.width / this.width) * (this.from.height / this.height);
  }

  /** The picture, rows from the top. */
  finish(): Uint8Array<ArrayBuffer> {
    if (!this.sums) return this.rgbe;
    const out = new Uint8Array(this.width * this.height * 4), k = 1 / this.area, { sums } = this;
    for (let i = 0, at = 0; at < out.length; i += 3, at += 4) putLight(out, at, sums[i]! * k, sums[i + 1]! * k, sums[i + 2]! * k);
    return out;
  }

  /** The light as plain numbers, for a picture that was made smaller. */
  light(): Float32Array {
    if (!this.sums) throw new Error("Only of a picture that was made smaller.");
    const k = 1 / this.area;
    return this.sums.map((v) => v * k);
  }
}
