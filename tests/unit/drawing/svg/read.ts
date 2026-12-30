// Reads back the SVG of a sheet for its tests: the drawn elements in order, with the path data as segments like those the PDF reader gives.
import type { Point, Segment } from "../pdf/read.ts";

export interface SvgPath {
  readonly fill: boolean;
  readonly width: number | undefined;
  readonly dash: number[];
  readonly segments: Segment[];
  /** Any quadratic curve: a letter. */
  readonly curvedLetter: boolean;
  readonly d: string;
}

export function segmentsOf(d: string): Segment[] {
  const out: Segment[] = [];
  let at: Point = [0, 0];
  let start: Point = [0, 0];
  for (const [, command, rest] of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    const n = rest!.trim() === "" ? [] : rest!.trim().split(" ").map(Number);
    const points = Array.from({ length: n.length / 2 }, (_, i): Point => [n[2 * i]!, n[2 * i + 1]!]);
    if (command === "M") at = start = points[0]!;
    else if (command === "Z") {
      if (at[0] !== start[0] || at[1] !== start[1]) out.push({ from: at, controls: [], to: start });
      at = start;
    } else if (command === "L") {
      for (const to of points) {
        out.push({ from: at, controls: [], to });
        at = to;
      }
    } else {
      const size = command === "C" ? 3 : 2;
      for (let i = 0; i + size <= points.length; i += size) {
        const to = points[i + size - 1]!;
        out.push({ from: at, controls: points.slice(i, i + size - 1), to });
        at = to;
      }
    }
  }
  return out;
}

export function readSvg(bytes: Uint8Array): { text: string; paths: SvgPath[] } {
  const text = new TextDecoder().decode(bytes);
  const paths = [...text.matchAll(/<path ([^>]*)\/>/g)].map(([, attributes]): SvgPath => {
    const get = (name: string): string | undefined => new RegExp(`(?:^| )${name}="([^"]*)"`).exec(attributes!)?.[1];
    const d = get("d")!;
    const width = get("stroke-width");
    return { fill: get("fill") === "#000", width: width === undefined ? undefined : Number(width), dash: get("stroke-dasharray")?.split(" ").map(Number) ?? [], segments: segmentsOf(d), curvedLetter: d.includes("Q"), d };
  });
  return { text, paths };
}
