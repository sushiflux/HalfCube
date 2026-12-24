// The files of linked parts, put together: what a window may ask about them (app/src/files/source-types.ts), answered from the memory of this computer
// (source-memory.ts), the rules for paths (source-path.ts) and a look at the file (source-probe.ts).
//
// The rule everything here keeps: without a click only a remembered place is touched, never one that only the project names. The two ways to a file are kept apart for
// that: a remembered place comes from the memory, the place a project names from nearPlace(), and nearPlace() is only called where the user asked, or where the
// result is only compared or written.
//
// Whether the user asked is what the page says, and a page that was taken over can say anything. So it counts only when the main process has seen an input of the user
// itself (user-input.ts), and a click does not go far: a few looks, one file opened, every key read once. And a place only a project named leads no further than the
// surroundings of the project the user chose (Observation.within), however many projects are opened on the way.
import type { SourceFolder, SourceFoldersRequest, SourceLink, SourceLook, SourceLookRequest, SourceRead, SourceRememberRequest, SourceRemembered } from "../../../app/src/files/source-types.ts";
import type { FileError } from "../../../app/src/files/types.ts";
import type { Remembered, SourceMemory } from "./source-memory.ts";
import { folderAt, folderFor, isSourceName, liesIn, nearPlace, pathOf, placeOf, sameName, samePlace, surroundings, type Place, type Privacy } from "./source-path.ts";
import type { PathFacts, Peek, ReadWhole, SourceProbe } from "./source-probe.ts";
import { JUST_NOW_MS, PRESENT_MS, type UserInput } from "./user-input.ts";

export type DriveKind = "own" | "network" | "other";

/** What the system says about the drives, without touching any of them. */
export interface DriveFacts {
  /** By letter in upper case. A letter that is missing here has no drive at the moment. */
  drives: ReadonlyMap<string, DriveKind>;
  /** Full paths of the folders cloud services keep in step. */
  cloudFolders: readonly string[];
}

export interface DrivesPort {
  /** Null when the system does not say. */
  read(): Promise<DriveFacts | null>;
}

export interface SourceFilesOptions {
  memory: SourceMemory;
  probe: SourceProbe;
  drives: DrivesPort;
  privacy: () => Privacy;
  randomHex: (bytes: number) => string;
  now: () => Date;
  /** What the user did in the windows. */
  input: UserInput;
  /** Largest project file that is read. */
  maxFileBytes: number;
  log: (line: string) => void;
}

/** Asking the system takes a helper process, so its answer is kept for a while. A letter that is not in it is asked about again sooner: a drive may just have been plugged in. */
export const DRIVES_KEPT_MS = 10 * 60 * 1000;
export const DRIVES_RETRY_MS = 30 * 1000;
/** Most keys a window holds; the oldest go. More than the links of a document, so one look at all of them never loses its own. */
export const MAX_SOURCE_KEYS = 4096;

/** A file as it was seen at one moment. */
export interface Observation {
  place: Place;
  size: number;
  mtimeMs: number;
  linked: boolean;
  /**
   * For a place only a project named: the folder it had to lie in, the surroundings of a project the user chose. When this file is opened, the places it names have to
   * lie in there as well. Null for a file the user chose in the dialog.
   */
  within: Place | null;
}

interface Key {
  seen: Observation;
  /** The user asked for this very file (the dialog, a look he asked for), and it was not read or opened since. */
  asked: boolean;
}

/** What was done because of one input of the user. */
interface Used {
  input: number;
  looks: number;
  read: boolean;
  opened: boolean;
}

/** Most looks at places that are not known yet for one input. One click needs two: the look, and another one when the file could not be read then. */
export const LOOKS_PER_INPUT = 3;

export class SourceFiles {
  private readonly options: SourceFilesOptions;
  private readonly keys = new Map<number, Map<string, Key>>();
  private readonly used = new Map<number, Used>();
  private known: { at: number; facts: DriveFacts | null } | null = null;
  private asking: Promise<void> | null = null;

  constructor(options: SourceFilesOptions) {
    this.options = options;
  }

  releaseOwner(ownerId: number): void {
    this.keys.delete(ownerId);
    this.used.delete(ownerId);
    this.options.input.forget(ownerId);
  }

  private issue(ownerId: number, seen: Observation, asked: boolean): string {
    let keys = this.keys.get(ownerId);
    if (!keys) this.keys.set(ownerId, (keys = new Map<string, Key>()));
    const key = this.options.randomHex(16);
    keys.set(key, { seen, asked });
    if (keys.size > MAX_SOURCE_KEYS) keys.delete(keys.keys().next().value!);
    return key;
  }

  private key(ownerId: number, key: string): Key {
    const known = this.keys.get(ownerId)?.get(key);
    if (!known) throw new Error("This source key is unknown in this window.");
    return known;
  }

  private seen(ownerId: number, key: string): Observation {
    return this.key(ownerId, key).seen;
  }

  // ------------------------------------------------------------------------------------------------ after an input of the user only

  /** What was done since the last input, or null when that is longer ago than `limit`. */
  private since(ownerId: number, limit: number): Used | null {
    const last = this.options.input.last(ownerId);
    if (last === null || last.age > limit) return null;
    let used = this.used.get(ownerId);
    if (used?.input !== last.number) this.used.set(ownerId, (used = { input: last.number, looks: 0, read: false, opened: false }));
    return used;
  }

  /** Whether the user did something in the window just now. */
  justActed(ownerId: number): boolean {
    return this.since(ownerId, JUST_NOW_MS) !== null;
  }

  private mayLook(ownerId: number): boolean {
    const used = this.since(ownerId, JUST_NOW_MS);
    if (used === null || used.looks >= LOOKS_PER_INPUT) return false;
    used.looks += 1;
    return true;
  }

  /**
   * Whether the file of a key may be read or opened now. A key from a look the user asked for is good for once, also later: a question or a long save can stand between the
   * click and the file, and many new states are fetched with one click. Any other key takes an input just now, and that is good for one file.
   */
  private mayTake(ownerId: number, key: Key, what: "read" | "opened"): boolean {
    const used = this.since(ownerId, key.asked ? PRESENT_MS : JUST_NOW_MS);
    if (used === null) return false;
    if ((what === "opened" || !key.asked) && used[what]) return false;
    if (what === "opened" || !key.asked) used[what] = true;
    key.asked = false;
    return true;
  }

  // ------------------------------------------------------------------------------------------------ chosen in the dialog

  /**
   * Looks at a file the user has just chosen, before it is read: a change after that is then noticed later. Null for a file no link can name. The key for it is
   * given out by `chosen` once the file could be read.
   */
  async choose(path: string): Promise<Observation | null> {
    const place = placeOf(path);
    if (place === null || !isSourceName(place.names.at(-1)!)) return null;
    const look = await this.options.probe.look(place, true);
    // A slow server or a link at the very end: the place counts all the same, but no state of it, and the program does not go there by itself.
    return look.state === "file" ? observed(place, look.facts, look.linked, null) : { place, size: 0, mtimeMs: 0, linked: true, within: null };
  }

  chosen(ownerId: number, seen: Observation): string {
    return this.issue(ownerId, seen, true);
  }

  // ------------------------------------------------------------------------------------------------ looking

  /** `within`: for a project that was opened from a place only another one named, the folder everything it names has to lie in. */
  async look(ownerId: number, project: string | null, request: Pick<SourceLookRequest, "links" | "asked">, within: Place | null = null): Promise<SourceLook[]> {
    const at = project === null ? null : placeOf(project);
    // Without an input of the user it is a look the program makes by itself, whatever the page says.
    const asked = request.asked && this.mayLook(ownerId);
    if (request.asked && !asked) this.options.log("Nach Teilen aus Dateien wird nur auf Wunsch überall gesehen: keine Eingabe des Benutzers dazu.");
    // Several parts can come from one file: it is looked at once.
    const looks = new Map<string, Promise<SourceLook>>();
    return Promise.all(
      request.links.map((link) => {
        const same = JSON.stringify([link.document, link.file, link.folder ?? null]);
        let look = looks.get(same);
        if (!look) looks.set(same, (look = asked ? this.lookAsked(ownerId, at, link, within) : this.lookAlone(ownerId, at, link)));
        return look;
      }),
    );
  }

  /** A look the program makes by itself. */
  private async lookAlone(ownerId: number, project: Place | null, link: SourceLink): Promise<SourceLook> {
    const [entry] = (await this.candidates(project, link)).fitting;
    if (!entry) return { state: "notLooked", why: "unconfirmed" };
    const { place } = entry;
    if (place.share) return { state: "notLooked", why: "network" };
    if (entry.linked) return { state: "notLooked", why: "link" };
    const drive = await this.drive(place);
    if (drive.kind !== "own") return { state: "notLooked", why: drive.kind === "network" ? "network" : "drive" };
    if (drive.cloud) return { state: "notLooked", why: "cloud" };
    const peek = await this.options.probe.peek(place, { follow: false, known: entry, cloud: false, network: false });
    // There was none when the user chose the file. It may lead anywhere, so he has to look himself.
    if (peek.state === "link") return { state: "notLooked", why: "link" };
    return this.answer(ownerId, place, peek, entry, withinOf(entry), false);
  }

  /** The user asked: the remembered place, then the one the project names, then another place this computer knows the file at. */
  private async lookAsked(ownerId: number, project: Place | null, link: SourceLink, within: Place | null): Promise<SourceLook> {
    if (!isSourceName(link.file)) return { state: "refused", why: "name" };
    const near = project === null ? null : nearPlace(project, link);
    if (project !== null && near === null) return { state: "refused", why: "name" };
    const { fitting, others } = await this.candidates(project, link);
    const tries: { place: Place; entry: Remembered | null }[] = fitting.slice(0, 1).map((entry) => ({ place: entry.place, entry }));
    // Outside the surroundings only a file the user chose or confirmed before is looked at.
    if (near !== null && (within === null || liesIn(near, within)) && !tries.some((t) => samePlace(t.place, near))) tries.push({ place: near, entry: null });
    for (const entry of others.slice(0, 1)) tries.push({ place: entry.place, entry });
    let first: SourceLook | null = null;
    for (const { place, entry } of tries) {
      const drive = await this.drive(place);
      const peek = await this.options.probe.peek(place, { follow: entry?.linked ?? false, known: entry, cloud: drive.cloud, network: drive.kind === "network" });
      const answer = this.answer(ownerId, place, peek, entry, entry ? withinOf(entry) : (within ?? surroundings(project!)), true);
      if ("source" in answer) return answer;
      first ??= answer;
    }
    return first ?? { state: "notLooked", why: "nowhere" };
  }

  private answer(ownerId: number, place: Place, peek: Peek, entry: Remembered | null, within: Place | null, asked: boolean): SourceLook {
    if (!("facts" in peek)) {
      if (peek.state === "link" || peek.state === "notAFile") return { state: "refused", why: peek.state };
      return peek.state === "busy" ? { state: "notLooked", why: "busy" } : peek;
    }
    const { facts, linked } = peek;
    const seen = { source: this.issue(ownerId, observed(place, facts, linked, within), asked), size: facts.size, modifiedAt: facts.mtimeMs, place: entry ? ("remembered" as const) : ("near" as const) };
    if (peek.state === "head") return { state: "head", head: peek.head, ...seen };
    return peek.state === "unchanged" ? { state: "unchanged", digest: entry!.digest, ...seen } : { state: "onlineOnly", ...seen };
  }

  /**
   * The remembered places of the link's project, those that fit what the link says about its folder first. They do not fit when the project was copied or moved
   * together with its files: looking at the old place would then tell about the wrong file.
   */
  private async candidates(project: Place | null, link: SourceLink): Promise<{ fitting: Remembered[]; others: Remembered[] }> {
    const all = await this.options.memory.find(link.document, link.file);
    if (project === null) return { fitting: all, others: [] };
    const privacy = this.options.privacy();
    const near: Remembered[] = [];
    const elsewhere: Remembered[] = [];
    const others: Remembered[] = [];
    for (const entry of all) {
      const text = folderFor(project, entry.place, privacy);
      const fits = text.kind === "folder" ? link.folder !== undefined && sameName(text.folder, link.folder) : link.folder === undefined;
      if (!fits) others.push(entry);
      else if (text.kind === "nameOnly") elsewhere.push(entry);
      else near.push(entry);
    }
    return { fitting: [...near, ...elsewhere], others };
  }

  /**
   * When a file was changed, without going anywhere the program does not go by itself: only on a drive of this computer, and not through a link. For a path the main process
   * knows itself (recovery-service.ts).
   */
  async glance(path: string): Promise<{ state: "there"; mtimeMs: number } | { state: "gone" } | { state: "unknown" }> {
    const place = placeOf(path);
    if (place === null || (await this.drive(place)).kind !== "own") return { state: "unknown" };
    const look = await this.options.probe.look(place, false);
    if (look.state === "file") return { state: "there", mtimeMs: look.facts.mtimeMs };
    return { state: look.state === "missing" ? "gone" : "unknown" };
  }

  // ------------------------------------------------------------------------------------------------ drives

  private async drive(place: Place): Promise<{ kind: DriveKind; cloud: boolean }> {
    if (place.share) return { kind: "network", cloud: false };
    const { letter } = place;
    if (letter === null) return { kind: "other", cloud: false };
    const age = this.known === null ? Infinity : this.options.now().getTime() - this.known.at;
    if (age < 0 || age > (this.known?.facts?.drives.has(letter) ? DRIVES_KEPT_MS : DRIVES_RETRY_MS)) await this.askDrives();
    const facts = this.known?.facts;
    if (!facts) return { kind: "other", cloud: false };
    const cloud = facts.cloudFolders.some((folder) => {
      // A separator at the end would be an empty name.
      const at = placeOf(folder.replace(/[\\/]+$/, ""));
      return at !== null && liesIn(place, at);
    });
    return { kind: facts.drives.get(letter) ?? "other", cloud };
  }

  private askDrives(): Promise<void> {
    this.asking ??= (async () => {
      const facts = await this.options.drives.read().catch(() => null);
      if (facts === null) this.options.log("Art der Laufwerke nicht lesbar: Nach Teilen aus Dateien wird nur auf Wunsch gesehen.");
      this.known = { at: this.options.now().getTime(), facts };
      this.asking = null;
    })();
    return this.asking;
  }

  // ------------------------------------------------------------------------------------------------ remembering, what the project says, reading

  async remember(ownerId: number, request: SourceRememberRequest): Promise<SourceRemembered> {
    const { place, size, mtimeMs, linked, within } = this.seen(ownerId, request.source);
    const kept = await this.options.memory.put({ document: request.document, path: pathOf(place), size, mtimeMs, digest: request.digest, linked, seenAt: this.options.now().toISOString(), ...(within ? { within: pathOf(within) } : {}) });
    return { kept };
  }

  async folders(ownerId: number, project: string | null, from: string | null, files: SourceFoldersRequest["files"]): Promise<SourceFolder[]> {
    const at = project === null ? null : placeOf(project);
    const before = from === null ? null : placeOf(from);
    return Promise.all(
      files.map(async (file): Promise<SourceFolder> => {
        const place = "source" in file ? this.seen(ownerId, file.source).place : await this.placeOfLink(before, file);
        if (place === null) return { kind: "unknown" };
        return at === null ? { kind: "nameOnly", why: "unsaved" } : folderFor(at, place, this.options.privacy());
      }),
    );
  }

  /** Where the file of a link is. Without a remembered place what the project says counts, but only when it says something: no folder can also mean that none could be written. */
  private async placeOfLink(project: Place | null, link: SourceLink): Promise<Place | null> {
    const [entry] = (await this.candidates(project, link)).fitting;
    if (entry) return entry.place;
    return project === null || link.folder === undefined ? null : nearPlace(project, link);
  }

  async read(ownerId: number, key: string): Promise<SourceRead> {
    const known = this.key(ownerId, key);
    if (!this.mayTake(ownerId, known, "read")) return { kind: "error", error: NOT_ASKED };
    const { seen } = known;
    const read = await this.whole(seen);
    if (read.state === "read") return { kind: "read", source: this.issue(ownerId, observed(seen.place, read.facts, read.linked, seen.within), false), displayName: seen.place.names.at(-1)!, bytes: read.bytes };
    return { kind: "error", error: readError(read, this.options.maxFileBytes) };
  }

  private async whole({ place, linked }: Observation): Promise<ReadWhole> {
    const network = (await this.drive(place)).kind === "network";
    return this.options.probe.read(place, { follow: linked, network, maxBytes: this.options.maxFileBytes });
  }

  // ------------------------------------------------------------------------------------------------ opened as the project of the window (file-service.ts openSource)

  /** The file to open for a key, or why not now. Only for the main process: it names the path. */
  toOpen(ownerId: number, key: string): Observation | FileError {
    const known = this.key(ownerId, key);
    return this.mayTake(ownerId, known, "opened") ? known.seen : NOT_ASKED;
  }

  /** What keeps the file from being opened, before a lock file is put next to it; null when nothing does. */
  async obstacle({ place, linked }: Observation): Promise<FileError | null> {
    const { probe, maxFileBytes } = this.options;
    const look = await probe.look(place, linked);
    if (look.state !== "file") return readError(look, maxFileBytes);
    return look.facts.size > maxFileBytes ? readError({ ...look, state: "tooLarge" }, maxFileBytes) : null;
  }

  async content(seen: Observation): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; error: FileError }> {
    const read = await this.whole(seen);
    return read.state === "read" ? { ok: true, bytes: read.bytes } : { ok: false, error: readError(read, this.options.maxFileBytes) };
  }
}

const observed = (place: Place, facts: PathFacts, linked: boolean, within: Place | null): Observation => ({ place, size: facts.size, mtimeMs: facts.mtimeMs, linked, within });

const withinOf = (entry: Remembered): Place | null => (entry.within === undefined ? null : folderAt(entry.within));

const NOT_ASKED: FileError = { code: "HC-FILE-001", systemCode: "ECANCELED", systemText: "The program saw no click or key for this file.", path: "" };

const READ_FAILURES = {
  missing: ["ENOENT", "The file is not there any more."],
  link: ["ELOOP", "A link of the file system stands on the way to the file."],
  notAFile: ["EISDIR", "There is no file under this name."],
  unreachable: ["ETIMEDOUT", "The drive does not answer."],
  busy: ["EBUSY", "Other drives do not answer, so the file was not read."],
} as const;

/** The error without the file it is about: the page knows the name from the link, and nothing else belongs into a report. */
function readError(read: Exclude<ReadWhole, { state: "read" }>, maxSize: number): FileError {
  if (read.state === "tooLarge") return { code: "HC-FILE-002", systemCode: "", systemText: "The file is larger than the engine opens.", path: "", size: read.facts.size, maxSize };
  const [systemCode, systemText] = read.state === "unreadable" ? [read.systemCode, "The file cannot be read."] : READ_FAILURES[read.state];
  return { code: "HC-FILE-001", systemCode, systemText, path: "" };
}
