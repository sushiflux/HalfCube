// What the screen needs to set the letters of a sheet like the PDF does: which characters the sheet font has, how wide each is, and the check line at the lower
// edge. The font code of the PDF writer is only loaded when a drawing is shown.
import geistUrl from "../../../assets/fonts/Geist-Variable.woff2?url";
import type { SheetItem } from "../../../drawing/pdf/font.ts";
import type { SceneMark, SheetScene } from "../../../drawing/types.ts";

export interface SheetPens {
  /** The letters of a text, with their widths in font units. */
  letters(text: string, bold: boolean): readonly SheetItem[];
  readonly unitsPerEm: number;
  readonly capHeight: number;
  /** The weights of the variable font for both kinds of text. */
  readonly weights: { readonly regular: number; readonly bold: number };
  /** The line of 50 mm that shows whether a print is in true size. */
  checkMark(scene: Pick<SheetScene, "width" | "height" | "marks" | "noCheckLine">): readonly SceneMark[];
}

let loading: Promise<SheetPens> | null = null;

async function load(): Promise<SheetPens> {
  const answer = await fetch(geistUrl);
  if (!answer.ok) throw new Error(`The font file could not be read (${geistUrl}: HTTP ${answer.status}).`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  const [{ sheetFont, layoutSheetText, SHEET_FONT_WEIGHTS }, { checkMark }] = await Promise.all([import("../../../drawing/pdf/font.ts"), import("../../../drawing/pdf/write.ts")]);
  const regular = sheetFont(bytes, false);
  return {
    letters: (text, bold) => layoutSheetText(bold ? sheetFont(bytes, true) : regular, text).items,
    unitsPerEm: regular.unitsPerEm,
    capHeight: regular.capHeight,
    weights: SHEET_FONT_WEIGHTS,
    checkMark,
  };
}

export function loadSheetPens(): Promise<SheetPens> {
  loading ??= load().catch((error: unknown) => {
    // A later try reads again.
    loading = null;
    throw error;
  });
  return loading;
}
