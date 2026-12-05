// The reader of line patterns in screenshots (tests/e2e/support/dash-pattern.ts) on pictures made here: a dashed line stays dashed when one
// pixel of an anti-aliased dash comes out as the colour of the background (a measurement that read a dashed construction line as dash-dot).
import { describe, expect, it } from "vitest";
import { patternOf, runsAlong } from "../../e2e/support/dash-pattern.ts";
import type { HostShot } from "../../e2e/support/viewport.ts";

const SCALE = 2;

/** A white picture with a black horizontal line of the given stretches (device pixels, [from, to)), two pixels thick, and holes (single columns left white). */
function shotOf(stretches: [number, number][], holes: number[] = []): HostShot {
  const width = 600, height = 60;
  const data = new Uint8Array(width * height * 4).fill(255);
  for (const [from, to] of stretches) {
    for (let x = from; x < to; x++) {
      if (holes.includes(x)) continue;
      for (const y of [29, 30]) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
    }
  }
  return { image: { width, height, data }, scale: SCALE, box: { x: 0, y: 0, width: width / SCALE, height: height / SCALE }, at: (p) => ({ x: p.x * SCALE, y: p.y * SCALE }) };
}

/** Dashes of 16 device pixels with gaps of 10 (8 and 5 CSS px, what the construction line is drawn with), from x = 20. */
const dashes = (): [number, number][] => Array.from({ length: 20 }, (_, i) => [20 + i * 26, 36 + i * 26] as [number, number]);

const read = (shot: HostShot) => runsAlong(shot, { x: 10, y: 15 }, { x: 290, y: 15 });

describe("reading the pattern of a line in a picture", () => {
  it("a dashed line is dashed, a solid one solid, a dash-dot one dash-dot", () => {
    expect(patternOf(read(shotOf(dashes())))).toBe("dashed");
    expect(patternOf(read(shotOf([[20, 560]])))).toBe("solid");
    const dashDot = Array.from({ length: 10 }, (_, i) => [[20 + i * 52, 52 + i * 52], [62 + i * 52, 66 + i * 52]] as [number, number][]).flat();
    expect(patternOf(read(shotOf(dashDot)))).toBe("dashdot");
  });

  it("a dashed line stays dashed when one pixel of a dash reads as background", () => {
    const shot = shotOf(dashes(), [20 + 4 * 26 + 6]);
    const runs = read(shot);
    expect(runs.ink.every((length) => length === 8)).toBe(true);
    expect(patternOf(runs)).toBe("dashed");
  });

  it("a gap of its own width is still a gap", () => {
    const runs = read(shotOf(dashes()));
    expect(runs.gap.every((length) => length === 5)).toBe(true);
  });
});
