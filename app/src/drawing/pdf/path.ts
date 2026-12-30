// The curves of a stroke as path operators, in the coordinates of the scene (mm, y down). Curves that follow each other are joined into one path, so a dash
// pattern runs on across them and corners are joined instead of capped.
import type { FlatCurve, FlatPoint } from "../curves.ts";
import { splineCubics, TOLERANCE_MM } from "./spline.ts";
import { num, PdfError } from "./syntax.ts";

/** Two ends closer than this are one point. */
const SAME_MM = 1e-6;
/** An arc whose ends are closer than this is that point, not a whole circle: a whole circle is a "circle" of its own. */
const NO_ARC_MM = 1e-7;
/** The radial error of a cubic over a quarter circle is this part of the radius; it falls with the sixth power of the angle. */
const QUARTER_ERROR = 2.73e-4;

/** The widest angle one cubic may span so that it stays within half the tolerance of a circle or ellipse of this size. */
export function widestStep(radius: number): number {
  const eighth = Math.PI / 4;
  return Math.min(eighth, (Math.PI / 2) * (TOLERANCE_MM / 2 / (QUARTER_ERROR * radius)) ** (1 / 6));
}

export class PathWriter {
  private readonly out: string[];
  private x = 0;
  private y = 0;
  private startX = 0;
  private startY = 0;
  private open = false;
  /** Points that are curves of their own; a butt cap draws nothing of a path without length, so they are drawn apart. */
  readonly dots: FlatPoint[] = [];

  constructor(out: string[]) {
    this.out = out;
  }

  private from(x: number, y: number): void {
    if (this.open && Math.abs(x - this.x) <= SAME_MM && Math.abs(y - this.y) <= SAME_MM) return;
    this.close();
    this.out.push(`${num(x)} ${num(y)} m`);
    this.x = this.startX = x;
    this.y = this.startY = y;
    this.open = true;
  }

  private line(x: number, y: number): void {
    this.out.push(`${num(x)} ${num(y)} l`);
    this.x = x;
    this.y = y;
  }

  private cubic(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void {
    this.out.push(`${num(x1)} ${num(y1)} ${num(x2)} ${num(y2)} ${num(x)} ${num(y)} c`);
    this.x = x;
    this.y = y;
  }

  /** Ends the current chain; one that came back to its start is closed, so its last corner is joined too. */
  close(): void {
    if (this.open && Math.abs(this.x - this.startX) <= SAME_MM && Math.abs(this.y - this.startY) <= SAME_MM) this.out.push("h");
    this.open = false;
  }

  /** A piece of an ellipse from parameter t over `sweep`, with the long axis along (mx, my) and the short one a quarter turn further. */
  private conic(center: FlatPoint, mx: number, my: number, a: number, b: number, t: number, sweep: number): void {
    const count = Math.max(1, Math.ceil(Math.abs(sweep) / widestStep(Math.max(a, b))));
    if (!Number.isFinite(count) || count > 1e4) throw new PdfError("badScene", "A circle of the sheet is far larger than any paper.");
    const step = sweep / count;
    const k = (4 / 3) * Math.tan(step / 4);
    const at = (u: number, v: number): [number, number] => [center.x + a * u * mx - b * v * my, center.y + a * u * my + b * v * mx];
    let c = Math.cos(t);
    let s = Math.sin(t);
    this.from(...at(c, s));
    for (let i = 1; i <= count; i++) {
      const c2 = Math.cos(t + step * i);
      const s2 = Math.sin(t + step * i);
      this.cubic(...at(c - k * s, s + k * c), ...at(c2 + k * s2, s2 - k * c2), ...at(c2, s2));
      c = c2;
      s = s2;
    }
  }

  /**
   * An arc of a circle or ellipse from the point `start` to the point `end`. `clockwise` is meant as the eye sees the sheet; with y pointing down that is the
   * direction in which the angle grows.
   */
  private arc(center: FlatPoint, mx: number, my: number, a: number, b: number, start: FlatPoint, end: FlatPoint, clockwise: boolean): void {
    if (Math.hypot(end.x - start.x, end.y - start.y) <= NO_ARC_MM) {
      this.from(start.x, start.y);
      this.line(end.x, end.y);
      return;
    }
    const angle = (p: FlatPoint): number => {
      const dx = p.x - center.x;
      const dy = p.y - center.y;
      return Math.atan2((-dx * my + dy * mx) / b, (dx * mx + dy * my) / a);
    };
    const t = angle(start);
    const turn = 2 * Math.PI;
    let sweep = (angle(end) - t) % turn;
    if (clockwise && sweep <= 0) sweep += turn;
    if (!clockwise && sweep >= 0) sweep -= turn;
    this.conic(center, mx, my, a, b, t, sweep);
  }

  add(curve: FlatCurve): void {
    const radius = (r: number): number => {
      if (!(r > 0) || !Number.isFinite(r)) throw new PdfError("badScene", `A curve of the sheet has the radius ${r}.`);
      return r;
    };
    const axis = (major: FlatPoint): [number, number] => {
      const length = Math.hypot(major.x, major.y);
      if (!(length > 0) || !Number.isFinite(length)) throw new PdfError("badScene", "An ellipse of the sheet has no axis.");
      return [major.x / length, major.y / length];
    };
    switch (curve.kind) {
      case "point":
        this.dots.push(curve.at);
        return;
      case "line":
        this.from(curve.start.x, curve.start.y);
        this.line(curve.end.x, curve.end.y);
        return;
      case "circle": {
        // The circle of a detail can be so small that nothing of it is left at the scale of the sheet.
        if (curve.radius === 0) {
          this.dots.push(curve.center);
          return;
        }
        const r = radius(curve.radius);
        this.close();
        this.conic(curve.center, 1, 0, r, r, 0, 2 * Math.PI);
        this.close();
        return;
      }
      case "arc": {
        const r = radius(curve.radius);
        this.arc(curve.center, 1, 0, r, r, curve.start, curve.end, curve.clockwise === true);
        return;
      }
      case "ellipse":
        this.close();
        this.conic(curve.center, ...axis(curve.major), radius(curve.longRadius), radius(curve.shortRadius), 0, 2 * Math.PI);
        this.close();
        return;
      case "ellipseArc":
        this.arc(curve.center, ...axis(curve.major), radius(curve.longRadius), radius(curve.shortRadius), curve.start, curve.end, curve.clockwise === true);
        return;
      case "spline":
        for (const [x0, y0, x1, y1, x2, y2, x3, y3] of splineCubics(curve)) {
          this.from(x0, y0);
          this.cubic(x1, y1, x2, y2, x3, y3);
        }
        return;
    }
  }
}
