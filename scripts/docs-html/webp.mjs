// Lossless WebP (VP8L) from pixels, for the pictures of the HTML manual: exactly the pixels it is given, about a quarter smaller than the same picture as
// a PNG. Pure Node, the same input gives the same output. Format: https://www.rfc-editor.org/rfc/rfc9649 (section 3).
//
// Used here: a palette or, for pictures with more colours, "subtract green" and the predictor; repeats anywhere in the picture; prefix codes chosen
// per tile. Not used: colour cache and colour transform.

const LENGTH_CODES = 24;
const DISTANCE_CODES = 40;
const MAX_LENGTH = 4096;
const WINDOW = (1 << 20) - 120;
/** Distances with a short code, as (row, 8 - column) in one byte: the pixels around the current one, nearest first. */
const NEAR = Buffer.from(
  "180717192806272916" + "1a262a38053739151b363a252b48044749141c353b464a242c58454b343c035759131d565a232d444c555b333d680267" +
    "69121e666a222e545c434d656b323e78017779535d111f646c424e767a212f757b313f636d525e00747c414f1020626e30737d515f40727e616f50717f6070",
  "hex",
);

class BitWriter {
  bytes = Buffer.alloc(1 << 16);
  at = 0;
  held = 0;
  count = 0;
  /** At most 16 bits at once, the lowest first. */
  write(value, bits) {
    this.held |= value << this.count;
    this.count += bits;
    while (this.count >= 8) {
      if (this.at === this.bytes.length) this.bytes = Buffer.concat([this.bytes, Buffer.alloc(this.bytes.length)]);
      this.bytes[this.at++] = this.held & 255;
      this.held >>>= 8;
      this.count -= 8;
    }
  }
  end() {
    if (this.count > 0) this.write(0, 8 - this.count);
    return this.bytes.subarray(0, this.at);
  }
}

/** Code lengths for the given frequencies, none longer than `limit`. */
function codeLengths(counts, limit) {
  const lengths = new Uint8Array(counts.length);
  const used = [];
  for (let s = 0; s < counts.length; s += 1) if (counts[s] > 0) used.push(s);
  if (used.length < 2) {
    if (used.length === 1) lengths[used[0]] = 1;
    return lengths;
  }
  for (let floor = 1; ; floor *= 2) {
    const leaves = used.map((s) => ({ weight: Math.max(counts[s], floor), symbol: s })).sort((a, b) => a.weight - b.weight || a.symbol - b.symbol);
    const inner = [];
    let l = 0, i = 0;
    const smallest = () => (i >= inner.length || (l < leaves.length && leaves[l].weight <= inner[i].weight) ? leaves[l++] : inner[i++]);
    for (let n = 1; n < leaves.length; n += 1) {
      const a = smallest(), b = smallest();
      inner.push({ weight: a.weight + b.weight, a, b });
    }
    let longest = 0;
    const open = [[inner[inner.length - 1], 0]];
    while (open.length > 0) {
      const [node, depth] = open.pop();
      if (node.a) open.push([node.a, depth + 1], [node.b, depth + 1]);
      else {
        lengths[node.symbol] = depth;
        longest = Math.max(longest, depth);
      }
    }
    if (longest <= limit) return lengths;
  }
}

/** The codes for the lengths, already in the order the bits are written; a code with one symbol takes no bits. */
function codeOf(lengths) {
  const codes = new Uint16Array(lengths.length);
  const single = lengths.reduce((n, l) => n + (l > 0 ? 1 : 0), 0) < 2;
  let code = 0;
  for (let length = 1; length <= 15; length += 1) {
    for (let s = 0; s < lengths.length; s += 1) {
      if (lengths[s] !== length) continue;
      let reversed = 0;
      for (let b = 0; b < length; b += 1) reversed |= ((code >> b) & 1) << (length - 1 - b);
      codes[s] = reversed;
      code += 1;
    }
    code <<= 1;
  }
  return { codes, bits: single ? new Uint8Array(lengths.length) : lengths };
}

const LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** Writes one prefix code and returns it for writing the symbols. */
function writeCode(out, counts) {
  const used = [];
  for (let s = 0; s < counts.length && used.length < 3; s += 1) if (counts[s] > 0) used.push(s);
  if (used.length === 0) used.push(0);
  if (used.length < 3 && used.every((s) => s < 256)) {
    out.write(1, 1);
    out.write(used.length - 1, 1);
    out.write(used[0] > 1 ? 1 : 0, 1);
    out.write(used[0], used[0] > 1 ? 8 : 1);
    if (used.length === 2) out.write(used[1], 8);
    const lengths = new Uint8Array(counts.length);
    for (const s of used) lengths[s] = 1;
    return codeOf(lengths);
  }
  const lengths = codeLengths(counts, 15);
  // Runs of equal lengths: 16 repeats the last one, 17 and 18 stand for zeros
  const tokens = [];
  let last = 8;
  for (let s = 0; s < lengths.length; ) {
    let run = 1;
    while (s + run < lengths.length && lengths[s + run] === lengths[s]) run += 1;
    const value = lengths[s];
    s += run;
    if (value !== 0 && value !== last) {
      tokens.push([value, 0, 0]);
      run -= 1;
      last = value;
    }
    while (run > 0) {
      if (value === 0 && run >= 11) {
        const n = Math.min(run, 138);
        tokens.push([18, n - 11, 7]);
        run -= n;
      } else if (value === 0 && run >= 3) {
        tokens.push([17, run - 3, 3]);
        run = 0;
      } else if (value !== 0 && run >= 3) {
        const n = Math.min(run, 6);
        tokens.push([16, n - 3, 2]);
        run -= n;
      } else {
        tokens.push([value, 0, 0]);
        run -= 1;
      }
    }
  }
  const tokenCounts = new Uint32Array(19);
  for (const [t] of tokens) tokenCounts[t] += 1;
  const tokenLengths = codeLengths(tokenCounts, 7);
  let n = 19;
  while (n > 4 && tokenLengths[LENGTH_ORDER[n - 1]] === 0) n -= 1;
  out.write(0, 1);
  out.write(n - 4, 4);
  for (let i = 0; i < n; i += 1) out.write(tokenLengths[LENGTH_ORDER[i]], 3);
  out.write(0, 1);
  const { codes, bits } = codeOf(tokenLengths);
  for (const [t, extra, extraBits] of tokens) {
    out.write(codes[t], bits[t]);
    if (extraBits > 0) out.write(extra, extraBits);
  }
  return codeOf(lengths);
}

/** Symbol, number of extra bits and extra bits of a length or a distance code (from 1). */
function prefixOf(value) {
  if (value <= 4) return [value - 1, 0, 0];
  const v = value - 1;
  const high = 31 - Math.clz32(v);
  return [2 * high + ((v >> (high - 1)) & 1), high - 1, v & ((1 << (high - 1)) - 1)];
}

/** Splits the pixels into single ones and repeats: pairs [length, distance code], length 0 for a single pixel. */
function findRepeats(pixels, width) {
  const n = pixels.length;
  const near = new Map();
  for (let i = NEAR.length - 1; i >= 0; i -= 1) {
    const distance = (NEAR[i] >> 4) * width + 8 - (NEAR[i] & 15);
    if (distance >= 1) near.set(distance, i + 1);
  }
  const heads = new Int32Array(1 << 16).fill(-1);
  const previous = new Int32Array(n);
  const hash = (i) => (Math.imul(pixels[i] ^ Math.imul(pixels[i + 1], 0x9e3779b1) ^ Math.imul(pixels[i + 2], 0x85ebca6b) ^ Math.imul(pixels[i + 3], 0xc2b2ae35), 0x27d4eb2f) >>> 16);
  let entered = 0;
  const enterUpTo = (end) => {
    for (const stop = Math.min(end, n - 3); entered < stop; entered += 1) {
      const h = hash(entered);
      previous[entered] = heads[h];
      heads[h] = entered;
    }
  };
  let bestLength = 0, bestDistance = 0;
  const search = (i) => {
    bestLength = 0;
    const most = Math.min(MAX_LENGTH, n - i);
    const attempt = (from) => {
      if (from < 0 || pixels[from + bestLength] !== pixels[i + bestLength]) return;
      let length = 0;
      while (length < most && pixels[from + length] === pixels[i + length]) length += 1;
      if (length > bestLength) {
        bestLength = length;
        bestDistance = i - from;
      }
    };
    attempt(i - 1);
    attempt(i - width);
    if (bestLength < 256 && i + 3 < n) {
      let from = heads[hash(i)];
      for (let tries = 48; from >= 0 && tries > 0 && bestLength < most && i - from <= WINDOW; tries -= 1) {
        const before = bestLength;
        if (from !== i) attempt(from);
        // A far repeat costs more bits; it has to be longer than the near one it replaces
        if (bestLength > before && before >= 3 && bestLength - before < 2 && !near.has(bestDistance)) bestLength = before;
        from = previous[from];
      }
    }
    if (bestLength < (near.has(bestDistance) ? 3 : 4)) bestLength = 0;
  };
  const lengths = [], codes = [];
  let i = 0;
  while (i < n) {
    enterUpTo(i);
    search(i);
    let length = bestLength;
    const distance = bestDistance;
    // One pixel later there may be a clearly longer repeat
    if (length > 0 && length < 64 && i + 1 < n) {
      enterUpTo(i + 1);
      search(i + 1);
      if (bestLength > length + 1) length = 0;
    }
    lengths.push(length);
    codes.push(length > 0 ? (near.get(distance) ?? distance + 120) : 0);
    i += length || 1;
  }
  return { lengths, codes };
}

/** Five tables of frequencies in one array: green with lengths, red, blue, alpha, distances. */
const PARTS = [[0, 256 + LENGTH_CODES], [280, 256], [536, 256], [792, 256], [1048, DISTANCE_CODES]];
const TABLE = 1088;

/** The bits a table of frequencies costs at best, per symbol. */
function costs(counts) {
  const out = new Float32Array(TABLE);
  for (const [start, size] of PARTS) {
    let total = 0;
    for (let s = 0; s < size; s += 1) total += counts[start + s];
    for (let s = 0; s < size; s += 1) out[start + s] = Math.log2((total + size * 0.02) / (counts[start + s] + 0.02));
  }
  return out;
}

/** Sorts the tiles into groups that share their prefix codes. Returns the group of every tile and the tables of the groups. */
function groupTiles(tiles, most) {
  const lists = tiles.map((counts) => {
    const list = [];
    for (let s = 0; s < TABLE; s += 1) if (counts[s] > 0) list.push(s, counts[s]);
    return list;
  });
  const price = (list, cost) => {
    let sum = 0;
    for (let k = 0; k < list.length; k += 2) sum += cost[list[k]] * list[k + 1];
    return sum;
  };
  const filled = lists.map((_, i) => i).filter((i) => lists[i].length > 0);
  const size = (i) => price(lists[i], costs(tiles[i]));
  // Start with tiles spread over the whole range from plain to busy
  const ranked = filled.map((i) => [size(i), i]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, i]) => i);
  const amount = Math.min(most, Math.max(1, Math.floor(filled.length / 4)));
  let tables = Array.from({ length: amount }, (_, g) => tiles[ranked[Math.floor(((g + 0.5) * ranked.length) / amount)]]);
  let groups = new Int32Array(tiles.length);
  for (let round = 0; round < 6; round += 1) {
    const prices = tables.map(costs);
    for (const i of filled) {
      let best = Infinity;
      prices.forEach((cost, g) => {
        const sum = price(lists[i], cost);
        if (sum < best) {
          best = sum;
          groups[i] = g;
        }
      });
    }
    // A group has to earn the space its codes take
    const kept = [...new Set(filled.map((i) => groups[i]))].sort((a, b) => a - b);
    tables = kept.map(() => new Uint32Array(TABLE));
    const renamed = new Map(kept.map((g, k) => [g, k]));
    groups = groups.map((g) => renamed.get(g) ?? 0);
    for (const i of filled) {
      const list = lists[i], table = tables[groups[i]];
      for (let k = 0; k < list.length; k += 2) table[list[k]] += list[k + 1];
    }
  }
  return { groups, tables };
}

/** Writes pixels (0xAARRGGBB) as an entropy-coded picture; `main` for the picture itself, not for palettes and helper pictures. */
function writePixels(out, pixels, width, main) {
  const { lengths, codes } = findRepeats(pixels, width);
  const tileBits = 5;
  const tilesX = main ? Math.ceil(width / (1 << tileBits)) : 1;
  const height = pixels.length / width;
  const tiles = Array.from({ length: main ? tilesX * Math.ceil(height / (1 << tileBits)) : 1 }, () => new Uint32Array(TABLE));
  const tileAt = (at) => (main ? (Math.floor(at / width) >> tileBits) * tilesX + ((at % width) >> tileBits) : 0);
  for (let k = 0, at = 0; k < lengths.length; at += lengths[k] || 1, k += 1) {
    const counts = tiles[tileAt(at)];
    if (lengths[k] > 0) {
      counts[256 + prefixOf(lengths[k])[0]] += 1;
      counts[1048 + prefixOf(codes[k])[0]] += 1;
    } else {
      const p = pixels[at];
      counts[(p >>> 8) & 255] += 1;
      counts[280 + ((p >>> 16) & 255)] += 1;
      counts[536 + (p & 255)] += 1;
      counts[792 + (p >>> 24)] += 1;
    }
  }
  const { groups, tables } = groupTiles(tiles, tiles.length < 16 ? 1 : 24);
  out.write(0, 1); // no colour cache
  if (main) {
    out.write(tables.length > 1 ? 1 : 0, 1);
    if (tables.length > 1) {
      out.write(tileBits - 2, 3);
      writePixels(out, Uint32Array.from(groups, (g) => ((g & 255) << 8) | ((g >> 8) << 16)), tilesX, false);
    }
  }
  const written = tables.map((table) => PARTS.map(([start, size]) => writeCode(out, table.subarray(start, start + size))));
  for (let k = 0, at = 0; k < lengths.length; at += lengths[k] || 1, k += 1) {
    const [green, red, blue, alpha, distances] = written[tables.length > 1 ? groups[tileAt(at)] : 0];
    if (lengths[k] > 0) {
      const [symbol, bits, extra] = prefixOf(lengths[k]);
      out.write(green.codes[256 + symbol], green.bits[256 + symbol]);
      out.write(extra, bits);
      const [far, farBits, farExtra] = prefixOf(codes[k]);
      out.write(distances.codes[far], distances.bits[far]);
      if (farBits > 12) {
        out.write(farExtra & 4095, 12);
        out.write(farExtra >>> 12, farBits - 12);
      } else out.write(farExtra, farBits);
    } else {
      const p = pixels[at];
      const g = (p >>> 8) & 255, r = (p >>> 16) & 255, b = p & 255, a = p >>> 24;
      out.write(green.codes[g], green.bits[g]);
      out.write(red.codes[r], red.bits[r]);
      out.write(blue.codes[b], blue.bits[b]);
      out.write(alpha.codes[a], alpha.bits[a]);
    }
  }
}

/** Per channel: a - b, and the mean of a and b. */
const minus = (a, b) => ((((a | 0x00ff00ff) - (b & 0xff00ff00)) & 0xff00ff00) | (((a | 0xff00ff00) - (b & 0x00ff00ff)) & 0x00ff00ff)) >>> 0;
const mean = (a, b) => ((((a ^ b) & 0xfefefefe) >>> 1) + (a & b)) >>> 0;
const channel = (p, shift) => (p >>> shift) & 255;
/** What the predictor expects from the neighbours left, top, top right and top left. */
const PREDICT = [
  () => 0xff000000,
  (l) => l,
  (l, t) => t,
  (l, t, tr) => tr,
  (l, t, tr, tl) => tl,
  (l, t, tr) => mean(mean(l, tr), t),
  (l, t, tr, tl) => mean(l, tl),
  (l, t) => mean(l, t),
  (l, t, tr, tl) => mean(tl, t),
  (l, t, tr) => mean(t, tr),
  (l, t, tr, tl) => mean(mean(l, tl), mean(t, tr)),
  (l, t, tr, tl) => {
    let left = 0, top = 0;
    for (let s = 0; s < 32; s += 8) {
      left += Math.abs(channel(t, s) - channel(tl, s));
      top += Math.abs(channel(l, s) - channel(tl, s));
    }
    return left < top ? l : t;
  },
  (l, t, tr, tl) => {
    let p = 0;
    for (let s = 0; s < 32; s += 8) p |= Math.max(0, Math.min(255, channel(l, s) + channel(t, s) - channel(tl, s))) << s;
    return p >>> 0;
  },
];

/** Replaces every pixel by its difference from the prediction and writes the chosen prediction of every tile. */
function writePredicted(out, pixels, width, height) {
  const bits = 4;
  const tilesX = Math.ceil(width / 16), tilesY = Math.ceil(height / 16);
  const modes = new Uint32Array(tilesX * tilesY);
  const rest = new Uint32Array(pixels.length);
  const difference = (x, y, mode) => {
    const at = y * width + x;
    let expected;
    if (y === 0) expected = x === 0 ? 0xff000000 : pixels[at - 1];
    else if (x === 0) expected = pixels[at - width];
    else expected = PREDICT[mode](pixels[at - 1], pixels[at - width], pixels[at - width + 1], pixels[at - width - 1]);
    return minus(pixels[at], expected);
  };
  for (let ty = 0; ty < tilesY; ty += 1) {
    for (let tx = 0; tx < tilesX; tx += 1) {
      const x1 = Math.min(width, tx * 16 + 16), y1 = Math.min(height, ty * 16 + 16);
      let best = Infinity, chosen = 0;
      for (let mode = 0; mode < PREDICT.length; mode += 1) {
        let sum = 0;
        for (let y = ty * 16; y < y1 && sum < best; y += 1) {
          for (let x = tx * 16; x < x1; x += 1) {
            const d = difference(x, y, mode);
            for (let s = 0; s < 24; s += 8) sum += Math.log2(1 + Math.min(channel(d, s), 256 - channel(d, s)));
          }
        }
        if (sum < best) {
          best = sum;
          chosen = mode;
        }
      }
      modes[ty * tilesX + tx] = chosen << 8;
      for (let y = ty * 16; y < y1; y += 1) for (let x = tx * 16; x < x1; x += 1) rest[y * width + x] = difference(x, y, chosen);
    }
  }
  out.write(bits - 2, 3);
  writePixels(out, modes, tilesX, false);
  return rest;
}

/**
 * @param {Buffer} rgb opaque pixels, three bytes each
 * @returns {Buffer} the WebP file
 */
export function encodeWebp(rgb, width, height) {
  if (!(width >= 1 && height >= 1 && width <= 16384 && height <= 16384) || rgb.length !== width * height * 3) throw new Error("WebP: size and pixels do not match.");
  let pixels = new Uint32Array(width * height);
  const colours = new Map();
  for (let i = 0; i < pixels.length; i += 1) {
    pixels[i] = ((255 << 24) | (rgb[i * 3] << 16) | (rgb[i * 3 + 1] << 8) | rgb[i * 3 + 2]) >>> 0;
    if (colours.size <= 256 && !colours.has(pixels[i])) colours.set(pixels[i], 0);
  }
  const out = new BitWriter();
  out.write(0x2f, 8);
  out.write(width - 1, 14);
  out.write(height - 1, 14);
  out.write(0, 4); // no transparency, version 0
  let rowWidth = width;
  if (colours.size <= 256) {
    const palette = Uint32Array.from(colours.keys()).sort();
    palette.forEach((c, i) => colours.set(c, i));
    out.write(1, 1);
    out.write(3, 2);
    out.write(palette.length - 1, 8);
    writePixels(out, palette.map((c, i) => (i === 0 ? c : minus(c, palette[i - 1]))), palette.length, false);
    // Few colours: several pixels share one
    const shared = palette.length <= 2 ? 3 : palette.length <= 4 ? 2 : palette.length <= 16 ? 1 : 0;
    rowWidth = Math.ceil(width / (1 << shared));
    const indexes = new Uint32Array(rowWidth * height).fill(0xff000000);
    for (let y = 0; y < height; y += 1)
      for (let x = 0; x < width; x += 1) indexes[y * rowWidth + (x >> shared)] |= colours.get(pixels[y * width + x]) << (8 + (x & ((1 << shared) - 1)) * (8 >> shared));
    pixels = indexes;
  } else {
    out.write(1, 1);
    out.write(2, 2);
    pixels = pixels.map((p) => minus(p, (channel(p, 8) << 16) | channel(p, 8)));
    out.write(1, 1);
    out.write(0, 2);
    pixels = writePredicted(out, pixels, width, height);
  }
  out.write(0, 1);
  writePixels(out, pixels, rowWidth, true);
  const data = out.end();
  const head = Buffer.alloc(20);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(12 + data.length + (data.length & 1), 4);
  head.write("WEBPVP8L", 8, "latin1");
  head.writeUInt32LE(data.length, 16);
  return Buffer.concat([head, data, Buffer.alloc(data.length & 1)]);
}
