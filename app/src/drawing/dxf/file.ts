// The text of a DXF file, AutoCAD R12 (AC1009) in ASCII like the export of a sketch (engine/src/export/export_dxf.cpp): nearly every CAD, CAM, laser and drawing
// program reads it. It holds only fixed words and numbers, never a name or other text of the user. R12 states no unit; the numbers are mm.
import type { FlatPoint } from "../curves.ts";
import { LAYERS, type Layer } from "./clean.ts";
import { DxfError, MAX_COORDINATE_MM } from "./shapes.ts";

export type Entity =
  | { readonly kind: "line"; readonly layer: Layer; readonly start: FlatPoint; readonly end: FlatPoint }
  | { readonly kind: "circle"; readonly layer: Layer; readonly center: FlatPoint; readonly radius: number }
  /** Counter-clockwise from `from` to `to`, in degrees. */
  | { readonly kind: "arc"; readonly layer: Layer; readonly center: FlatPoint; readonly radius: number; readonly from: number; readonly to: number }
  /** `closed`: the last point joins the first and is not repeated in `points`. */
  | { readonly kind: "polyline"; readonly layer: Layer; readonly points: readonly FlatPoint[]; readonly closed: boolean };

/** Colour and line type of the layers, in the order of LAYERS. */
const STYLES = [
  { color: 7, type: "CONTINUOUS" },
  { color: 8, type: "CONTINUOUS" },
  { color: 1, type: "DASHED" },
] as const;

/** A number with a decimal point, never with an exponent, whatever the language of the computer. */
export function real(value: number, decimals = 6): string {
  if (!Number.isFinite(value) || Math.abs(value) > 2 * MAX_COORDINATE_MM) throw new DxfError("badGeometry");
  const text = (Math.abs(value) < 0.5 * 10 ** -decimals ? 0 : value).toFixed(decimals).replace(/0+$/, "");
  return text.endsWith(".") ? `${text}0` : text;
}

/** The file of the entities; `size`: how far they reach from the origin, their lower left corner. */
export function dxfText(entities: readonly Entity[], size: FlatPoint, maxBytes: number): string {
  const out: string[] = [];
  let bytes = 0;
  const put = (code: number, value: string | number): void => {
    const group = `${code}\r\n${value}\r\n`;
    // Everything written here is ASCII: one byte per character.
    bytes += group.length;
    if (bytes > maxBytes) throw new DxfError("tooLarge");
    out.push(group);
  };
  const point = (code: number, p: FlatPoint): void => {
    put(code, real(p.x));
    put(code + 10, real(p.y));
    put(code + 20, "0.0");
  };
  const section = (name: string): void => {
    put(0, "SECTION");
    put(2, name);
  };

  section("HEADER");
  put(9, "$ACADVER");
  put(1, "AC1009");
  put(9, "$EXTMIN");
  point(10, { x: 0, y: 0 });
  put(9, "$EXTMAX");
  point(10, size);
  put(0, "ENDSEC");

  const used = LAYERS.map((name, layer) => ({ name, ...STYLES[layer]! })).filter((_, layer) => entities.some((e) => e.layer === layer));
  const dashed = used.some((l) => l.type === "DASHED");
  section("TABLES");
  put(0, "TABLE");
  put(2, "LTYPE");
  put(70, dashed ? 2 : 1);
  put(0, "LTYPE");
  put(2, "CONTINUOUS");
  put(70, 0);
  put(3, "Solid line");
  put(72, 65);
  put(73, 0);
  put(40, "0.0");
  if (dashed) {
    put(0, "LTYPE");
    put(2, "DASHED");
    put(70, 0);
    put(3, "Dashed line");
    put(72, 65);
    put(73, 2);
    put(40, "4.5");
    put(49, "3.0");
    put(49, "-1.5");
  }
  put(0, "ENDTAB");
  put(0, "TABLE");
  put(2, "LAYER");
  put(70, used.length);
  for (const layer of used) {
    put(0, "LAYER");
    put(2, layer.name);
    put(70, 0);
    put(62, layer.color);
    put(6, layer.type);
  }
  put(0, "ENDTAB");
  put(0, "ENDSEC");

  section("ENTITIES");
  for (const e of entities) {
    const layer = LAYERS[e.layer];
    const begin = (kind: string): void => {
      put(0, kind);
      put(8, layer);
    };
    switch (e.kind) {
      case "line":
        begin("LINE");
        point(10, e.start);
        point(11, e.end);
        break;
      case "circle":
        begin("CIRCLE");
        point(10, e.center);
        put(40, real(e.radius));
        break;
      case "arc":
        begin("ARC");
        point(10, e.center);
        put(40, real(e.radius));
        put(50, real(e.from, 9));
        put(51, real(e.to, 9));
        break;
      case "polyline":
        begin("POLYLINE");
        put(66, 1);
        point(10, { x: 0, y: 0 });
        put(70, e.closed ? 1 : 0);
        for (const p of e.points) {
          put(0, "VERTEX");
          put(8, layer);
          point(10, p);
        }
        put(0, "SEQEND");
        put(8, layer);
        break;
    }
  }
  put(0, "ENDSEC");
  put(0, "EOF");
  return out.join("");
}
