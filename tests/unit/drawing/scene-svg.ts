// A scene as an SVG picture, so that a sheet can be looked at without the program. Test help only.
import type { FlatCurve, FlatPoint } from "../../../app/src/drawing/curves.ts";
import { rasterAddress, type ShadeSource } from "../../../app/src/drawing/png/filling.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";

/** Capital height of the sheet font as a part of its size. */
const CAPITALS = 0.71;

const n = (value: number): string => String(Math.round(value * 1000) / 1000);
const at = (p: FlatPoint): string => `${n(p.x)} ${n(p.y)}`;

/** The SVG sweep flag and whether the arc is the long way round, as the eye sees the sheet. */
export function arcFlags(center: FlatPoint, start: FlatPoint, end: FlatPoint, clockwise: boolean): { large: 0 | 1; sweep: 0 | 1; degrees: number } {
  const a = Math.atan2(start.y - center.y, start.x - center.x), b = Math.atan2(end.y - center.y, end.x - center.x);
  const turned = (((clockwise ? b - a : a - b) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return { large: turned > Math.PI + 1e-9 ? 1 : 0, sweep: clockwise ? 1 : 0, degrees: (turned * 180) / Math.PI };
}

function path(curve: FlatCurve): string {
  switch (curve.kind) {
    case "point":
      return "";
    case "line":
      return `M ${at(curve.start)} L ${at(curve.end)}`;
    case "circle": {
      const { center: c, radius: r } = curve;
      return `M ${n(c.x - r)} ${n(c.y)} a ${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0 a ${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
    }
    case "arc": {
      const { large, sweep } = arcFlags(curve.center, curve.start, curve.end, !!curve.clockwise);
      return `M ${at(curve.start)} A ${n(curve.radius)} ${n(curve.radius)} 0 ${large} ${sweep} ${at(curve.end)}`;
    }
    case "ellipse": {
      const { center: c, major: m, longRadius: r, shortRadius: s } = curve;
      const turn = n((Math.atan2(m.y, m.x) * 180) / Math.PI);
      return `M ${n(c.x - m.x * r)} ${n(c.y - m.y * r)} A ${n(r)} ${n(s)} ${turn} 1 0 ${n(c.x + m.x * r)} ${n(c.y + m.y * r)} A ${n(r)} ${n(s)} ${turn} 1 0 ${n(c.x - m.x * r)} ${n(c.y - m.y * r)}`;
    }
    case "ellipseArc": {
      const turn = n((Math.atan2(curve.major.y, curve.major.x) * 180) / Math.PI);
      const { large, sweep } = arcFlags(curve.center, curve.start, curve.end, !!curve.clockwise);
      return `M ${at(curve.start)} A ${n(curve.longRadius)} ${n(curve.shortRadius)} ${turn} ${large} ${sweep} ${at(curve.end)}`;
    }
    case "spline":
      return `M ${curve.poles.map(at).join(" L ")}`;
  }
}

const escaped = (value: string): string => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** `pixels`: of one millimetre. `shade`: the fillings of views; without one a filling is a grey box. */
export function sceneSvg(scene: SheetScene, font: Uint8Array, pixels = 4, shade?: ShadeSource): string {
  const parts = scene.marks.map((mark) => {
    if (mark.kind === "stroke")
      return `<path d="${mark.curves.map(path).join(" ")}" fill="none" stroke="#000" stroke-width="${n(mark.width)}"${mark.dash ? ` stroke-dasharray="${mark.dash.join(" ")}"` : ""}/>`;
    if (mark.kind === "fill") return `<polygon points="${mark.points.map(at).join(" ")}" fill="#000"/>`;
    if (mark.kind === "raster") {
      const box = `x="${n(mark.x)}" y="${n(mark.y)}" width="${n(mark.width)}" height="${n(mark.height)}"`;
      const source = rasterAddress(mark, shade);
      return source ? `<image ${box} preserveAspectRatio="none" href="${source}"/>` : `<rect ${box} fill="#ddd"/>`;
    }
    if (mark.kind === "image") return `<rect x="${n(mark.x)}" y="${n(mark.y)}" width="${n(mark.width)}" height="${n(mark.height)}" fill="#ddd"/>`;
    const turn = mark.upright ? ` transform="rotate(-90 ${at(mark.at)})"` : "";
    return `<text x="${n(mark.at.x)}" y="${n(mark.at.y)}" font-size="${n(mark.height / CAPITALS)}" text-anchor="${mark.anchor}" font-weight="${mark.bold ? 600 : 450}"${turn}${mark.screenOnly ? ' fill="#b00"' : ""}>${escaped(mark.text)}</text>`;
  });
  const face = `@font-face{font-family:sheet;src:url(data:font/woff2;base64,${Buffer.from(font).toString("base64")})}text{font-family:sheet;font-variant-numeric:normal;font-kerning:none}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(scene.width * pixels)}" height="${n(scene.height * pixels)}" viewBox="0 0 ${n(scene.width)} ${n(scene.height)}"><style>${face}</style><rect width="100%" height="100%" fill="#fff"/>\n${parts.join("\n")}\n</svg>\n`;
}
