// The measure of the sheet font in the window: the font file of the program (Geist), read like fonts/load.ts reads it, and measured the way the PDF writes it
// (pdf/font.ts), so that screen and paper set every text alike. Loaded once, when the first drawing is opened.
import geistUrl from "../assets/fonts/Geist-Variable.woff2?url";
import type { MeasureText } from "./types.ts";

let loading: Promise<MeasureText> | null = null;

async function load(): Promise<MeasureText> {
  const answer = await fetch(geistUrl);
  if (!answer.ok) throw new Error(`The font file could not be read (${geistUrl}: HTTP ${answer.status}).`);
  const bytes = new Uint8Array(await answer.arrayBuffer());
  // The PDF writer and its font library are only loaded when a drawing is used.
  const { textMeasure } = await import("./pdf/font.ts");
  return textMeasure({ regular: bytes, bold: bytes });
}

export function loadSheetMeasure(): Promise<MeasureText> {
  loading ??= load().catch((error: unknown) => {
    // A later try reads again.
    loading = null;
    throw error;
  });
  return loading;
}
