// The private cache folder of "3D drucken": one 3MF per document, named after the document, inside a folder of the program's own data
// folder (userData/print-cache). Files older than 30 days are deleted when the program starts; "Leeren" in the settings deletes all of them.
// Both only ever touch plain files directly inside this folder: no sub-folders, nothing behind a link or a junction (lstat, never stat), and
// nothing at all when the folder itself is not a real folder.
import { branding } from "../../../app/src/branding.ts";
import { isBidiControl } from "../../../app/src/files/export-types.ts";

/** How long a file of the cache folder is kept: older ones are deleted at the next start. */
export const CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** The longest file name base (without ".3mf"), in characters. */
const NAME_MAX = 100;
/** The name of a document that has none that can be used. */
export const FALLBACK_NAME = branding.name;

/** Names Windows treats as a device whatever the extension ("CON.3mf" is the console), also with the superscript digits it accepts. */
const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i;
const FORBIDDEN = /[\\/:*?"<>|]/g;

export interface CacheEntryInfo {
  isFile: boolean;
  isSymbolicLink: boolean;
  isDirectory: boolean;
  mtimeMs: number;
}

export interface CacheFsPort {
  mkdirp(path: string): Promise<void>;
  /** Names (not paths) of everything in a folder; rejects with ENOENT when it does not exist. */
  readdir(path: string): Promise<string[]>;
  /** The entry itself, never what a link points to. */
  lstat(path: string): Promise<CacheEntryInfo>;
  unlink(path: string): Promise<void>;
}

/**
 * The file name of a document's 3MF in the cache folder: the document name without control characters, bidirectional controls, folder parts and
 * the characters Windows refuses, never starting with a dot or a dash (a program could read "-x.3mf" as an option), never a device name, at most
 * NAME_MAX characters, with ".3mf". A document without a usable name gets FALLBACK_NAME.
 */
export function printFileName(documentName: string): string {
  // A name that ends in the project extension loses it: "Halter.hcube" prints as "Halter.3mf".
  const withoutProject = documentName.replace(/\.hcube$/i, "");
  const printable = Array.from(withoutProject)
    .map((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code < 0x20 || (code >= 0x7f && code <= 0x9f) || isBidiControl(code) ? "_" : ch;
    })
    .join("");
  let base = Array.from(printable.replace(FORBIDDEN, "_").replace(/\s+/g, " ").trim())
    .slice(0, NAME_MAX)
    .join("")
    .replace(/[. ]+$/, "")
    .replace(/^[.\- ]+/, "");
  if (base === "" || /^_+$/.test(base)) base = FALLBACK_NAME;
  // The part before the first dot decides (blanks at its end do not count): "nul.backup" is the device NUL, so the mark goes behind that part.
  if (WINDOWS_DEVICE.test((base.split(".")[0] ?? "").replace(/ +$/, ""))) base = base.replace(/^[^.]*/, (stem) => `${stem}_`);
  return `${base}.3mf`;
}

/** True for a name printFileName can have made: a file name of the cache folder the page may ask to show. */
export function isPrintFileName(name: unknown): name is string {
  if (typeof name !== "string" || name.length > NAME_MAX * 2 + 4 || !name.endsWith(".3mf") || /^[.\- ]/.test(name) || name === ".3mf") return false;
  return Array.from(name).every((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code >= 0x20 && !(code >= 0x7f && code <= 0x9f) && !isBidiControl(code) && !/[\\/:*?"<>|]/.test(ch);
  });
}

/** True when the folder exists as a real folder (not a link or junction to somewhere else, not a file). */
async function isRealFolder(fs: CacheFsPort, folder: string): Promise<boolean> {
  try {
    const info = await fs.lstat(folder);
    return info.isDirectory && !info.isSymbolicLink;
  } catch {
    return false;
  }
}

/** The plain files directly in the folder (no sub-folders, no links), with their modification times. */
async function plainFiles(fs: CacheFsPort, folder: string, join: (a: string, b: string) => string): Promise<{ path: string; mtimeMs: number }[]> {
  if (!(await isRealFolder(fs, folder))) return [];
  const out: { path: string; mtimeMs: number }[] = [];
  for (const name of await fs.readdir(folder)) {
    // A name with a folder part cannot come from readdir; refused anyway, so nothing outside the folder is ever named.
    if (name === "." || name === ".." || /[\\/]/.test(name)) continue;
    const path = join(folder, name);
    try {
      const info = await fs.lstat(path);
      if (info.isFile && !info.isSymbolicLink) out.push({ path, mtimeMs: info.mtimeMs });
    } catch {
      // Gone in the meantime.
    }
  }
  return out;
}

/** Deletes the files of the cache folder older than maxAgeMs (the start of the program). Answers how many went; a file that cannot go stays. */
export async function removeOldFiles(fs: CacheFsPort, folder: string, now: number, join: (a: string, b: string) => string, maxAgeMs: number = CACHE_MAX_AGE_MS): Promise<number> {
  let removed = 0;
  let files: { path: string; mtimeMs: number }[];
  try {
    files = await plainFiles(fs, folder, join);
  } catch {
    return 0;
  }
  for (const file of files) {
    if (now - file.mtimeMs <= maxAgeMs) continue;
    try {
      await fs.unlink(file.path);
      removed++;
    } catch {
      // In use (the slicer holds it) or protected: it is tried again at the next start.
    }
  }
  return removed;
}

/** Deletes every file of the cache folder ("Leeren"). Throws the first failure after trying all of them, with how many went. */
export async function removeAllFiles(fs: CacheFsPort, folder: string, join: (a: string, b: string) => string): Promise<{ removed: number; failure: unknown }> {
  let removed = 0;
  let failure: unknown = null;
  for (const file of await plainFiles(fs, folder, join)) {
    try {
      await fs.unlink(file.path);
      removed++;
    } catch (error) {
      failure ??= error;
    }
  }
  return { removed, failure };
}
