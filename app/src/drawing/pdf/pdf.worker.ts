// Writes a PDF beside the page, so that a sheet with very many lines does not hold the window up.
import type { PdfInput, ShadePicture } from "../types.ts";
import { PdfError, writeSheetPdf, type PdfOptions, type SheetPdf } from "./write.ts";

/** A PdfInput without its functions: the pictures and fillings the sheet names are handed over with it. */
export interface PdfRequest {
  readonly input: Omit<PdfInput, "picture" | "shade">;
  readonly pictures: ReadonlyMap<string, Uint8Array>;
  readonly shades?: ReadonlyMap<string, ShadePicture>;
  readonly options: PdfOptions;
}

export type PdfAnswer = { readonly ok: true; readonly result: SheetPdf } | { readonly ok: false; readonly code: PdfError["code"] | undefined; readonly error: string };

const scope = globalThis as unknown as {
  addEventListener(type: "message", listener: (event: MessageEvent<PdfRequest>) => void): void;
  postMessage(message: PdfAnswer, transfer: Transferable[]): void;
};

scope.addEventListener("message", ({ data }) => {
  try {
    const result = writeSheetPdf({ ...data.input, picture: (checksum) => data.pictures.get(checksum), shade: (key) => data.shades?.get(key) }, data.options);
    scope.postMessage({ ok: true, result }, [result.bytes.buffer as ArrayBuffer]);
  } catch (error) {
    scope.postMessage({ ok: false, code: error instanceof PdfError ? error.code : undefined, error: error instanceof Error ? error.message : String(error) }, []);
  }
});
