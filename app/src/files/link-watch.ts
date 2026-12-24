// Whether the files of the linked parts have a newer state, and everything around it: looking by itself, looking because the user asked, getting one new state or all of
// them. No React; the interface shows LinkWatchState and calls look(), takeOverAll() and the commands (LINK_COMMANDS).
//
// Looking never keeps anybody waiting. It starts when the opened document is on the screen, again when the window gets the focus (at most every 30 seconds), and all of
// it happens beside the work. By itself the program only looks at places the user chose or confirmed on this computer (source-types.ts); nothing watches the files.
//
// What is kept is what was seen of a file, not whether a part is up to date: that follows from the document, so an undo of a take-over brings the hint back and a redo
// takes it away, without another look. What was seen belongs to the open document and goes with it; an answer that comes after another one was opened counts for nothing.
import type { CommandError, CommandResult } from "../commands/registry.ts";
import { directLinks } from "../document/links.ts";
import type { DocumentStore } from "../document/store.ts";
import type { FileLink } from "../document/types.ts";
import type { FileFlow } from "./flow.ts";
import { fileKey, folderText, sourceLink } from "./link-place.ts";
import type { KnownStep, OpenFileStep, SourceFile, TakeOverReport } from "./link-types.ts";
import { readSourceHead } from "./source-head.ts";
import type { NotLooked, SourceLook, SourcesBridge } from "./source-types.ts";

// ------------------------------------------------------------------------------------------------ what the interface shows

/**
 * What is known about the file of a part. `at` is when it was seen (milliseconds since 1970).
 * - unseen: nothing is known. "notYet": the program has not looked; the other reasons are those of NotLooked, and for all of them a click on "look" is the way on, but for
 *   "nowhere" (only the dialog helps);
 * - current: the part has the state of the file;
 * - newer: the file has another state. `modifiedAt`: the time of its last change. Whether anything of the part is different, only taking over can tell;
 * - onlineOnly: the file changed, but its content lies only in the cloud. Getting the state downloads it;
 * - missing: there is no file at its place any more; unreachable: the drive does not answer or is not there;
 * - unreadable: the system does not let the file be read (`systemCode`);
 * - damaged: what lies there is no project file; otherProject: another project lies there under this name;
 * - refused: the place cannot be looked at even when asked (SourceLook "refused").
 */
export type PartFileState =
  | { state: "unseen"; why: "notYet" | NotLooked }
  | { state: "current"; at: number }
  | { state: "newer"; at: number; modifiedAt?: number }
  | { state: "onlineOnly"; at: number; modifiedAt?: number }
  | { state: "missing" | "unreachable" | "damaged" | "otherProject"; at: number }
  | { state: "unreadable"; at: number; systemCode: string }
  | { state: "refused"; at: number; why: "link" | "name" | "notAFile" };

/** A part this document linked itself, with its file. A part inside another linked part has none: it changes only with that one. */
export type PartFile = PartFileState & { component: string; file: string; /** Where the project says the file is; absent: next to it, or it does not say. */ folder?: string };

export interface LinkWatchState {
  /** True while a look the user asked for is under way; a look the program makes by itself is not told. */
  looking: boolean;
  /** By the component of the part, in the order of the document. */
  parts: ReadonlyMap<string, PartFile>;
  /** The components with a newer state, with a missing file, and those only a click on "look" tells more about. */
  newer: readonly string[];
  missing: readonly string[];
  toAsk: readonly string[];
}

export type LookOutcome =
  /** All files were looked at; the state says what was found. */
  | "done"
  /** The document has no linked part of its own. */
  | "nothing"
  /** Another document was opened meanwhile. */
  | "replaced"
  /** The main process did not answer. */
  | "failed";

/** The file the link of a part names, read; `problem`: it could not be read, or another document was opened meanwhile, and what there was to say was shown; `noFile`: what keeps it from being had. */
export type KnownFile = { kind: "read"; source: SourceFile } | { kind: "problem" } | { kind: "noFile"; file: PartFile };

// ------------------------------------------------------------------------------------------------ all new states one after another

/** One list the user decides about; the view shows the new state already. */
export interface TakeOverQuestion {
  component: string;
  report: TakeOverReport;
  /** Which one of how many it is, from 1. */
  number: number;
  count: number;
}

/** accept: take it over; leave: keep the part as it is and go on with the next one; stop: keep it and end. */
export type TakeOverChoice = "accept" | "leave" | "stop";

export interface TakeOverAllResult {
  /** Parts that have the new state now, each by an undo step of its own; the ones where nothing of the part was different are only in `unchanged`. */
  taken: string[];
  unchanged: string[];
  left: string[];
  /** Parts whose state could not be taken over, with what the command answered. For "cancelled" the reason was shown already. */
  failed: { component: string; reason: Extract<KnownStep, { kind: "refused" | "failed" | "noFile" | "cancelled" }> | { kind: "error"; error: CommandError } }[];
  /** Why it ended before the last part: the user, another document, or something else that holds the model (a sketch, a dialog). Null: all were asked about. */
  stopped: "user" | "replaced" | "busy" | null;
}

// ------------------------------------------------------------------------------------------------ the watch

export interface LinkWatchDeps {
  store: DocumentStore;
  sources: SourcesBridge;
  flow: Pick<FileFlow, "getState" | "readSource" | "openSource" | "onProjectRead" | "onFileOfPart">;
  /** Runs the command that takes over the state of the file the link names (LINK_COMMANDS.takeOver, known). */
  takeOver: (component: string) => Promise<CommandResult>;
  /** Claims the model for the list of a new state; null when something else has it. */
  claim: () => (() => void) | null;
  /** Calls back once the document that was just loaded is on the screen, or cannot be shown. Returns what ends the waiting. */
  whenShown: (run: () => void) => () => void;
  now?: () => number;
  log?: (line: string) => void;
}

/** The window can get the focus many times a minute; the program looks by itself this often at most. */
export const LOOK_EVERY_MS = 30_000;
/** How often a list is made again when the document was changed while it was open. */
const TRIES = 3;

/** What was seen of a file: a state by its digest, or why there is none. */
interface Seen {
  at: number;
  /** The key of the file for the main process. */
  source?: string;
  modifiedAt?: number;
  what: { digest: string } | Exclude<PartFileState, { state: "current" | "newer" }>;
}

/** The state without linked parts, and where the program cannot look. */
export const nothingWatched: LinkWatchState = { looking: false, parts: new Map(), newer: [], missing: [], toAsk: [] };

export class LinkWatch {
  private readonly deps: LinkWatchDeps;
  private state: LinkWatchState = nothingWatched;
  private readonly listeners = new Set<() => void>();
  private readonly seen = new Map<string, Seen>();
  private links: readonly FileLink[] = [];
  /** The list of the document `links` was made from. */
  private stored: readonly FileLink[] | undefined;
  /** Goes up with every document that is opened; an answer for an earlier one is dropped. */
  private opened = 0;
  private shown = false;
  private stopWaiting: () => void = () => undefined;
  private lastLook = -Infinity;
  private asked: Promise<LookOutcome> | null = null;
  private alone: Promise<unknown> | null = null;
  /** While all new states are fetched: the files read so far by their key, since several parts can come from one file, and whether the user has ended it. */
  private batch: { read: Map<string, SourceFile>; stopped: () => boolean } | null = null;
  private readonly offs: (() => void)[] = [];

  constructor(deps: LinkWatchDeps) {
    this.deps = deps;
    this.offs.push(
      deps.store.subscribe(() => this.documentChanged()),
      deps.flow.onProjectRead((project) => this.wasRead(project)),
      deps.flow.onFileOfPart((component, project) => this.isFileOf(component, project)),
    );
    this.start();
  }

  getState = (): LinkWatchState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  dispose(): void {
    this.opened++;
    this.stopWaiting();
    for (const off of this.offs.splice(0)) off();
    this.listeners.clear();
  }

  /** The window got the focus: the user may come from the other project. */
  focused = (): void => {
    if (this.shown) this.lookAlone();
  };

  /** "Look": looks at the files of all parts together. The user's click confirms the places the project names, so it is never called without one. */
  look(): Promise<LookOutcome> {
    if (this.asked) return this.asked;
    const run: Promise<LookOutcome> = this.lookAsked().finally(() => {
      if (this.asked !== run) return;
      this.asked = null;
      this.derive();
    });
    this.asked = run;
    this.derive();
    return run;
  }

  /** Reads the file the link of this part names, because the user asked for its new state; looks for it first when it was not seen yet. */
  async readKnown(component: string): Promise<KnownFile | null> {
    const link = this.links.find((l) => l.component === component);
    if (link === undefined) return null;
    const { opened } = this;
    const keyOf = (): string | undefined => this.seen.get(fileKey(this.links.find((l) => l.component === component) ?? link))?.source;
    if (keyOf() === undefined) await this.ask([link], true);
    const source = keyOf();
    if (this.opened !== opened || this.batch?.stopped()) return { kind: "problem" };
    if (source === undefined) return { kind: "noFile", file: this.state.parts.get(component) ?? { state: "unseen", why: "notYet", component, file: link.file } };
    const kept = this.batch?.read.get(source);
    if (kept) return { kind: "read", source: kept };
    const read = await this.deps.flow.readSource(source, link.file);
    if (read !== null) {
      // It was read by the key of the file of this part, so it is that one, whatever else has its name.
      if (this.opened === opened) this.isFileOf(component, read);
      // The next part from the same file finds it by the key it has now.
      if (read.source !== undefined) this.batch?.read.set(read.source, read);
      // Building it would take longer than reading it did.
      return this.batch?.stopped() ? { kind: "problem" } : { kind: "read", source: read };
    }
    // It is not what it was when it was seen, so the hint at the part has to change as well.
    if (this.opened === opened) await this.ask([link], true);
    return { kind: "problem" };
  }

  /**
   * Opens the file the link of this part names in the place of the open document, because the user asked for it. It is looked at first, so a file that is not to be had is
   * told before the question about unsaved changes. Null: the document does not link this part itself.
   */
  async openFile(component: string): Promise<Exclude<OpenFileStep, { kind: "refused" }> | null> {
    const linkNow = (): FileLink | undefined => this.links.find((l) => l.component === component);
    if (linkNow() === undefined) return null;
    const { opened } = this;
    /** Looks at the file, and says how the part stands then; null when it is gone or belongs to a document that is not open any more. */
    const look = async (): Promise<PartFile | null> => {
      const link = linkNow();
      if (link !== undefined) await this.ask([link], true);
      return this.opened === opened ? (this.state.parts.get(component) ?? null) : null;
    };
    // Its answers would come after those of this look and say less.
    await this.alone;
    let part = await look();
    const link = linkNow();
    if (part === null || link === undefined) return { kind: "cancelled" };
    const source = this.seen.get(fileKey(link))?.source;
    if (source === undefined || !canOpen(part)) return { kind: "noFile", file: part };
    const end = await this.deps.flow.openSource({
      source,
      document: link.document,
      file: link.file,
      lookAgain: async () => {
        part = await look();
        return part !== null && part.state !== "unseen" && !canOpen(part);
      },
    });
    if (end === "noFile") return part === null ? { kind: "cancelled" } : { kind: "noFile", file: part };
    return { kind: end === "done" ? "opened" : end };
  }

  /**
   * Fetches the new states of all parts one after another. `decide` shows the list of one part and answers with the user's choice; a part nothing of which is different is
   * brought up to date without asking. Every part that is taken over is an undo step of its own.
   *
   * `stopped` says whether the user has ended it, also while no list is open. It is asked before and after every part and after its file was read; the part it is at then
   * stays as it is and counts as left.
   */
  async takeOverAll(decide: (question: TakeOverQuestion) => Promise<TakeOverChoice>, stopped: () => boolean = () => false): Promise<TakeOverAllResult> {
    const result: TakeOverAllResult = { taken: [], unchanged: [], left: [], failed: [], stopped: null };
    const { opened } = this;
    const parts = this.state.newer;
    this.batch = { read: new Map(), stopped };
    try {
      // The one click stands for all of them: from this look on every file may be read once, however long the ones before it take.
      await this.ask(this.links.filter((l) => parts.includes(l.component)), true);
      for (const [i, component] of parts.entries()) {
        for (let attempt = 1; ; attempt++) {
          if (this.opened !== opened) return { ...result, stopped: "replaced" };
          if (stopped()) return { ...result, stopped: "user" };
          const part = this.state.parts.get(component);
          // Deleted, detached or brought up to date since.
          if (part === undefined || part.state === "current") break;
          if (part.state !== "newer") {
            result.failed.push({ component, reason: { kind: "noFile", file: part } });
            break;
          }
          const answer = await this.deps.takeOver(component);
          // A part that turned out to have this state already is not left behind by ending here.
          if (this.opened === opened && stopped() && !(answer.ok && (answer.result as KnownStep).kind === "same")) {
            if (answer.ok) letGo(answer.result as KnownStep);
            result.left.push(component);
            return { ...result, stopped: "user" };
          }
          if (!answer.ok) {
            if (answer.error.code === "busy" || answer.error.code === "unavailable") return { ...result, stopped: "busy" };
            result.failed.push({ component, reason: { kind: "error", error: answer.error } });
            break;
          }
          const step = answer.result as KnownStep;
          if (step.kind === "same") {
            result.unchanged.push(component);
            break;
          }
          if (step.kind !== "ready") {
            result.failed.push({ component, reason: step });
            break;
          }
          const same = step.report.state === "sameContent";
          const choice = same ? "accept" : await this.decided(step, () => decide({ component, report: step.report, number: i + 1, count: parts.length }));
          if (choice === "busy") return { ...result, stopped: "busy" };
          if (this.opened !== opened) step.cancel();
          else if (choice === "accept") {
            const end = step.accept();
            if (end.kind === "changed" && attempt < TRIES) continue;
            if (end.kind === "changed") result.left.push(component);
            else (same ? result.unchanged : result.taken).push(end.component);
          } else {
            step.cancel();
            result.left.push(component);
            if (choice === "stop") return { ...result, stopped: "user" };
          }
          break;
        }
      }
      if (this.opened !== opened) return { ...result, stopped: "replaced" };
      return stopped() ? { ...result, stopped: "user" } : result;
    } finally {
      this.batch = null;
    }
  }

  // ---- internals ---------------------------------------------------------------------------------------------------------

  /** Holds the model while the user decides. The preview is cleared when nobody can decide any more. */
  private async decided(step: Extract<KnownStep, { kind: "ready" }>, decide: () => Promise<TakeOverChoice>): Promise<TakeOverChoice | "busy"> {
    const release = this.deps.claim();
    if (release === null) {
      step.cancel();
      return "busy";
    }
    try {
      return await decide();
    } catch (error) {
      step.cancel();
      throw error;
    } finally {
      release();
    }
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** The document that is open now is a new one: nothing is known about its files. */
  private start(): void {
    this.opened++;
    this.stopWaiting();
    this.seen.clear();
    const doc = this.deps.store.getSnapshot();
    this.stored = doc.links;
    this.links = directLinks(doc);
    this.lastLook = -Infinity;
    this.asked = null;
    this.alone = null;
    this.shown = false;
    this.derive();
    this.stopWaiting = this.deps.whenShown(() => {
      this.shown = true;
      this.lookAlone();
    });
  }

  private documentChanged(): void {
    const { store } = this.deps;
    if (store.lastChange === "load") return this.start();
    const doc = store.getSnapshot();
    if (doc.links === this.stored) return;
    this.stored = doc.links;
    const before = new Map(this.links.map((l) => [l.component, l]));
    this.links = directLinks(doc);
    for (const link of this.links) {
      // The project was saved elsewhere, so it names the same file by another folder.
      const old = before.get(link.component);
      if (old === undefined || old.document !== link.document || old.file !== link.file || old.folder === link.folder || this.seen.has(fileKey(link))) continue;
      const known = this.seen.get(fileKey(old));
      if (known) this.seen.set(fileKey(link), known);
    }
    this.derive();
  }

  /**
   * A project file was read, for whatever reason. It tells about a part only where the project names one place, by a folder. Without a folder it can lie next to the
   * project, on any drive or on a server: a backup would be taken for the file of the part because it has its name.
   */
  private wasRead({ doc, file, digest, source, place }: SourceFile): void {
    if (source === undefined || place?.kind !== "folder") return;
    this.sawState(fileKey({ document: doc.documentId, file, folder: place.folder }), source, digest);
  }

  /** This file is the one of the part: it was read by the key of that file, or the user chose it for the part. */
  private isFileOf(component: string, { doc, digest, source }: SourceFile): void {
    const link = this.links.find((l) => l.component === component);
    if (source === undefined || link?.document !== doc.documentId) return;
    this.sawState(fileKey(link), source, digest);
  }

  private sawState(key: string, source: string, digest: string): void {
    const known = this.seen.get(key);
    if (known?.source === source && "digest" in known.what && known.what.digest === digest) return;
    // The time of the last change comes with a look. That of the state seen before is told until then, but only for the same state: it may be one of another file.
    const { modifiedAt } = known && "digest" in known.what && known.what.digest === digest ? known : {};
    this.seen.set(key, { at: this.now(), source, what: { digest }, ...(modifiedAt === undefined ? {} : { modifiedAt }) });
    this.derive();
  }

  private lookAlone(): void {
    if (this.links.length === 0 || this.alone !== null || this.asked !== null || this.now() - this.lastLook < LOOK_EVERY_MS) return;
    const run: Promise<unknown> = this.ask(this.links, false).finally(() => {
      if (this.alone === run) this.alone = null;
    });
    this.alone = run;
  }

  private async lookAsked(): Promise<LookOutcome> {
    const { opened } = this;
    // Its answers would come after those of this look and say less.
    await this.alone;
    if (this.opened !== opened) return "replaced";
    return this.links.length === 0 ? "nothing" : this.ask(this.links, true);
  }

  private async ask(links: readonly FileLink[], asked: boolean): Promise<LookOutcome> {
    const { sources, flow } = this.deps;
    const { opened } = this;
    this.lastLook = this.now();
    const files = [...new Map(links.map((l) => [fileKey(l), sourceLink(l)])).entries()];
    let answers: SourceLook[];
    try {
      answers = await sources.look({ token: flow.getState().token, links: files.map(([, link]) => link), asked });
    } catch (error) {
      this.log("Nach den Dateien der Teile konnte nicht gesehen werden", error);
      return this.opened === opened ? "failed" : "replaced";
    }
    if (this.opened !== opened) return "replaced";
    const confirmed = files.flatMap(([key, link], i) => {
      const answer = answers[i];
      return answer !== undefined && this.take(key, link.document, answer) && asked ? [{ key, source: this.seen.get(key)!.source! }] : [];
    });
    this.derive();
    if (confirmed.length > 0) await this.writePlaces(confirmed);
    return this.opened === opened ? "done" : "replaced";
  }

  /** Keeps what a look found. True for a file that holds the project of the link. */
  private take(key: string, document: string, look: SourceLook): boolean {
    const at = this.now();
    const keep = (what: Seen["what"]): void => void this.seen.set(key, { at, what, ...("source" in look ? { source: look.source, modifiedAt: look.modifiedAt } : {}) });
    switch (look.state) {
      case "unchanged":
        keep({ digest: look.digest });
        return true;
      case "head": {
        const head = readSourceHead(look.head);
        if (head?.document !== document) {
          keep({ state: head === null ? "damaged" : "otherProject", at });
          return false;
        }
        keep({ digest: head.digest });
        // From now on size and time are enough. Nothing depends on the answer.
        void this.deps.sources.remember({ source: look.source, document, digest: head.digest }).catch((error: unknown) => this.log("Der Stand einer Datei wurde nicht gemerkt", error));
        return true;
      }
      case "onlineOnly":
        keep({ state: "onlineOnly", at, modifiedAt: look.modifiedAt });
        return false;
      case "notLooked":
        // That the program does not go there by itself takes nothing away from what the user has seen there. After a click only "nowhere" says something about the place.
        if (this.nothingSeen(key) || look.why === "nowhere") keep({ state: "unseen", why: look.why });
        return false;
      case "unreadable":
        keep({ state: "unreadable", at, systemCode: look.systemCode });
        return false;
      case "refused":
        keep({ state: "refused", at, why: look.why });
        return false;
      case "missing":
      case "unreachable":
        keep({ state: look.state, at });
        return false;
    }
  }

  private nothingSeen(key: string): boolean {
    const what = this.seen.get(key)?.what;
    return what === undefined || ("state" in what && what.state === "unseen");
  }

  /**
   * The user confirmed where these files are. A folder in the link that says something else would make the program ask again the next time, so it is put right. The file
   * gets it with the next save: looking is no change of the document.
   */
  private async writePlaces(files: readonly { key: string; source: string }[]): Promise<void> {
    const { sources, flow, store } = this.deps;
    const { opened } = this;
    const { token } = flow.getState();
    if (token === null) return;
    try {
      const answers = await sources.folders({ token, files: files.map(({ source }) => ({ source })) });
      if (this.opened !== opened || flow.getState().token !== token) return;
      const byKey = new Map(files.map(({ key }, i) => [key, answers[i]]));
      store.settleLinkFolders((link) => folderText(byKey.get(fileKey(link)), link.folder));
    } catch (error) {
      this.log("Der Ordner einer Datei konnte nicht erfragt werden", error);
    }
  }

  private log(what: string, error: unknown): void {
    this.deps.log?.(`${what}: ${error instanceof Error ? error.message : String(error)}`);
  }

  private derive(): void {
    const parts = new Map(this.links.map((link) => [link.component, this.partFile(link)]));
    const those = (is: (part: PartFile) => boolean): string[] => [...parts.values()].filter(is).map((p) => p.component);
    const next: LinkWatchState = {
      looking: this.asked !== null,
      parts,
      newer: those((p) => p.state === "newer"),
      missing: those((p) => p.state === "missing"),
      toAsk: those((p) => p.state === "unseen" && p.why !== "notYet" && p.why !== "nowhere"),
    };
    // A document without such parts is every other one: nobody is told about nothing.
    if (parts.size === 0 && this.state.parts.size === 0 && next.looking === this.state.looking) return;
    this.state = next;
    for (const l of [...this.listeners]) l();
  }

  private partFile(link: FileLink): PartFile {
    const part = { component: link.component, file: link.file, ...folderField(link.folder) };
    const seen = this.seen.get(fileKey(link));
    if (seen === undefined) return { ...part, state: "unseen", why: "notYet" };
    if (!("digest" in seen.what)) return { ...part, ...seen.what };
    if (seen.what.digest === link.digest) return { ...part, state: "current", at: seen.at };
    return { ...part, state: "newer", at: seen.at, ...(seen.modifiedAt === undefined ? {} : { modifiedAt: seen.modifiedAt }) };
  }
}

const letGo = (step: KnownStep): void => {
  if (step.kind === "ready") step.cancel();
};

/** Whether what lies there is the project of the link. */
const canOpen = ({ state }: PartFile): boolean => state === "current" || state === "newer" || state === "onlineOnly";

const folderField = (folder: string | undefined): { folder?: string } => (folder === undefined ? {} : { folder });
