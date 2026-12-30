// A grid over short straight pieces, so that "what lies near this place" does not look at every line of a large view.
import type { FlatPoint } from "../curves.ts";
import { fromSegment } from "./shapes.ts";

export interface Piece {
  readonly a: FlatPoint;
  readonly b: FlatPoint;
  /** Whatever the caller tells the pieces apart by. */
  readonly of: number;
}

/** The pieces in the cells they pass through. */
export class Grid {
  private readonly cells = new Map<number, Map<number, Piece[]>>();
  private readonly cell: number;
  private lowColumn = Infinity;
  private highColumn = -Infinity;
  private lowRow = Infinity;
  private highRow = -Infinity;

  /** `extent`: how far the view reaches; `count`: how many pieces to expect. */
  constructor(extent: number, count: number) {
    this.cell = Math.max(extent / Math.min(512, Math.max(16, Math.sqrt(count))), 0.05);
  }

  private index(value: number): number {
    return Math.floor(value / this.cell);
  }

  /** The cells a straight line from a to b passes through, widened by reach: column by column, the lowest and highest row. */
  private *cross(a: FlatPoint, b: FlatPoint, reach: number): Iterable<readonly [column: number, bottom: number, top: number]> {
    const [left, right] = a.x <= b.x ? [a, b] : [b, a];
    const width = right.x - left.x;
    const yAt = (x: number): number => left.y + ((right.y - left.y) * (Math.max(left.x, Math.min(right.x, x)) - left.x)) / width;
    const last = this.index(right.x + reach);
    for (let column = this.index(left.x - reach); column <= last; column++) {
      // The part of the line within this column; a vertical one is there in full.
      const y0 = width === 0 ? left.y : yAt(column * this.cell - reach);
      const y1 = width === 0 ? right.y : yAt((column + 1) * this.cell + reach);
      yield [column, this.index(Math.min(y0, y1) - reach), this.index(Math.max(y0, y1) + reach)];
    }
  }

  add(piece: Piece, reach: number): void {
    for (const [column, bottom, top] of this.cross(piece.a, piece.b, reach)) {
      let rows = this.cells.get(column);
      if (!rows) this.cells.set(column, (rows = new Map()));
      for (let row = bottom; row <= top; row++) {
        const list = rows.get(row);
        if (list) list.push(piece);
        else rows.set(row, [piece]);
      }
      this.lowColumn = Math.min(this.lowColumn, column);
      this.highColumn = Math.max(this.highColumn, column);
      this.lowRow = Math.min(this.lowRow, bottom);
      this.highRow = Math.max(this.highRow, top);
    }
  }

  /** Pieces that may lie within the reach they were added with of the line from a to b (or of the point a); one can come more than once. */
  *near(a: FlatPoint, b: FlatPoint = a): Iterable<Piece> {
    for (const [column, bottom, top] of this.cross(a, b, 0)) {
      const rows = this.cells.get(column);
      if (!rows) continue;
      for (let row = bottom; row <= top; row++) yield* rows.get(row) ?? [];
    }
  }

  /** Whether some piece is within `reach` of p (the reach the pieces were added with, or less). */
  covers(p: FlatPoint, reach: number, except?: number): boolean {
    for (const piece of this.near(p)) if (piece.of !== except && fromSegment(p, piece.a, piece.b) <= reach) return true;
    return false;
  }

  /**
   * Whether a straight ray from p, along x or y in one direction, meets a piece further than `gap` away. Pieces of `own` that run along the ray do not count: a line
   * does not stand in its own way.
   */
  blocked(p: FlatPoint, axis: "x" | "y", sign: 1 | -1, gap: number, own: number): boolean {
    const across = axis === "x" ? "y" : "x";
    const from = this.index(p[axis]);
    const end = sign > 0 ? (axis === "x" ? this.highColumn : this.highRow) : axis === "x" ? this.lowColumn : this.lowRow;
    const fixed = this.index(p[across]);
    for (let i = from; sign > 0 ? i <= end : i >= end; i += sign) {
      const list = axis === "x" ? this.cells.get(i)?.get(fixed) : this.cells.get(fixed)?.get(i);
      for (const { a, b, of } of list ?? []) {
        const low = Math.min(a[across], b[across]);
        const high = Math.max(a[across], b[across]);
        if (p[across] < low - 1e-9 || p[across] > high + 1e-9) continue;
        const along = high - low <= 1e-9;
        if (along && of === own) continue;
        const at = along ? (sign > 0 ? Math.max(a[axis], b[axis]) : Math.min(a[axis], b[axis])) : a[axis] + ((b[axis] - a[axis]) * (p[across] - a[across])) / (b[across] - a[across]);
        if ((at - p[axis]) * sign > gap) return true;
      }
    }
    return false;
  }
}
