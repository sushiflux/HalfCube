// The own logo of the user (settings page "Zeichnungen"), kept in the data folder of the program. The contract between the desktop main process
// (desktop/src/files/drawing-logo.ts) and the page. The page never names a path.
import { branding } from "../branding.ts";

export const IPC_LOGO_LOAD = `${branding.slug}:drawing-logo-load`;
export const IPC_LOGO_SAVE = `${branding.slug}:drawing-logo-save`;
export const IPC_LOGO_REMOVE = `${branding.slug}:drawing-logo-remove`;

/** `message`: the system's own words, for the details of an error. */
export type DrawingLogoResult = { ok: true } | { ok: false; message: string };

export interface DrawingLogoBridge {
  /** The bytes of the logo, a PNG or JPEG file; null: there is none. */
  load(): Promise<Uint8Array | null>;
  save(bytes: Uint8Array): Promise<DrawingLogoResult>;
  remove(): Promise<DrawingLogoResult>;
}
