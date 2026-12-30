// The file flow: new, open, save, save as, the close question and the restore of a recovery entry, on top of the desktop file
// bridge (the main process moves bytes and keeps the lock file) and the engine (packs and reads the container). It owns what
// the page knows about the document's file (token, name, last saved) and talks to the user only through `Asker` (questions)
// and `NoticeStore` (quiet notices). No React, no DOM: the dialogs and the menu are views over it.
//
// Rules the flow keeps:
// - Nothing is replaced before the user has decided about unsaved changes, and a cancelled file dialog changes nothing.
// - A save packs the snapshot taken at the start, marks exactly that snapshot saved, and leaves the user where he was.
// - Every failure is shown (a problem dialog), the document stays as it was, and a failed save never loses changes.
// - One operation at a time: a second one waits for the first (also the close question).
// - A document whose model stopped the engine twice (engine hang guard) is not put into the window; when that only shows after it
//   was put there, or when the user cancels its first computation, it is closed again, unless it holds unsaved work (a restored
//   backup), which stays open without bodies.
import { EngineCommandError, EngineCrashedError, EngineNotRunningError, isCommandError } from "../engine/errors.ts";
import { recalculateOpened } from "../document/expression-bindings.ts";
import { withLinkFolders } from "../document/links.ts";
import type { DocumentStore } from "../document/store.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import type { Translate } from "../i18n/core.ts";
import type { Language } from "../i18n/types.ts";
import { fileNotices, type NoticeStore } from "./notices.ts";
import { DocumentCheckFailure, type FileEngine, type UnpackedDocument } from "./file-engine.ts";
import type { ModelEngineEvent } from "../model/model-sync.ts";
import type { ImportedDocument } from "./import.ts";
import { projectToInsert } from "./insert-project.ts";
import { foldersElsewhere } from "./link-place.ts";
import type { SourceFile } from "./link-types.ts";
import type { SourceLink } from "./source-types.ts";
import { problemFromBridge, problemFromDocumentCheck, problemFromPack, problemFromRefusal, problemFromUnpack, type FileProblem } from "./problem.ts";
import type { Asker, SaveContext } from "./prompts.ts";
import { RecoveryDialogModel } from "./recovery-model.ts";
import type { ProjectPictures } from "../render/pictures.ts";
import type { DialogLabels, FileErrorCode, FileOpenRequest, FileOpenResult, FileSaveResult, FilesBridge, RecoveryBridge, RecoveryEntryInfo } from "./types.ts";
import { PROJECT_FILE_EXTENSION } from "./types.ts";

/** What an operation ended with. "failed" means a problem was shown. */
export type FileOutcome = "done" | "cancelled" | "failed";

/** What the page knows about the file of the open document. */
export interface FileState {
  /** The opaque token of the bound file; null for a document that was never saved or opened. */
  token: string | null;
  /** "Halter.hcube"; null while untitled. */
  displayName: string | null;
  /** For display only (the page never sends a path anywhere). */
  displayPath: string | null;
  /** When the document was saved or opened; null when it never was. */
  lastSavedAt: Date | null;
}

export const noFile: FileState = { token: null, displayName: null, displayPath: null, lastSavedAt: null };

/** The file of a linked part that is to be opened: its key (source-types.ts), and what the link says about it. */
export interface SourceToOpen extends Pick<SourceLink, "document" | "file"> {
  source: string;
  /** Looks at the file once more after it could not be opened. True: what is there now says why (it is gone, for example), so no problem is shown. */
  lookAgain: () => Promise<boolean>;
}

/** The part of the page that knows about the open sketch and the 3D view; attached by the main window. */
export interface FileHost {
  /** The current view as a PNG whose longer side is at most `maxSide` pixels; null when it cannot be read. */
  thumbnail?: (maxSide: number) => Promise<Uint8Array | null>;
  /** Ends what is open before the document is replaced (a sketch, a running command); never throws. */
  prepareReplace?: () => Promise<void>;
  /** A document was opened and some of its values differed from their formulas: that many were calculated again (the formula counts). */
  recalculated?: (count: number) => void;
}

/** Writes the entry of the open document to the recovery folder; the flow tells it when the document is another one. */
export interface AutosaveControl {
  /**
   * Stops the old entry's writer, waits for a running write, deletes that entry, and starts one for `id`. `entryExists`:
   * the entry of `id` is on disk already (a restored backup), so it must go when the document is saved.
   */
  replace(id: string, options?: { entryExists?: boolean }): Promise<void>;
}

/** The mesh files of the open document (model/meshes.ts). */
export interface MeshFiles {
  add(checksum: string, bytes: Uint8Array): void;
  missingOf(doc: HalfCubeDocument): string[];
}

/** A file chosen to import: its name and its bytes; what it is, is found from the content (files/import.ts). */
export interface ImportSource {
  displayName: string;
  bytes: Uint8Array;
  /** For a project file chosen in the desktop program: the key of its place (source-types.ts). */
  source?: string;
}

/** Hands a file to import to the import dialog; false when it did not open (what kept it was told to the user). */
export type ImportDialogOpener = (source: ImportSource, preset: { target: "new"; confirmed: true }) => boolean;

/** Where the page keeps the identity of the file across a reload (session storage). */
export interface IdentityStore {
  read(): StoredIdentity | null;
  write(identity: StoredIdentity | null): void;
}

export interface StoredIdentity {
  file: Pick<FileState, "token" | "displayName" | "displayPath">;
  dirty: boolean;
  recoveryId: string;
}

export interface FileFlowDeps {
  store: DocumentStore;
  bridge: Pick<FilesBridge, "open" | "save" | "release" | "sources"> & { recovery: RecoveryBridge };
  engine: FileEngine;
  asker: Asker;
  notices?: NoticeStore;
  /** A fresh empty document (New). */
  createDocument: () => HalfCubeDocument;
  /** The language and the translate function at this moment (they change while the program runs). */
  text: () => { t: Translate; language: Language };
  autosave?: AutosaveControl;
  /** Whether the engine client would refuse to compute a document (it stopped the engine twice); ModelSync.refusalFor. */
  modelGuard?: { refusalFor(document: HalfCubeDocument): Error | null };
  identity?: IdentityStore;
  meshes?: MeshFiles;
  /** The rendered pictures of the open project; without it the pictures of a file are dropped at the next save. */
  pictures?: ProjectPictures;
  /** Another document took the place of the open one. */
  replaced?: () => void;
  /** Shows the import dialog for a file the open dialog returned (STEP, IGES, 3MF, STL, OBJ); without it such a file cannot be imported (HC-FILE-016). */
  importDialog?: ImportDialogOpener;
  newRecoveryId?: () => string;
  now?: () => Date;
  log?: (line: string) => void;
}

/** After so many searches a source of mesh files that cannot be read counts as having none. */
export const MESH_SEARCH_TRIES = 3;

/** The longest side of the thumbnail in the file. */
export const THUMBNAIL_MAX_SIDE = 512;

const baseName = (name: string): string => (name.toLowerCase().endsWith(PROJECT_FILE_EXTENSION) ? name.slice(0, -PROJECT_FILE_EXTENSION.length) : name);

export class FileFlow {
  private readonly deps: FileFlowDeps;
  private state: FileState = noFile;
  private recoveryId: string;
  private host: FileHost = {};
  private chain: Promise<unknown> = Promise.resolve();
  private savingSince: number | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly offDirty: () => void;
  private readonly readListeners = new Set<(project: SourceFile) => void>();
  private readonly partListeners = new Set<(component: string, project: SourceFile) => void>();

  constructor(deps: FileFlowDeps) {
    this.deps = deps;
    const stored = deps.identity?.read() ?? null;
    this.recoveryId = stored?.recoveryId ?? (deps.newRecoveryId ?? defaultRecoveryId)();
    this.inheritedEntry = stored !== null;
    if (stored) {
      // After a reload of the page the document comes back from the session; so does its file and whether it was unsaved.
      this.state = { ...stored.file, lastSavedAt: null };
      if (stored.dirty) deps.store.markUnsaved();
      this.picturesToRead = stored.file.token !== null;
    }
    this.offDirty = deps.store.subscribeDirty(() => this.persist());
    this.persist();
  }

  // ---- state -------------------------------------------------------------------------------------------------------

  getState = (): FileState => this.state;

  /**
   * Since when a save has been at work (performance.now), null when none is. While the user chooses a file or answers a question nothing is at work.
   */
  getSavingSince = (): number | null => this.savingSince;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The id of the open document's autosave entry. */
  get documentRecoveryId(): string {
    return this.recoveryId;
  }

  /** True when the document kept its id across a reload of the page, so an entry of it may be on disk already. */
  readonly inheritedEntry: boolean;

  /** Whether "Speichern" has something to do: unsaved changes, or a document that has no file yet. */
  get canSave(): boolean {
    return this.deps.store.isDirty || this.state.token === null;
  }

  /** The name the tab and the dialogs use. */
  get name(): string {
    return this.state.displayName ?? this.deps.text().t("main.title.untitled");
  }

  /** The window attaches what the flow cannot know (the 3D view, the open sketch). Returns the detach function. */
  attachHost(host: FileHost): () => void {
    this.host = host;
    return () => {
      if (this.host === host) this.host = {};
    };
  }

  dispose(): void {
    this.offDirty();
    this.listeners.clear();
    this.readListeners.clear();
    this.partListeners.clear();
  }

  // ---- the operations (each waits for the one before) ------------------------------------------------------------------

  /** New: a fresh untitled document. Asks about unsaved changes first. */
  newDocument(): Promise<FileOutcome> {
    return this.run("HC-FILE-014", async () => {
      if (!(await this.confirmReplace("new"))) return "cancelled";
      await this.host.prepareReplace?.();
      await this.replaceWith(this.deps.createDocument(), { file: noFile, dirty: false });
      return "done";
    });
  }

  /** Open: asks about unsaved changes, then a file dialog (or the file of `token`), then reads it. */
  open(options: { token?: string | undefined } = {}): Promise<FileOutcome> {
    return this.run("HC-FILE-001", async () => {
      if (!(await this.confirmReplace("open"))) return "cancelled";
      return this.openFile(options.token);
    });
  }

  /** Opens the file of a linked part in the place of the open document, after the question about unsaved changes. "noFile": `lookAgain` found out why it cannot be had. Only after a click. */
  openSource(file: SourceToOpen): Promise<FileOutcome | "noFile"> {
    const { recoveryId } = this;
    return this.run("HC-FILE-001", async () => {
      // Another document was opened while this waited: the part that was clicked is not there any more.
      if (this.recoveryId !== recoveryId) return "cancelled";
      if (!(await this.confirmReplace("open"))) return "cancelled";
      return this.openFile(file);
    });
  }

  /** Save: to the bound file; a document without a file asks for one. */
  save(): Promise<FileOutcome> {
    return this.run("HC-FILE-014", async () => outcomeOfSave(await this.doSave(false, undefined)));
  }

  /** Save as: always asks for a file (or uses the file of `token`). */
  saveAs(options: { token?: string | undefined } = {}): Promise<FileOutcome> {
    return this.run("HC-FILE-014", async () => outcomeOfSave(await this.doSave(true, options.token)));
  }

  /**
   * The answer to "may this window close?": true when there is nothing unsaved, the changes were saved, or the user chose
   * not to save; false when he cancelled or saving failed (the problem is shown).
   */
  closeRequest(): Promise<boolean> {
    return this.run("HC-FILE-014", async () => ((await this.confirmReplace("close")) ? "done" : "cancelled")).then((r) => r === "done");
  }

  /** The entries a crashed HalfCube left behind. Shows the recovery dialog when there are any; never throws. */
  async checkRecovery(): Promise<void> {
    let entries: readonly RecoveryEntryInfo[];
    try {
      const listed = await this.deps.bridge.recovery.list();
      if (listed.kind === "error") {
        this.log(`Wiederherstellung: Liste der Sicherungen nicht lesbar (${listed.error.code}: ${listed.error.systemText})`);
        await this.showProblem(problemFromBridge({ ...listed.error, code: "HC-FILE-021" }, this.name));
        return;
      }
      entries = listed.entries;
    } catch (error) {
      this.log(`Wiederherstellung: Liste der Sicherungen nicht lesbar (${error instanceof Error ? error.message : String(error)})`);
      return;
    }
    if (entries.length === 0) return;
    const model = new RecoveryDialogModel(entries, {
      restore: (id) => this.restoreEntry(id),
      discard: (id) => this.discardEntry(id),
    });
    await this.deps.asker.ask<"recovery">({ kind: "recovery", model });
  }

  /** Restores one recovery entry into this window. The restored document is unsaved. */
  restoreEntry(id: string): Promise<FileOutcome> {
    return this.run("HC-FILE-021", async () => {
      const { bridge } = this.deps;
      if (!(await this.confirmReplace("restore"))) return "cancelled";
      let reply = await bridge.recovery.restore({ id });
      while (reply.kind === "locked") {
        const choice = await this.deps.asker.ask<"lock">({ kind: "lock", action: "restore", name: reply.displayName, path: reply.displayPath, holder: reply.holder });
        if (choice === "cancel") {
          await bridge.release(reply.token);
          return "cancelled";
        }
        reply = await bridge.recovery.restore({ id, token: reply.token, force: true });
      }
      if (reply.kind === "error") {
        await this.showProblem(problemFromBridge({ ...reply.error, code: "HC-FILE-021" }, this.name));
        return "failed";
      }
      const name = reply.original?.displayName ?? this.deps.text().t("main.title.untitled");
      let unpacked: UnpackedDocument;
      try {
        unpacked = await this.deps.engine.unpack(reply.bytes);
      } catch (error) {
        if (reply.original) await bridge.release(reply.original.token);
        await this.showProblem(this.unpackProblem(error, name));
        return "failed";
      }
      const refused = this.deps.modelGuard?.refusalFor(unpacked.doc);
      if (refused) {
        // The entry stays on disk; nothing in the window changes.
        if (reply.original && reply.original.token !== this.state.token) await bridge.release(reply.original.token);
        await this.showProblem(problemFromRefusal(refused, name, "notOpened"));
        return "failed";
      }
      await this.host.prepareReplace?.();
      const original = reply.original;
      await this.replaceWith(unpacked.doc, {
        file: original ? { token: original.token, displayName: original.displayName, displayPath: original.displayPath, lastSavedAt: null } : noFile,
        dirty: true,
        recoveryId: id,
        meshes: unpacked.meshes,
        picturesInFile: original !== undefined && original !== null,
      });
      if (original?.lock === "unavailable") this.lockNotice(original.displayName);
      if (reply.originalError) this.deps.notices?.show(this.restoreOriginalNotice(reply.originalError.systemText));
      if (unpacked.repaired) this.repairedNotice();
      if (unpacked.lostSurfaces) this.lostPicturesNotice(unpacked.lostSurfaces);
      return "done";
    });
  }

  /**
   * The model of the document that was just opened or restored did not get computed (ModelSync.onEngineEvent with context "open"):
   * the user cancelled its computation, or the engine client refused it. An unchanged opened document is closed again (a fresh
   * document takes its place); one with unsaved work (a restored backup) stays open, because closing it would delete its recovery
   * entry. A refusal is shown as HC-FILE-007. Events about another document than the one in the window are ignored.
   */
  modelTrouble(event: ModelEngineEvent): Promise<FileOutcome> {
    if (event.context !== "open") return Promise.resolve("cancelled");
    return this.run("HC-FILE-001", async () => {
      const { store } = this.deps;
      if (store.getSnapshot() !== event.document) return "cancelled";
      const name = this.name;
      const keep = store.isDirty;
      if (!keep) {
        await this.host.prepareReplace?.();
        if (store.getSnapshot() !== event.document) return "cancelled";
        await this.replaceWith(this.deps.createDocument(), { file: noFile, dirty: false });
      }
      if (event.kind === "refused") {
        await this.showProblem(problemFromRefusal(event.error, name, keep ? "kept" : "closed"));
        return "failed";
      }
      return "done";
    });
  }

  /** The search for mesh files that runs now: everyone who needs them waits for the same one. */
  private meshSearch: Promise<boolean> | null = null;
  /** Mesh files of this document that are neither in its backup nor in its project file. */
  private readonly lostMeshes = new Set<string>();
  /** How often a search ended without a clear answer (a source that could not be read). */
  private unclearSearches = 0;

  /** Whether the file was looked for in the backup and in the project file and is in neither, so writing a backup without it loses nothing. */
  isMeshLost = (checksum: string): boolean => this.lostMeshes.has(checksum);

  /**
   * After a reload of the page the document comes back from the session, but not the files of its meshes; undo can also go back to a file that was dropped.
   * They are in the last automatic backup of the document and in its project file: both are asked, in this order, until nothing is missing. Call it when the
   * engine is running. True when a file came back, so the model has to be computed again. Never throws: a step whose file stays away says so itself, and its
   * dialog can take the file again.
   */
  bringBackMeshes(): Promise<boolean> {
    this.meshSearch ??= this.searchMeshes().finally(() => {
      this.meshSearch = null;
    });
    return this.meshSearch;
  }

  private async searchMeshes(): Promise<boolean> {
    const { meshes, store, bridge, engine } = this.deps;
    if (!meshes) return false;
    const id = this.recoveryId;
    const missing = (): string[] => meshes.missingOf(store.getSnapshot()).filter((c) => !this.lostMeshes.has(c));
    const before = missing();
    if (before.length === 0) return false;
    const { token } = this.state;
    // A source is clear when there is none, or when it was read: what is not in it is not there. Anything else may work the next time.
    let clear = true;
    const sources: { name: string; read: () => Promise<Uint8Array | null> }[] = [
      {
        name: "Sicherung",
        read: async () => {
          const reply = await bridge.recovery.restore({ id, reread: true });
          if (reply.kind !== "restored") clear = false;
          return reply.kind === "restored" ? reply.bytes : null;
        },
      },
      {
        name: "Projektdatei",
        read: async () => {
          const reply = token !== null ? await bridge.open({ token }) : null;
          if (reply !== null && reply.kind !== "opened") clear = false;
          return reply?.kind === "opened" ? reply.bytes : null;
        },
      },
    ];
    for (const source of sources) {
      try {
        const bytes = await source.read();
        if (bytes === null) continue;
        const wanted = new Set(missing());
        for (const mesh of (await engine.unpack(bytes)).meshes ?? []) if (wanted.has(mesh.checksum)) meshes.add(mesh.checksum, mesh.bytes);
      } catch (error) {
        // An engine that went away has read nothing: that is no answer, and not counted as a try either.
        if (error instanceof EngineNotRunningError || error instanceof EngineCrashedError) return before.some((c) => !missing().includes(c));
        if (!(error instanceof EngineCommandError)) clear = false;
        this.log(`Netzdateien nicht aus der ${source.name} gelesen: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (missing().length === 0) break;
    }
    const left = missing();
    // Another document was opened meanwhile: the answer is about the one before.
    if (id !== this.recoveryId) return false;
    if (left.length > 0 && (clear || ++this.unclearSearches >= MESH_SEARCH_TRIES)) for (const checksum of left) this.lostMeshes.add(checksum);
    return left.length < before.length;
  }

  /** The pictures of this project are in its file and not here yet: neither a backup nor a page that was loaded again has them. */
  private picturesToRead = false;
  private pictureTries = 0;
  private pictureSearch: Promise<FileProblem | null> | null = null;

  /**
   * Fetches the pictures of the project from its file when they are not here (after a reload of the page, or a restored backup). Null when they are here or
   * there are none; otherwise why the file could not be read. A save waits for this, because it would write the file without them.
   */
  bringBackPictures(): Promise<FileProblem | null> {
    if (!this.picturesToRead) return Promise.resolve(null);
    this.pictureSearch ??= this.readPictures().finally(() => {
      this.pictureSearch = null;
    });
    return this.pictureSearch;
  }

  private async readPictures(): Promise<FileProblem | null> {
    const { pictures, bridge, engine } = this.deps;
    const { token } = this.state;
    const id = this.recoveryId;
    if (!pictures || token === null) {
      this.picturesToRead = false;
      return null;
    }
    let problem: FileProblem;
    try {
      const reply = await bridge.open({ token });
      if (reply.kind === "opened") {
        const read = await engine.unpack(reply.bytes);
        // Another document was opened meanwhile: the answer is about the one before.
        if (id !== this.recoveryId) return null;
        pictures.restore(read.pictures ?? []);
        this.picturesToRead = false;
        return null;
      }
      problem = reply.kind === "error" ? problemFromBridge(reply.error, this.name) : { code: "HC-FILE-001", name: this.name };
    } catch (error) {
      if (error instanceof EngineNotRunningError || error instanceof EngineCrashedError) return this.unpackProblem(error, this.name);
      problem = this.unpackProblem(error, this.name);
    }
    if (id !== this.recoveryId) return null;
    this.log(`Bilder nicht aus der Projektdatei gelesen (${problem.code}).`);
    // A file that is gone or broken for good must not keep the work from being saved forever.
    if (++this.pictureTries >= MESH_SEARCH_TRIES) this.picturesToRead = false;
    return problem;
  }

  /** Deletes one recovery entry (the user chose "Verwerfen"). Shows a problem when the main process cannot. */
  async discardEntry(id: string): Promise<FileOutcome> {
    try {
      const result = await this.deps.bridge.recovery.discard(id);
      if (result.kind === "error") {
        await this.showProblem(problemFromBridge({ ...result.error, code: "HC-FILE-021" }, this.name));
        return "failed";
      }
      return "done";
    } catch (error) {
      await this.showProblem({ code: "HC-FILE-021", name: this.name, systemText: error instanceof Error ? error.message : String(error) });
      return "failed";
    }
  }

  // ---- internals ---------------------------------------------------------------------------------------------------------

  /**
   * Runs an operation after the one before. An error nobody expected (the bridge itself failing) is shown as a problem with this
   * code and the system text, and the operation ends as "failed" (a close question: "no", so the window stays open and nothing is lost).
   */
  private run<T extends FileOutcome | "noFile">(code: FileErrorCode, job: () => Promise<T>): Promise<T | "failed"> {
    const guarded = async (): Promise<T | "failed"> => {
      try {
        return await job();
      } catch (error) {
        this.log(`Dateivorgang fehlgeschlagen (${code}): ${error instanceof Error ? error.message : String(error)}`);
        await this.showProblem({ code, name: this.name, systemCode: errorCodeOf(error), systemText: error instanceof Error ? error.message : String(error) });
        return "failed";
      }
    };
    const next = this.chain.then(guarded, guarded);
    this.chain = next;
    return next;
  }

  private log(line: string): void {
    this.deps.log?.(line);
  }

  private get notices(): NoticeStore {
    return this.deps.notices ?? fileNotices;
  }

  private showProblem(problem: FileProblem): Promise<void> {
    return this.deps.asker.ask<"problem">({ kind: "problem", problem });
  }

  /** True when the document may be replaced now (nothing unsaved, saved, or the user chose not to save). */
  private async confirmReplace(context: SaveContext): Promise<boolean> {
    if (!this.deps.store.isDirty) return true;
    const answer = await this.deps.asker.ask<"save">({ kind: "save", name: this.name, lastSavedAt: this.state.lastSavedAt, context });
    if (answer === "cancel") return false;
    if (answer === "discard") return true;
    return (await this.doSave(false, undefined)) === "saved";
  }

  private openFile(token: string | undefined): Promise<FileOutcome>;
  private openFile(file: SourceToOpen): Promise<FileOutcome | "noFile">;
  private async openFile(from: string | undefined | SourceToOpen): Promise<FileOutcome | "noFile"> {
    const { bridge, engine } = this.deps;
    const labels = this.dialogLabels();
    const part = typeof from === "object" ? from : null;
    const failed = async (problem: FileProblem): Promise<"failed" | "noFile"> => {
      if (part !== null && (await part.lookAgain())) return "noFile";
      await this.showProblem(problem);
      return "failed";
    };
    let result: FileOpenResult;
    if (typeof from !== "object") result = await bridge.open({ ...(from !== undefined ? { token: from } : {}), labels: labels.open });
    else if (bridge.sources) result = await bridge.sources.open(from.source);
    else return failed({ code: "HC-FILE-001", name: from.file });
    while (result.kind === "locked") {
      const choice = await this.deps.asker.ask<"lock">({ kind: "lock", action: "open", name: result.displayName, path: result.displayPath, holder: result.holder });
      if (choice === "cancel") {
        await bridge.release(result.token);
        return "cancelled";
      }
      result = await bridge.open({ token: result.token, force: true, labels: labels.open });
    }
    if (result.kind === "cancelled") return "cancelled";
    if (result.kind === "error") return failed(problemFromBridge(result.error, part?.file ?? baseNameOf(result.error.path) ?? this.name));
    if (result.kind === "imported") return this.importFile(result.displayName, result.bytes);
    let unpacked: UnpackedDocument;
    try {
      unpacked = await engine.unpack(result.bytes);
    } catch (error) {
      await bridge.release(result.token);
      return failed(this.unpackProblem(error, result.displayName, result.displayPath));
    }
    if (part !== null && unpacked.doc.documentId !== part.document) {
      // Another project took its place since it was looked at.
      await bridge.release(result.token);
      return failed({ code: "HC-FILE-001", name: result.displayName });
    }
    const refused = this.deps.modelGuard?.refusalFor(unpacked.doc);
    if (refused) {
      if (result.token !== this.state.token) await bridge.release(result.token);
      await this.showProblem(problemFromRefusal(refused, result.displayName, "notOpened"));
      return "failed";
    }
    await this.host.prepareReplace?.();
    await this.replaceWith(unpacked.doc, {
      file: { token: result.token, displayName: result.displayName, displayPath: result.displayPath, lastSavedAt: validDate(unpacked.savedAt) ?? this.now() },
      dirty: false,
      meshes: unpacked.meshes,
      pictures: unpacked.pictures,
    });
    if (result.lock === "unavailable") this.lockNotice(result.displayName);
    if (unpacked.repaired) this.repairedNotice();
    return "done";
  }

  /**
   * A file the open dialog returned as one to import (STEP, IGES, 3MF, STL, OBJ) goes to the import dialog, with the target "new document": what the file is,
   * the dialog finds out from its content and the engine reads it there. The document is replaced only when the user presses "Importieren".
   */
  private async importFile(displayName: string, bytes: Uint8Array): Promise<FileOutcome> {
    if (!this.deps.importDialog) {
      await this.showProblem({ code: "HC-FILE-016", name: displayName });
      return "failed";
    }
    // "Open" asked about unsaved changes before the file dialog, so the dialog need not ask again when the user takes "as a new document".
    return this.deps.importDialog({ displayName, bytes }, { target: "new", confirmed: true }) ? "done" : "cancelled";
  }

  /**
   * "Importieren…": asks for a file to import with the native dialog; a project is one too, it is inserted and not opened. Null when the user cancelled or the file could not be read (a problem is
   * shown). The page never gets a path; nothing keeps hold of the file.
   */
  pickImport(): Promise<ImportSource | null> {
    const { t } = this.deps.text();
    return this.pick({ importOnly: true, labels: { title: t("steps.import.openTitle"), importFilterName: t("files.nativeDialog.importProjectFilterName") } });
  }

  private async pick(request: FileOpenRequest): Promise<ImportSource | null> {
    const { bridge } = this.deps;
    try {
      const result = await bridge.open(request);
      if (result.kind === "imported") return { displayName: result.displayName, bytes: result.bytes, ...(result.source !== undefined ? { source: result.source } : {}) };
      if (result.kind === "error") {
        // Where only a project can be chosen, a file of another kind is refused: the words say what is needed.
        const forPart = request.projectOnly === true && result.error.code === "HC-FILE-003";
        await this.showProblem({ ...problemFromBridge(result.error, baseNameOf(result.error.path) ?? this.name), ...(forPart ? { forPart } : {}) });
      } else if (result.kind !== "cancelled") {
        // The main process answers an import request only with these; anything else holds a token that is let go.
        if (result.kind === "opened" || result.kind === "locked") await bridge.release(result.token);
        await this.showProblem({ code: "HC-FILE-009", name: this.name });
      }
    } catch (error) {
      this.log(`Importdatei nicht gewählt: ${error instanceof Error ? error.message : String(error)}`);
      await this.showProblem({ code: "HC-FILE-001", name: this.name, systemCode: errorCodeOf(error), systemText: error instanceof Error ? error.message : String(error) });
    }
    return null;
  }

  /**
   * The import dialog's "Importieren" with the target "new document": the document `make` builds from a fresh empty one takes the open document's place, as a
   * new, untitled document with unsaved changes. Unsaved work in the open document is asked about first (nothing in a document that is empty and was never
   * saved, nor when `confirmed` says the question was asked already); "cancelled" when the user keeps it. The model guard's refusal is shown as HC-FILE-007.
   */
  importAsNew(make: (empty: HalfCubeDocument) => ImportedDocument, name: string, options: { confirmed?: boolean } = {}): Promise<FileOutcome> {
    return this.run("HC-FILE-001", async () => {
      const { store } = this.deps;
      const empty = store.getSnapshot().timeline.length === 0 && this.state.token === null;
      if (!empty && options.confirmed !== true && !(await this.confirmReplace("open"))) return "cancelled";
      const imported = make(this.deps.createDocument());
      const refused = this.deps.modelGuard?.refusalFor(imported.doc);
      if (refused) {
        await this.showProblem(problemFromRefusal(refused, name, "notOpened"));
        return "failed";
      }
      await this.host.prepareReplace?.();
      await this.replaceWith(imported.doc, { file: noFile, dirty: true, meshes: imported.files });
      return "done";
    });
  }

  /** Asks for a project file with the native dialog, which offers nothing else, and reads it, for a part that is to be the part of it. Null when the user cancelled or the file cannot be read (a problem is shown). */
  async pickProject(): Promise<SourceFile | null> {
    const { t } = this.deps.text();
    const source = await this.pick({ projectOnly: true, labels: { title: t("files.nativeDialog.partTitle"), filterName: t("files.nativeDialog.filterName") } });
    if (source === null) return null;
    const read = await this.readProject(source);
    if (read.ok) return read.project;
    await this.showProblem(read.problem);
    return null;
  }

  /**
   * Reads a project file that is to be inserted into the open document or to become a part of it, in the state it has when it is opened. Touches nothing: the document, its file and its
   * meshes stay as they are. What is wrong with the file is the same as when it is opened. What the project would say about its place comes with it (SourceFile.place),
   * so it can be shown before the file is linked. This computer remembers the place only when the file becomes the one of a part (SourceFile.isFileOf): the project does
   * not say on which drive a file is, so a copy that was only looked at would be taken for the file of a part that has the same name.
   */
  async readProject(source: ImportSource): Promise<{ ok: true; project: SourceFile } | { ok: false; problem: FileProblem }> {
    try {
      const { doc, digest, meshes } = await this.deps.engine.unpack(source.bytes);
      const key = source.source;
      const place = key === undefined ? undefined : await this.placeOf(key);
      const project: SourceFile = {
        doc: projectToInsert(doc),
        files: meshes ?? [],
        file: source.displayName,
        digest,
        ...(key !== undefined ? { source: key } : {}),
        ...(place ? { place } : {}),
        isFileOf: (component) => {
          // Not waited for: the part does not need it. The page only learns that it failed, never where the file is.
          if (key !== undefined) void this.deps.bridge.sources?.remember({ source: key, document: doc.documentId, digest }).catch((error: unknown) => this.log(`Ort der Datei nicht gemerkt: ${error instanceof Error ? error.message : String(error)}`));
          for (const l of [...this.partListeners]) l(component, project);
        },
      };
      for (const l of [...this.readListeners]) l(project);
      return { ok: true, project };
    } catch (error) {
      return { ok: false, problem: this.unpackProblem(error, source.displayName) };
    }
  }

  private async placeOf(source: string): Promise<SourceFile["place"]> {
    try {
      return (await this.deps.bridge.sources?.folders({ token: this.state.token, files: [{ source }] }))?.[0];
    } catch (error) {
      this.log(`Ordner der Datei nicht erfragt: ${error instanceof Error ? error.message : String(error)}`);
      return undefined;
    }
  }

  /** Calls back when a file that was read is the one of a part from now on (SourceFile.isFileOf). Returns the remover. */
  onFileOfPart(listener: (component: string, project: SourceFile) => void): () => void {
    this.partListeners.add(listener);
    return () => {
      this.partListeners.delete(listener);
    };
  }

  /** Calls back with every project file that was read for a part: what is known about its state is newer than any look at it. Returns the remover. */
  onProjectRead(listener: (project: SourceFile) => void): () => void {
    this.readListeners.add(listener);
    return () => {
      this.readListeners.delete(listener);
    };
  }

  /** Reads the file of a linked part by its key (source-types.ts), without a dialog; `file` is its name for the messages. Null when it cannot be read (a problem is shown). Only after a click. */
  async readSource(source: string, file: string): Promise<SourceFile | null> {
    let problem: FileProblem;
    try {
      const result = await this.deps.bridge.sources?.read(source);
      if (result?.kind === "read") {
        const read = await this.readProject(result);
        if (read.ok) return read.project;
        problem = read.problem;
      } else problem = result ? problemFromBridge(result.error, file) : { code: "HC-FILE-001", name: file };
    } catch (error) {
      problem = { code: "HC-FILE-001", name: file, systemCode: errorCodeOf(error), systemText: error instanceof Error ? error.message : String(error) };
    }
    await this.showProblem(problem);
    return null;
  }

  private unpackProblem(error: unknown, name: string, path?: string): FileProblem {
    if (error instanceof DocumentCheckFailure) return problemFromDocumentCheck(error.problems, name, path, error.limit);
    return problemFromUnpack(error, name, this.deps.engine.supportedFormat(), path);
  }

  /** Saves the document as it is now. Returns what happened; problems are shown here. */
  private async doSave(saveAs: boolean, token: string | undefined): Promise<"saved" | "cancelled" | "failed"> {
    const { bridge, engine, store } = this.deps;
    const unread = await this.bringBackPictures();
    if (unread && this.picturesToRead) {
      await this.showProblem(unread);
      return "failed";
    }
    // Everything below belongs to this snapshot: edits made while the file is written keep the document unsaved.
    const snapshot = store.getSnapshot();
    const written = store.snapshotToWrite();
    const pictures = this.deps.pictures?.list() ?? [];
    const before = this.state;
    const name = this.name;
    const labels = this.dialogLabels();

    const done = this.savingStarted();
    let thumbnail: Uint8Array | undefined;
    try {
      thumbnail = (await this.host.thumbnail?.(THUMBNAIL_MAX_SIDE)) ?? undefined;
    } catch (error) {
      this.log(`Vorschaubild nicht lesbar, es wird ohne gespeichert: ${error instanceof Error ? error.message : String(error)}`);
    }

    const pack = async (doc: HalfCubeDocument): Promise<Uint8Array> => {
      try {
        return await engine.pack(doc, thumbnail, pictures);
      } catch (error) {
        // A picture must never keep the work from being saved: one more try without it, unless the engine is gone.
        if (thumbnail === undefined || !isCommandError(error)) throw error;
        this.log(`Packen mit Vorschaubild abgelehnt (${error.code}), es wird ohne gespeichert: ${error.message}`);
        return engine.pack(doc, undefined, pictures);
      }
    };
    let bytes: Uint8Array;
    try {
      bytes = await pack(written);
    } catch (error) {
      done();
      await this.showProblem(problemFromPack(error, name));
      return "failed";
    }

    // Save as without a token asks the main process for a file (its dialog); with a token it writes to that file.
    const suggestedName = `${baseName(name)}${PROJECT_FILE_EXTENSION}`;
    const target = token ?? before.token;
    const asksForFile = (saveAs && token === undefined) || target === null;
    if (asksForFile) done();
    let result: FileSaveResult;
    try {
      result = await bridge.save({ token: target, saveAs: saveAs && token === undefined, bytes, suggestedName, labels: labels.save });
    } finally {
      done();
    }
    while (result.kind === "locked") {
      const choice = await this.deps.asker.ask<"lock">({ kind: "lock", action: "save", name: result.displayName, path: result.displayPath, holder: result.holder });
      if (choice === "cancel") {
        // The token of a locked target that was never bound is released; the document's own file stays as it is.
        if (result.token !== before.token) await bridge.release(result.token);
        return "cancelled";
      }
      result = await bridge.save({ token: result.token, saveAs: false, bytes, force: true, labels: labels.save });
    }
    if (result.kind === "cancelled") return "cancelled";
    if (result.kind === "error") {
      await this.showProblem(problemFromBridge(result.error, baseNameOf(result.error.path) ?? name));
      return "failed";
    }

    // Saved. A save under a new file hands back a new token; the old one is let go. The folders of linked parts are asked for before that: they are told from the old place.
    const { token: now } = result;
    const folderOf = before.token === now ? null : await foldersElsewhere(bridge.sources, () => [written, store.getSnapshot(), ...store.history()], now, before.token);
    if (before.token !== null && before.token !== now) await bridge.release(before.token);
    this.setState({ token: now, displayName: result.displayName, displayPath: result.displayPath, lastSavedAt: this.now() });
    store.markSaved(snapshot);
    // A picture that was finished or deleted while the file was written is not in it.
    if (this.deps.pictures && this.deps.pictures.list() !== pictures && !samePictures(this.deps.pictures.list(), pictures)) store.markUnsaved();
    if (folderOf !== null) {
      store.settleLinkFolders(folderOf);
      const settled = withLinkFolders(written, folderOf);
      if (settled !== written) await this.saveAgain(async () => bridge.save({ token: now, saveAs: false, bytes: await pack(settled), suggestedName, labels: labels.save }));
    }
    if (result.lock === "unavailable") this.lockNotice(result.displayName);
    return "saved";
  }

  /**
   * Writes the file that was just saved once more, with the folders of its linked parts as they are told from its place: that place is only known since the user chose
   * it. When it fails the file is a whole project all the same, only without the folders; the document then counts as changed, so the next save writes them.
   */
  private async saveAgain(save: () => Promise<FileSaveResult>): Promise<void> {
    const done = this.savingStarted();
    let failure: string;
    try {
      const result = await save();
      if (result.kind === "saved") return;
      failure = result.kind === "error" ? result.error.code : result.kind;
    } catch (error) {
      failure = isCommandError(error) ? error.code : (errorCodeOf(error) ?? "Fehler");
    } finally {
      done();
    }
    this.log(`Ordner der Teile aus Dateien nicht in die Projektdatei geschrieben (${failure}).`);
    this.deps.store.markUnsaved();
  }

  /** Marks a save as being at work; the returned function ends it (more than once does no harm). */
  private savingStarted(): () => void {
    const since = performance.now();
    this.savingSince = since;
    this.emitState();
    return () => {
      if (this.savingSince !== since) return;
      this.savingSince = null;
      this.emitState();
    };
  }

  /** Puts a document into the window: the old file is let go, the autosave entry of the old document goes, the new one starts. */
  private async replaceWith(doc: HalfCubeDocument, next: { file: FileState; dirty: boolean; recoveryId?: string; meshes?: UnpackedDocument["meshes"]; pictures?: UnpackedDocument["pictures"]; picturesInFile?: boolean }): Promise<void> {
    const { store, bridge } = this.deps;
    const oldToken = this.state.token;
    if (oldToken !== null && oldToken !== next.file.token) {
      try {
        await bridge.release(oldToken);
      } catch (error) {
        this.log(`Datei konnte nicht freigegeben werden: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const recoveryId = next.recoveryId ?? (this.deps.newRecoveryId ?? defaultRecoveryId)();
    // A stored value that differs from its formula is replaced by the formula's result (a file edited by hand, or written by another
    // version); the window says so quietly. The document counts as it was opened: nothing the user did.
    const opened = recalculateOpened(doc);
    // Before the document: the model is sent to the engine as soon as it is loaded, and its meshes go first.
    for (const mesh of next.meshes ?? []) this.deps.meshes?.add(mesh.checksum, mesh.bytes);
    store.load(opened.doc);
    this.deps.pictures?.replace(next.pictures ?? []);
    this.deps.replaced?.();
    this.picturesToRead = next.picturesInFile === true;
    this.pictureTries = 0;
    if (opened.count > 0) this.host.recalculated?.(opened.count);
    if (next.dirty) store.markUnsaved();
    this.recoveryId = recoveryId;
    this.lostMeshes.clear();
    this.unclearSearches = 0;
    this.setState(next.file);
    this.persist();
    try {
      // An id that was handed in (a restored backup) has an entry on disk already; a fresh id has none yet.
      await this.deps.autosave?.replace(recoveryId, { entryExists: next.recoveryId !== undefined });
    } catch (error) {
      this.log(`Autosave konnte nicht umgestellt werden: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private setState(next: FileState): void {
    this.state = next;
    this.persist();
    this.emitState();
  }

  private emitState(): void {
    for (const l of [...this.listeners]) l();
  }

  private persist(): void {
    this.deps.identity?.write(this.state.token === null && !this.deps.store.isDirty ? null : {
      file: { token: this.state.token, displayName: this.state.displayName, displayPath: this.state.displayPath },
      dirty: this.deps.store.isDirty,
      recoveryId: this.recoveryId,
    });
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))();
  }

  private dialogLabels(): { open: DialogLabels; save: DialogLabels } {
    const { t } = this.deps.text();
    const filterName = t("files.nativeDialog.filterName");
    return {
      open: { title: t("files.nativeDialog.openTitle"), filterName, importFilterName: t("files.nativeDialog.importFilterName") },
      save: { title: t("files.nativeDialog.saveTitle"), filterName },
    };
  }

  private lockNotice(name: string): void {
    const { t } = this.deps.text();
    this.notices.show({
      key: "lock-unavailable",
      code: "HC-FILE-030",
      headline: t("files.notice.lockUnavailableTitle"),
      details: [{ kind: "text", text: t("files.notice.lockUnavailableText", { name }) }],
    });
  }

  /** Some characters of names were beyond saving and are replaced. */
  private repairedNotice(): void {
    const { t } = this.deps.text();
    this.deps.notices?.clear("repaired");
    this.deps.notices?.show({ key: "repaired", code: "HC-FILE-021", headline: t("files.notice.repairedTitle"), details: [{ kind: "text", text: t("files.notice.repairedText") }] });
  }

  /** The backup was written when pictures of these surfaces were nowhere any more: they show their plain values now. */
  private lostPicturesNotice(names: readonly string[]): void {
    const { t } = this.deps.text(), most = 8;
    const appearances = names.length > most ? `${names.slice(0, most).join(", ")}, …` : names.join(", ");
    this.deps.notices?.clear("lost-pictures");
    this.deps.notices?.show({ key: "lost-pictures", code: "HC-FILE-021", headline: t("files.notice.lostPicturesTitle"), details: [{ kind: "text", text: t("files.notice.lostPicturesText", { appearances }) }] });
  }

  private restoreOriginalNotice(systemText: string) {
    const { t } = this.deps.text();
    return {
      key: "restore-original",
      code: "HC-FILE-021",
      headline: t("files.notice.restoreOriginalTitle"),
      details: [{ kind: "text" as const, text: t("files.notice.restoreOriginalText") }, ...(systemText ? [{ kind: "code" as const, text: systemText }] : [])],
    };
  }
}

/** Whether two lists hold the same pictures in the same order. */
const samePictures = (a: readonly { checksum: string }[], b: readonly { checksum: string }[]): boolean => a.length === b.length && a.every((p, i) => p.checksum === b[i]!.checksum);

/** The operating system code of an error that carries one ("ENOENT"), or undefined. */
function errorCodeOf(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : undefined;
}

function outcomeOfSave(result: "saved" | "cancelled" | "failed"): FileOutcome {
  return result === "saved" ? "done" : result;
}

function validDate(iso: string | undefined): Date | null {
  if (iso === undefined) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The last part of a path, for a headline when only a path is known. */
function baseNameOf(path: string): string | undefined {
  if (path === "") return undefined;
  const parts = path.split(/[\\/]/);
  return parts[parts.length - 1] || undefined;
}

function defaultRecoveryId(): string {
  return globalThis.crypto.randomUUID();
}
