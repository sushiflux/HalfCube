// How long the last picture of a quality and size took on this PC, since the program started: what the time of the next ones is estimated from.
import type { RenderSize } from "./generated/protocol.ts";
import type { RenderQuality } from "./output.ts";

const keyOf = (quality: RenderQuality, { width, height }: Readonly<RenderSize>): string => `${quality}/${width}x${height}`;

export class PictureTimes {
  private readonly seconds = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  secondsOf = (quality: RenderQuality, size: Readonly<RenderSize>): number | null => this.seconds.get(keyOf(quality, size)) ?? null;

  add(quality: RenderQuality, size: Readonly<RenderSize>, seconds: number): void {
    if (!(seconds > 0)) return;
    this.seconds.set(keyOf(quality, size), seconds);
    for (const l of [...this.listeners]) l();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }
}
