// The area inside an outline, as triangles: the closed cut of a section. Pure arithmetic, tested in Node.
//
// A line sweeps over the pieces of the outline from below to above and keeps the ones it crosses in order from left to right. Between a piece where the
// material begins and the piece where it ends lies material; that strip is written as one trapezoid for as long as the same two pieces bound it. The pieces
// need not be joined to closed loops first, so holes, areas inside holes, several separate areas and areas that touch need no rules of their own, and an
// outline with a gap (an open mesh) stays open at the height of the gap and is closed elsewhere. The work grows with the number of pieces, not with the number of holes.

/** The outline is put on a grid this much finer than its size, so ends that should meet do, whatever the last bits of the coordinates say. */
const GRID = 2 ** 25;
/** Neighbouring trapezoids overlap by this many grid steps: their common side is cut at different places, and rounding on the GPU must leave no gap there. */
const OVERLAP = 4;
/** Up to this many pieces that end at one height are matched with the ones that begin there one by one. */
const FEW = 64;

/**
 * The triangles of the area (u v of three corners each). `pieces`: u0 v0 u1 v1 per piece, all of them running with the material on the same side
 * and none of them crossing another, as a plane cuts them out of a solid.
 */
export function fillOutline(pieces: Float64Array): Float64Array {
  let minU = Infinity, minV = Infinity, maxU = -Infinity, maxV = -Infinity;
  for (let i = 0; i < pieces.length; i += 2) {
    const u = pieces[i]!, v = pieces[i + 1]!;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  const size = Math.max(maxU - minU, maxV - minV);
  if (!(size > 0)) return new Float64Array(0);
  const step = size / GRID;

  // The pieces that rise, each from its lower end (x0, y0) to its upper end (x1, y1), in grid steps; `turn` is 1 where the material ends left of it, else -1.
  const total = pieces.length / 4;
  const x0 = new Float64Array(total), y0 = new Float64Array(total), x1 = new Float64Array(total), y1 = new Float64Array(total), turn = new Int8Array(total);
  let count = 0;
  for (let i = 0; i < pieces.length; i += 4) {
    const au = Math.round((pieces[i]! - minU) / step), av = Math.round((pieces[i + 1]! - minV) / step);
    const bu = Math.round((pieces[i + 2]! - minU) / step), bv = Math.round((pieces[i + 3]! - minV) / step);
    if (av === bv) continue;
    const up = bv > av;
    x0[count] = up ? au : bu;
    y0[count] = up ? av : bv;
    x1[count] = up ? bu : au;
    y1[count] = up ? bv : av;
    turn[count] = up ? 1 : -1;
    count++;
  }
  if (count === 0) return new Float64Array(0);

  // The pieces by their lower and by their upper end. One number holds the height and the piece, so the typed array sorts by itself.
  const byHeight = (heights: Float64Array): Int32Array => {
    const keys = new Float64Array(count);
    for (let i = 0; i < count; i++) keys[i] = heights[i]! * count + i;
    keys.sort();
    const pieces = new Int32Array(count);
    for (let i = 0; i < count; i++) pieces[i] = keys[i]! % count;
    return pieces;
  };
  const starts = byHeight(y0), stops = byHeight(y1);

  let out = new Float64Array(Math.max(64, count * 12));
  let n = 0;
  const at = (e: number, y: number): number => (y <= y0[e]! ? x0[e]! : y >= y1[e]! ? x1[e]! : x0[e]! + ((x1[e]! - x0[e]!) * (y - y0[e]!)) / (y1[e]! - y0[e]!));
  const corner = (x: number, y: number) => {
    out[n++] = minU + x * step;
    out[n++] = minV + y * step;
  };
  const trapezoid = (left: number, right: number, from: number, to: number) => {
    if (from >= to) return;
    const a = at(left, from), b = at(right, from), c = at(right, to), d = at(left, to);
    if (!(b > a) && !(c > d)) return;
    if (n + 12 > out.length) {
      const bigger = new Float64Array(out.length * 2);
      bigger.set(out);
      out = bigger;
    }
    const low = from - OVERLAP, high = to + OVERLAP;
    if (b > a) {
      corner(a, low);
      corner(b, low);
      corner(c, high);
    }
    if (c > d) {
      corner(a, low);
      corner(c, high);
      corner(d, high);
    }
  };

  // The pieces under the sweep line from left to right, the place of each in that list, and the strips: for a piece where one begins the piece that ends it
  // (-1: none begins there) and the height it goes on from, for a piece where one ends the piece that begins it.
  let active: Int32Array = new Int32Array(64);
  let crossed = 0;
  const place = new Int32Array(count), x = new Float64Array(count);
  const stripEnd = new Int32Array(count).fill(-1), stripBegin = new Int32Array(count).fill(-1), stripFrom = new Float64Array(count);
  const open = (left: number, right: number, y: number) => {
    stripEnd[left] = right;
    stripBegin[right] = left;
    stripFrom[left] = y;
  };
  /** Writes the strip that begins at a piece up to this height; it is over then. */
  const close = (left: number, y: number) => {
    const right = stripEnd[left]!;
    if (right < 0) return;
    trapezoid(left, right, stripFrom[left]!, y);
    stripEnd[left] = -1;
    if (stripBegin[right] === left) stripBegin[right] = -1;
  };
  /** The outline goes on from one piece to the next: the new one takes the place and the strips of the old one. */
  const follow = (e: number, f: number, y: number) => {
    active[place[e]!] = f;
    place[f] = place[e]!;
    const right = stripEnd[e]!, left = stripBegin[e]!;
    if (right >= 0) {
      close(e, y);
      open(f, right, y);
    } else if (left >= 0) {
      close(left, y);
      open(left, f, y);
    }
  };

  /** Everything at one height where the outline does not simply go on: the list is put in order again and the strips are read off it. */
  const rearrange = (y: number, nextY: number) => {
    let left = 0;
    for (let k = 0; k < crossed; k++) {
      const e = active[k]!;
      if (y1[e]! > y) active[left++] = e;
      else {
        if (stripBegin[e]! >= 0) close(stripBegin[e]!, y);
        close(e, y);
      }
    }
    crossed = left;
    for (const f of begun) {
      if (crossed === active.length) {
        const bigger = new Int32Array(crossed * 2);
        bigger.set(active);
        active = bigger;
      }
      active[crossed++] = f;
    }
    const middle = (y + nextY) / 2;
    for (let k = 0; k < crossed; k++) x[active[k]!] = at(active[k]!, middle);
    for (let k = 1; k < crossed; k++) {
      const e = active[k]!, xe = x[e]!;
      let j = k - 1;
      while (j >= 0 && x[active[j]!]! > xe) {
        active[j + 1] = active[j]!;
        j--;
      }
      active[j + 1] = e;
    }
    let depth = 0;
    let begins = -1;
    for (let k = 0; k < crossed; k++) {
      const e = active[k]!;
      place[e] = k;
      const before = depth;
      depth += turn[e]!;
      if (before === 0) begins = e;
      else {
        if (stripEnd[e]! >= 0) close(e, y); // no strip begins inside the material
        if (depth === 0 && stripEnd[begins] !== e) {
          close(begins, y);
          if (stripBegin[e]! >= 0) close(stripBegin[e]!, y);
          open(begins, e, y);
        }
      }
    }
    // Without the piece that ends it (a gap in the outline) a strip is not drawn on.
    if (depth !== 0 && begins >= 0) close(begins, y);
  };

  const begun: number[] = [], ended: number[] = [], partner: number[] = [];
  let s = 0, t = 0;
  while (t < count) {
    const first = stops[t]!;
    const y = s < count ? Math.min(y0[starts[s]!]!, y1[first]!) : y1[first]!;
    // Nearly always one piece ends here and the next one begins.
    if (s < count && y1[first] === y && y0[starts[s]!] === y && (t + 1 === count || y1[stops[t + 1]!] !== y) && (s + 1 === count || y0[starts[s + 1]!] !== y)) {
      const f = starts[s]!;
      if (x0[f] === x1[first] && turn[f] === turn[first]) {
        follow(first, f, y);
        s++;
        t++;
        continue;
      }
    }
    begun.length = 0;
    ended.length = 0;
    while (s < count && y0[starts[s]!] === y) begun.push(starts[s++]!);
    while (t < count && y1[stops[t]!] === y) ended.push(stops[t++]!);
    const smooth = begun.length === ended.length && begun.length <= FEW && match();
    if (smooth) for (let k = 0; k < ended.length; k++) follow(ended[k]!, partner[k]!, y);
    else if (t < count) rearrange(y, s < count ? Math.min(y0[starts[s]!]!, y1[stops[t]!]!) : y1[stops[t]!]!);
    else for (let k = 0; k < crossed; k++) close(active[k]!, y);
  }
  return out.slice(0, n);

  /** Finds for each piece that ends at a height the one that goes on from its end; false when one of them does not go on. */
  function match(): boolean {
    partner.length = 0;
    const free = begun.slice();
    for (const e of ended) {
      const k = free.findIndex((f) => x0[f] === x1[e] && turn[f] === turn[e]);
      if (k < 0) return false;
      partner.push(free[k]!);
      free.splice(k, 1);
    }
    return true;
  }
}
