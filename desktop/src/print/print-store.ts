// What "3D drucken" remembers between runs, owned by the main process alone: the slicers found (looked for once), the program the user
// chose, and a program picked with "Anderes Programm wählen…". It lives in its own file of the data folder (print-slicer.json), never in
// the settings the page can write: the page can name a slicer by its id, but it can never put a program path into what the main process
// starts. A file that cannot be read or does not have this exact shape counts as "nothing remembered".
import { isSlicerId, KNOWN_SLICERS, type KnownSlicerId, type SlicerId } from "../../../app/src/print/print-types.ts";
import { isProgramPath } from "./slicer-detect.ts";

export const PRINT_STORE_FILE = "print-slicer.json";
const VERSION = 1;
/** The file is a few hundred bytes; anything larger is not ours. */
export const MAX_STORE_BYTES = 64 * 1024;

export interface PrintMemory {
  /** The slicers found when the program looked (null: it has not looked yet). */
  detected: { id: KnownSlicerId; path: string }[] | null;
  chosen: SlicerId | null;
  /** The program picked in the file dialog. */
  custom: string | null;
}

export const EMPTY_MEMORY: PrintMemory = { detected: null, chosen: null, custom: null };

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The remembered state of a file's text; EMPTY_MEMORY for anything that is not exactly what serializeMemory writes. */
export function parseMemory(text: string | null, platform: NodeJS.Platform): PrintMemory {
  if (text === null || text.length > MAX_STORE_BYTES) return EMPTY_MEMORY;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return EMPTY_MEMORY;
  }
  if (!isPlain(raw) || raw["version"] !== VERSION) return EMPTY_MEMORY;
  let detected: PrintMemory["detected"] = null;
  if (Array.isArray(raw["detected"])) {
    detected = [];
    for (const item of raw["detected"] as unknown[]) {
      if (!isPlain(item)) return EMPTY_MEMORY;
      const id = item["id"];
      const path = item["path"];
      if (typeof id !== "string" || !(KNOWN_SLICERS as readonly string[]).includes(id) || typeof path !== "string" || !isProgramPath(path, platform)) return EMPTY_MEMORY;
      if (detected.some((d) => d.id === id)) return EMPTY_MEMORY;
      detected.push({ id: id as KnownSlicerId, path });
    }
  } else if (raw["detected"] !== null) {
    return EMPTY_MEMORY;
  }
  const custom = raw["custom"];
  if (custom !== null && (typeof custom !== "string" || !isProgramPath(custom, platform))) return EMPTY_MEMORY;
  const chosen = raw["chosen"];
  if (chosen !== null && !isSlicerId(chosen)) return EMPTY_MEMORY;
  return { detected, chosen, custom };
}

export function serializeMemory(memory: PrintMemory): string {
  return `${JSON.stringify({ version: VERSION, detected: memory.detected, chosen: memory.chosen, custom: memory.custom }, null, 2)}\n`;
}
