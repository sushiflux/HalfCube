// How long a picture still takes. The picture program leaves out the parts of a picture that are clear already, so it gets faster and faster: worked out from
// the mean pace so far the rest would be said three to seven times too long. So the pace itself is followed, how it falls is carried on to the end, and nothing is said
// before that holds. The numbers were measured on pictures of every quality.

/** Two stretches of the way so far are compared, each this many times as long as the one before it. */
const STRETCH = 1.5;
/** The cost of a sample falls with their number to a power; steeper than this it does not go on to the end, for glass and fine edges stay. */
const STEEPEST = 1.1;
/** From this part on the estimate holds; before, the parts that need long cannot be told from the ones that do not. */
const HOLDS_FROM = 0.5;
/** Points before anything can be said, and the time before it (ms). */
const LEAST_POINTS = 4;
const LEAST_MS = 1500;
/** So far two estimates may lie apart to agree. */
const AGREE = 0.2;
/** How long what is said takes to follow the estimates, as a part of the time so far. */
const EASE = 0.1;
/** The denoiser at the end (ms per million pixels). */
const DENOISING_MS = 800;

export class RestTime {
  private readonly points: (readonly [ms: number, part: number])[] = [];
  private readonly tail: number;
  /** The last estimate, and what is said. */
  private before: { ms: number; at: number } | null = null;
  private said: { ms: number; at: number } | null = null;

  constructor(picture: { width: number; height: number; denoise: boolean }) {
    this.tail = picture.denoise ? (DENOISING_MS * picture.width * picture.height) / 1e6 : 0;
  }

  /** The picture is so far (0 to 1) that long after it began (ms). Returns what restAt says then. */
  add(ms: number, part: number): number | null {
    const last = this.points.at(-1);
    if (part > 0 && (!last || (part > last[1] && ms > last[0]))) {
      this.points.push([ms, part]);
      const rest = this.estimate();
      const held = this.restAt(ms), before = this.before;
      this.before = rest === null ? null : { ms: rest, at: ms };
      if (rest === null) return held;
      // One estimate alone may be a little off: two have to agree before the first is said, and later ones are followed gently.
      if (held !== null) this.said = { ms: rest + (held - rest) * Math.exp((last![0] - ms) / (EASE * ms)), at: ms };
      else if (before && Math.abs(before.ms - (ms - before.at) - rest) < AGREE * rest) this.said = this.before;
    }
    return this.restAt(ms);
  }

  /** The rest (ms) at that time after the beginning; null as long as it would be a guess. */
  restAt(ms: number): number | null {
    return this.said ? Math.max(0, this.said.ms - (ms - this.said.at)) : null;
  }

  private estimate(): number | null {
    const { points } = this;
    const [ms, part] = points.at(-1)!;
    if (part < HOLDS_FROM || points.length < LEAST_POINTS || ms < LEAST_MS) return null;
    if (part >= 1) return this.tail;
    const middle = this.timeOf(part / STRETCH), begin = this.timeOf(part / STRETCH ** 2);
    const before = (middle - begin) / (part / STRETCH - part / STRETCH ** 2), now = (ms - middle) / (part - part / STRETCH);
    if (!(before > 0 && now > 0)) return null;
    const falling = Math.min(STEEPEST, Math.max(0, Math.log(before / now) / Math.log(STRETCH)));
    // The cost of a sample, now * (x / middle of the last stretch)^-falling, summed up from here to the end.
    const here = now * STRETCH ** (-falling / 2), times = 1 / part;
    const sum = Math.abs(1 - falling) < 1e-3 ? Math.log(times) : (times ** (1 - falling) - 1) / (1 - falling);
    return here * part * sum + this.tail;
  }

  /** When that part was reached, between the two points around it. */
  private timeOf(part: number): number {
    const i = this.points.findIndex((p) => p[1] >= part);
    const [t1, p1] = this.points[i]!;
    const [t0, p0] = i > 0 ? this.points[i - 1]! : [0, 0];
    return t0 + ((t1 - t0) * (part - p0)) / (p1 - p0);
  }
}
