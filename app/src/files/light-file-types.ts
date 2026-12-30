// The contract for the pictures that give the light of a rendered picture (.hdr, .exr) between the desktop main process (desktop/src/files/light-ipc.ts) and the page
// (app/src/surroundings/): the page asks to open one, the user chooses it in the system's own dialog, and the page gets its bytes and its name. It never names a path.
import { branding } from "../branding.ts";
import { MAX_LIGHT_FILE_BYTES } from "../surroundings/limits.ts";
import type { DialogLabels, FileError } from "./types.ts";

export const IPC_LIGHT_OPEN = `${branding.slug}:light-open`;

/** Lower case, with the dot. */
export const LIGHT_FILE_EXTENSIONS = [".hdr", ".exr"] as const;

export { MAX_LIGHT_FILE_BYTES };

export interface LightOpenRequest {
  labels?: DialogLabels;
}

export type LightOpenResult =
  | { kind: "opened"; displayName: string; bytes: Uint8Array }
  /** The user closed the dialog without choosing a file. */
  | { kind: "cancelled" }
  /** It has another extension and was not read. */
  | { kind: "other"; displayName: string }
  /** The file could not be read (HC-FILE-001) or is too large (HC-FILE-002). The error carries the name of the file only, never its folder. */
  | { kind: "error"; error: FileError };

export interface LightFileBridge {
  open(request?: LightOpenRequest): Promise<LightOpenResult>;
}
