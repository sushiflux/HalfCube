// What this computer remembers about the files of linked parts: where each one is, and the size, the time and the digest of the state that was seen there last. One
// JSON file in the user's local folder (it does not travel with a roaming profile) that never becomes part of a project.
//
// Only files the user chose in a dialog or confirmed by a click get in here, so an entry is also the permission to look at that file again. An entry is taken as such
// only when every field is what it should be; the rest is left out. Nothing of it reaches the log: only that something failed, with the system's code.
import { errorCode, writeFileAtomically, type FsPort, type SystemPort } from "./file-service.ts";
import { folderAt, isSourceName, placeOf, sameName, samePlace, type Place } from "./source-path.ts";

export interface RememberedSource {
  /** documentId of the project in the file. */
  document: string;
  path: string;
  size: number;
  mtimeMs: number;
  /** historyDigest of the state that had this size and time. */
  digest: string;
  /** A link of the file system leads to it. The user chose it like that, so it is followed when he asks, never by itself. */
  linked: boolean;
  /** When the user chose or confirmed it, or the program saw a new state (ISO 8601). */
  seenAt: string;
  /** Set for a place that only a project named and the user confirmed with a click, never chose in a dialog: the folder it had to lie in (source-files.ts Observation.within). */
  within?: string;
}

export type Remembered = RememberedSource & { place: Place };

/** The oldest go when there are more. */
export const MAX_REMEMBERED = 2000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_PATH = 4096;
const FORMAT = 1;

export class SourceMemory {
  private readonly options: { file: string; fs: FsPort; system: SystemPort; log: (line: string) => void };
  private loading: Promise<void> | null = null;
  private entries: Remembered[] = [];
  /** False when the file is one of a newer version: it is left as it is. */
  private writable = true;
  private writing: Promise<unknown> = Promise.resolve();

  constructor(options: { file: string; fs: FsPort; system: SystemPort; log: (line: string) => void }) {
    this.options = options;
  }

  /** The places of a project's file under this name, the one seen last first. */
  async find(document: string, file: string): Promise<Remembered[]> {
    await this.load();
    return this.entries.filter((e) => e.document === document && sameName(e.place.names.at(-1)!, file)).sort((a, b) => (a.seenAt < b.seenAt ? 1 : a.seenAt > b.seenAt ? -1 : 0));
  }

  /** Takes the entry in, in place of an older one of the same file and project. False when it could not be written; it counts until the program ends all the same. */
  async put(source: RememberedSource): Promise<boolean> {
    await this.load();
    const entry = checked(source);
    if (entry === null) return false;
    // Once chosen by the user, a place stays chosen.
    if (this.entries.some((e) => e.within === undefined && samePlace(e.place, entry.place))) delete entry.within;
    // The newest stand last, so the oldest are cut off at the front.
    this.entries = [...this.entries.filter((e) => e.document !== entry.document || !samePlace(e.place, entry.place)), entry].slice(-MAX_REMEMBERED);
    if (!this.writable) return false;
    const write = this.writing.then(() => this.write());
    this.writing = write;
    return write;
  }

  private load(): Promise<void> {
    this.loading ??= (async () => {
      const { fs, file, log } = this.options;
      try {
        const bytes = await fs.readFile(file, MAX_BYTES + 1);
        if (bytes.byteLength > MAX_BYTES) throw new Error("too large");
        const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as { format?: unknown; files?: unknown } | null;
        if (typeof value?.format === "number" && value.format > FORMAT) {
          this.writable = false;
          log("Gedächtnis der Teile aus Dateien: von einer neueren Version, bleibt unverändert.");
          return;
        }
        if (value?.format !== FORMAT || !Array.isArray(value.files)) throw new Error("not the expected form");
        this.entries = value.files.map(checked).filter((e) => e !== null).slice(-MAX_REMEMBERED);
      } catch (error) {
        // A damaged file costs one click per part and is replaced with the next entry. The text of the error can hold a piece of the content.
        if (errorCode(error) !== "ENOENT") log(`Gedächtnis der Teile aus Dateien nicht lesbar (${errorCode(error) || "beschädigt"}), es beginnt leer.`);
      }
    })();
    return this.loading;
  }

  private async write(): Promise<boolean> {
    const { file, fs, system, log } = this.options;
    const files = this.entries.map(({ place: _place, ...entry }) => entry);
    try {
      await writeFileAtomically({ fs, system }, file, new TextEncoder().encode(JSON.stringify({ format: FORMAT, files })));
      return true;
    } catch (error) {
      log(`Gedächtnis der Teile aus Dateien nicht geschrieben (${errorCode(error) || "Fehler"}).`);
      return false;
    }
  }
}

function checked(value: unknown): Remembered | null {
  if (typeof value !== "object" || value === null) return null;
  const { document, path, size, mtimeMs, digest, linked, seenAt, within } = value as Record<string, unknown>;
  if (typeof document !== "string" || document === "" || typeof path !== "string" || path.length > MAX_PATH) return null;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0 || typeof mtimeMs !== "number" || !Number.isFinite(mtimeMs)) return null;
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest) || typeof linked !== "boolean" || typeof seenAt !== "string" || Number.isNaN(Date.parse(seenAt))) return null;
  if (within !== undefined && (typeof within !== "string" || within.length > MAX_PATH || folderAt(within) === null)) return null;
  const place = placeOf(path);
  return place !== null && place.names.length > 0 && isSourceName(place.names.at(-1)!) ? { document, path, size, mtimeMs, digest, linked, seenAt, ...(within !== undefined ? { within } : {}), place } : null;
}
