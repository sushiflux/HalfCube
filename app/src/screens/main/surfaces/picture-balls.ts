// The balls of the user's own pictures: each is computed once and kept as the small picture it is. The full picture is asked for exactly once and one at a time, because a
// few large ones are more than the program keeps unpacked: a tile that asked again whenever another picture becomes ready would push out the others, and they it.
import type { SurfacePictures } from "../../../materials/surface-pictures.ts";
import { pictureBall } from "./picture-ball.ts";

type Ball = Uint8ClampedArray<ArrayBuffer>;
interface Asked {
  readonly checksum: string;
  readonly px: number;
}
/** What the tiles need of the pictures of the document. */
export type BallPictures = Pick<SurfacePictures, "all" | "onReady">;

/** More than one project can name; the oldest go first. */
const KEEP_BALLS = 512;
const keyOf = ({ checksum, px }: Asked): string => `${checksum}/${px}`;

export class PictureBalls {
  private readonly pictures: BallPictures;
  private readonly balls = new Map<string, Ball>();
  private readonly queue = new Map<string, Asked>();
  /** Those whose file is not there or is no picture: they are tried again when something new has come. */
  private readonly missing = new Map<string, Asked>();
  private readonly listeners = new Set<() => void>();
  private working = false;
  /** Counts what became ready, for one that comes while its picture is being looked for. */
  private news = 0;

  constructor(pictures: BallPictures) {
    this.pictures = pictures;
    pictures.onReady(() => {
      this.news++;
      if (this.missing.size === 0) return;
      const again = [...this.missing.values()];
      this.missing.clear();
      for (const asked of again) this.ask(asked.checksum, asked.px);
    });
  }

  /** The ball in RGBA, `px` wide and high; null: it was not asked for, is not ready, or there is no such picture. The same object every time. */
  get = (checksum: string, px: number): Ball | null => this.balls.get(keyOf({ checksum, px })) ?? null;

  /** Has the ball made, unless it is there or on its way. subscribe() tells when it is ready. */
  ask(checksum: string, px: number): void {
    const asked: Asked = { checksum, px }, key = keyOf(asked);
    if (this.balls.has(key) || this.queue.has(key) || this.missing.has(key)) return;
    this.queue.set(key, asked);
    if (!this.working) void this.work();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  private async work(): Promise<void> {
    this.working = true;
    for (let next = this.queue.entries().next(); !next.done; next = this.queue.entries().next()) {
      const [key, asked] = next.value, { news } = this;
      // oxlint-disable-next-line no-await-in-loop -- one full picture at a time in the memory
      const pixels = (await this.pictures.all([asked.checksum]).catch(() => null))?.get(asked.checksum);
      this.queue.delete(key);
      if (pixels) this.keep(key, pictureBall(pixels, asked.px));
      else (news === this.news ? this.missing : this.queue).set(key, asked);
    }
    this.working = false;
  }

  private keep(key: string, ball: Ball): void {
    this.balls.set(key, ball);
    for (const old of this.balls.keys()) {
      if (this.balls.size <= KEEP_BALLS) break;
      this.balls.delete(old);
    }
    for (const listener of [...this.listeners]) listener();
  }
}

const made = new WeakMap<BallPictures, PictureBalls>();

/** The balls of these pictures: the same for the panel and the dialog. */
export function ballsOf(pictures: BallPictures): PictureBalls {
  const known = made.get(pictures);
  if (known) return known;
  const balls = new PictureBalls(pictures);
  made.set(pictures, balls);
  return balls;
}
