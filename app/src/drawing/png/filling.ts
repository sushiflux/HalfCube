// The filling of a view (SceneRaster) as the writers and the screen take it: found by its key, cut to the part that is shown, and packed without loss. Pure.
import { PdfError } from "../pdf/syntax.ts";
import type { PdfInput, SceneRaster, ShadePicture, SheetScene } from "../types.ts";
import { base64, packRows, whiteClearPng } from "./encode.ts";

/** How the bytes of a filling are asked for (PdfInput.shade). */
export type ShadeSource = PdfInput["shade"];

/** Tells the fillings of a file apart: the same picture cut differently is another one. */
export const rasterName = ({ key, part }: SceneRaster): string => (part ? `${key} ${part.left} ${part.top} ${part.columns} ${part.rows}` : key);

const whole = (n: number, least: number): boolean => Number.isInteger(n) && n >= least;

/** The points a mark shows. A file is never written without them: throws when the picture is not there or is not the one the mark was made for. */
export function rasterPoints(mark: SceneRaster, shade: ShadeSource): Pick<ShadePicture, "columns" | "rows" | "rgb"> {
  if (!(mark.width > 0 && mark.height > 0) || ![mark.x, mark.y, mark.width, mark.height].every(Number.isFinite)) throw new PdfError("badScene", "The filling of a view has no size.");
  const picture = shade?.(mark.key);
  if (!picture) throw new PdfError("pending", "The filling of a view is not there.");
  const { columns, rows, rgb } = picture;
  if (!whole(columns, 1) || !whole(rows, 1) || columns !== mark.columns || rows !== mark.rows || rgb.length !== columns * rows * 3) throw new PdfError("badScene", "The filling of a view does not fit its place.");
  const { part } = mark;
  if (!part) return { columns, rows, rgb };
  const inside = whole(part.left, 0) && whole(part.top, 0) && whole(part.columns, 1) && whole(part.rows, 1) && part.left + part.columns <= columns && part.top + part.rows <= rows;
  if (!inside) throw new PdfError("badScene", "A part of a filling lies outside of it.");
  const cut = new Uint8Array(part.columns * part.rows * 3);
  for (let y = 0; y < part.rows; y++) {
    const from = ((part.top + y) * columns + part.left) * 3;
    cut.set(rgb.subarray(from, from + part.columns * 3), y * part.columns * 3);
  }
  return { columns: part.columns, rows: part.rows, rgb: cut };
}

/** The shown points as a PNG file in which the places where nothing lies are clear. */
export function rasterPng(mark: SceneRaster, shade: ShadeSource): Uint8Array {
  const { columns, rows, rgb } = rasterPoints(mark, shade);
  return whiteClearPng(columns, rows, packRows(rgb, columns, rows));
}

const addresses = new WeakMap<ShadePicture, Map<string, string>>();

/**
 * The same as an address the page can show; undefined while the picture is not there. Made once for each picture and kept as long as the picture is: packed
 * fast rather than small, as it stays in memory only.
 */
export function rasterAddress(mark: SceneRaster, shade: ShadeSource): string | undefined {
  const picture = shade?.(mark.key);
  if (!picture || picture.columns !== mark.columns || picture.rows !== mark.rows) return undefined;
  const made = addresses.get(picture) ?? new Map<string, string>();
  addresses.set(picture, made);
  const name = rasterName(mark);
  let address = made.get(name);
  if (address === undefined) {
    const { columns, rows, rgb } = rasterPoints(mark, () => picture);
    made.set(name, (address = `data:image/png;base64,${base64(whiteClearPng(columns, rows, packRows(rgb, columns, rows, 1)))}`));
  }
  return address;
}

/** The pictures the sheets name, as far as they are there, to hand them to a worker. */
export function shadesOf(scenes: readonly Pick<SheetScene, "marks">[], shade: ShadeSource): Map<string, ShadePicture> {
  const found = new Map<string, ShadePicture>();
  for (const { marks } of scenes) {
    for (const mark of marks) {
      if (mark.kind !== "raster" || mark.screenOnly || found.has(mark.key)) continue;
      const picture = shade?.(mark.key);
      if (picture) found.set(mark.key, picture);
    }
  }
  return found;
}
