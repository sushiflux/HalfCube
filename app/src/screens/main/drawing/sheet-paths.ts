// The curves of a stroke of a sheet as SVG path data, in the millimetres of the scene. The curves are walked by the same writer the PDF uses
// (drawing/pdf/path.ts), so joins, closed loops, dots and splines come out on the screen exactly as on paper.
import type { FlatCurve, FlatPoint } from "../../../drawing/curves.ts";
import { PathWriter } from "../../../drawing/pdf/path.ts";

export interface SheetPath {
  /** The data of one path element; "" when the stroke holds only dots. */
  readonly d: string;
  /** Curves that are a point: drawn as round dots, as wide as the line. */
  readonly dots: readonly FlatPoint[];
}

/** One operator of the writer ("12 4 m", "h", "1 2 3 4 5 6 c") as SVG path data. */
function command(operator: string): string {
  const parts = operator.split(" ");
  const name = parts.pop()!;
  return name === "h" ? "Z" : `${name.toUpperCase()}${parts.join(" ")}`;
}

export function sheetPath(curves: readonly FlatCurve[]): SheetPath {
  const out: string[] = [];
  const writer = new PathWriter(out);
  for (const curve of curves) writer.add(curve);
  writer.close();
  return { d: out.map(command).join(""), dots: writer.dots };
}

/** A filled shape with straight sides. */
export const polygonPath = (points: readonly FlatPoint[]): string => (points.length < 3 ? "" : `M${points.map((p) => `${p.x} ${p.y}`).join("L")}Z`);
