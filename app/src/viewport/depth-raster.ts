// A small software depth buffer for the selection: which parts of the scene can the user see? The bodies' triangles are drawn into a
// coarse grid of cells (CSS pixels, a few per cell) with their view depth; a point of a face, an edge or a sketch line is visible when
// nothing is clearly in front of it in its cell. Pure (no three.js, no DOM), the same on every graphics backend, tested in Node.
//
// Depth is the distance along the viewing direction (mm). In perspective 1 / depth is affine on the screen, in an orthographic view the
// depth itself is, so a triangle is interpolated exactly in both. A triangle that reaches behind the camera is left out (the caller
// clips or skips it); the buffer never invents depth it was not given.

/** The most cells the grid may have; a bigger view gets bigger cells (a cell is one value of depth and one of slope). */
export const DEFAULT_MAX_CELLS = 360_000;
/** A point is at most about this many cells from the centre of the cell it falls in (0.71 is the corner), so the winner's slope allows for that much. */
const SLOPE_REACH = 0.8;

export class DepthRaster {
  /** Edge of a cell in CSS pixels (1 for a small view, more for a big one). */
  readonly cell: number;
  readonly columns: number;
  readonly rows: number;
  /** The nearest depth in each cell (Infinity = nothing drawn there). */
  readonly depth: Float32Array;
  /** How much the winning triangle's depth changes per CSS pixel, so a point on that triangle but off the cell centre is not "behind" it. */
  readonly slope: Float32Array;
  private readonly orthographic: boolean;

  constructor(width: number, height: number, orthographic: boolean, maxCells = DEFAULT_MAX_CELLS) {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.cell = Math.max(1, Math.ceil(Math.sqrt((w * h) / maxCells)));
    this.columns = Math.max(1, Math.ceil(w / this.cell));
    this.rows = Math.max(1, Math.ceil(h / this.cell));
    this.depth = new Float32Array(this.columns * this.rows).fill(Infinity);
    this.slope = new Float32Array(this.columns * this.rows);
    this.orthographic = orthographic;
  }

  /** Draws one triangle given by its screen corners (CSS px) and the view depth at each (> 0). Two-sided; degenerate triangles draw nothing. */
  drawTriangle(ax: number, ay: number, ad: number, bx: number, by: number, bd: number, cx: number, cy: number, cd: number): void {
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!Number.isFinite(area) || Math.abs(area) < 1e-9) return;
    const cell = this.cell;
    const minC = Math.max(0, Math.floor((Math.min(ax, bx, cx) - cell / 2) / cell));
    const maxC = Math.min(this.columns - 1, Math.ceil((Math.max(ax, bx, cx) - cell / 2) / cell));
    const minR = Math.max(0, Math.floor((Math.min(ay, by, cy) - cell / 2) / cell));
    const maxR = Math.min(this.rows - 1, Math.ceil((Math.max(ay, by, cy) - cell / 2) / cell));
    if (minC > maxC || minR > maxR) return;
    const ortho = this.orthographic;
    const qa = ortho ? ad : 1 / ad;
    const qb = ortho ? bd : 1 / bd;
    const qc = ortho ? cd : 1 / cd;
    const inv = 1 / area;
    // q is affine on the screen: q(x, y) = qa + gx * (x - ax) + gy * (y - ay).
    const gx = ((qb - qa) * (cy - ay) - (qc - qa) * (by - ay)) * inv;
    const gy = ((qc - qa) * (bx - ax) - (qb - qa) * (cx - ax)) * inv;
    const sign = area > 0 ? 1 : -1;
    for (let r = minR; r <= maxR; r++) {
      const py = (r + 0.5) * cell;
      for (let c = minC; c <= maxC; c++) {
        const px = (c + 0.5) * cell;
        // Edge functions (all of the same sign inside; a small slack keeps the shared border of two triangles gap-free).
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * sign;
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * sign;
        const w2 = ((ax - px) * (by - py) - (ay - py) * (bx - px)) * sign;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const q = qa + gx * (px - ax) + gy * (py - ay);
        if (!(q > 0)) continue;
        const d = ortho ? q : 1 / q;
        const i = r * this.columns + c;
        if (d < this.depth[i]!) {
          this.depth[i] = d;
          this.slope[i] = ortho ? Math.abs(gx) + Math.abs(gy) : (Math.abs(gx) + Math.abs(gy)) * d * d;
        }
      }
    }
  }

  /** The depth stored under the pixel (x, y), Infinity where nothing was drawn or the pixel lies outside the grid. */
  depthAt(x: number, y: number): number {
    const c = Math.floor(x / this.cell);
    const r = Math.floor(y / this.cell);
    if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) return Infinity;
    return this.depth[r * this.columns + c]!;
  }

  /**
   * True when a point at pixel (x, y) with view depth `d` lies behind what was drawn there: farther than the stored depth plus `epsilon`
   * (mm; an edge lies on its face and must not count as hidden by it) plus the slope allowance for a point that is not at the cell centre.
   */
  occluded(x: number, y: number, d: number, epsilon: number): boolean {
    const c = Math.floor(x / this.cell);
    const r = Math.floor(y / this.cell);
    if (c < 0 || r < 0 || c >= this.columns || r >= this.rows) return false;
    const i = r * this.columns + c;
    const stored = this.depth[i]!;
    if (stored === Infinity) return false;
    return d > stored + epsilon + this.slope[i]! * this.cell * SLOPE_REACH;
  }
}
