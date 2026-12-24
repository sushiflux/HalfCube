// Runs the autosave of the open document: one scheduler per document (autosave.ts), the writer that packs the document and
// hands it to the main process (autosave-writer.ts), and the one calm notice when writing fails (HC-FILE-020). The flow tells
// it when the document is another one (`replace`), which retires the old entry before the new one starts.
import type { DocumentStore } from "../document/store.ts";
import type { Translate } from "../i18n/core.ts";
import type { Language } from "../i18n/types.ts";
import { EngineCrashedError, EngineNotRunningError } from "../engine/errors.ts";
import { MeshFilesPending } from "./backup-pack.ts";
import type { FileEngine } from "./file-engine.ts";
import { AutosaveScheduler, type AutosaveOptions, type AutosaveOutcome, type AutosaveState } from "./autosave.ts";
import { createRecoveryWriter } from "./autosave-writer.ts";
import type { AutosaveControl } from "./flow.ts";
import type { NoticeStore } from "./notices.ts";
import { HistoryTooLong } from "./pack.ts";
import { limitValues } from "./problem.ts";
import type { RecoveryBridge } from "./types.ts";

export const AUTOSAVE_NOTICE_KEY = "autosave";

/** The system code that marks "not possible for a moment" (no engine, mesh files still being fetched): not a problem of the disk, so no notice. */
export const NOT_YET_CODE = "NOT_YET";

export interface DocumentAutosaveOptions {
  store: DocumentStore;
  recovery: Pick<RecoveryBridge, "write" | "discard">;
  engine: Pick<FileEngine, "pack">;
  notices: NoticeStore;
  /** The name and file token of the open document (they change with save and open). */
  getFile: () => { displayName: string; token: string | null };
  text: () => { t: Translate; language: Language };
  /** Timing overrides for tests. */
  scheduler?: Pick<AutosaveOptions, "now" | "timers" | "quietMs" | "maxWaitMs" | "retryMs">;
  log?: (line: string) => void;
}

interface Running {
  id: string;
  scheduler: AutosaveScheduler;
  off: () => void;
}

export class DocumentAutosave implements AutosaveControl {
  private readonly options: DocumentAutosaveOptions;
  private running: Running | null = null;
  /** The write that is in flight, so a retiring entry is deleted after it and not before. */
  private inflight: Promise<unknown> = Promise.resolve();

  constructor(options: DocumentAutosaveOptions) {
    this.options = options;
  }

  /** The state of the running scheduler (tests and the UI read it). */
  get state(): AutosaveState | null {
    return this.running?.scheduler.getState() ?? null;
  }

  /**
   * Starts the autosave of the document with this entry id. A document that is dirty already is written soon.
   * `entryExists`: an entry with this id is on disk already (restored document, document kept across a reload), so saving the
   * document deletes it like it deletes an entry written here.
   */
  start(id: string, entryExists = false): void {
    const { store, recovery, engine } = this.options;
    const writer = createRecoveryWriter({
      recovery,
      id,
      getDocument: () => store.snapshotToWrite(),
      getDisplayName: () => this.options.getFile().displayName,
      getToken: () => this.options.getFile().token,
      pack: (doc) => engine.pack(doc),
    });
    const scheduler = new AutosaveScheduler({
      ...this.options.scheduler,
      entryExists,
      isDirty: () => store.isDirty,
      write: () => {
        const run = this.guardedWrite(writer.write());
        this.inflight = run;
        return run;
      },
      discard: () => writer.discard(),
      ...(this.options.log ? { log: this.options.log } : {}),
    });
    const offs = [
      store.subscribe(() => scheduler.notify()),
      store.subscribeDirty(() => scheduler.notify()),
      scheduler.subscribe(() => this.showState(scheduler.getState())),
    ];
    this.running = { id, scheduler, off: () => offs.forEach((off) => off()) };
    scheduler.notify();
  }

  async replace(id: string, options: { entryExists?: boolean } = {}): Promise<void> {
    const old = this.running;
    this.running = null;
    if (old) {
      old.off();
      old.scheduler.dispose();
      try {
        await this.inflight;
      } catch {
        // The failed write was reported through the scheduler's state; the entry is deleted below either way.
      }
      this.options.notices.clear(AUTOSAVE_NOTICE_KEY);
      if (old.id !== id) {
        const result = await this.options.recovery.discard(old.id).catch((error: unknown) => ({ kind: "error" as const, error: { systemText: error instanceof Error ? error.message : String(error) } }));
        if (result.kind === "error") this.options.log?.(`Autosave-Eintrag ${old.id} nicht gelöscht: ${result.error.systemText}`);
      }
    }
    this.start(id, options.entryExists === true);
  }

  /** Stops writing (the window closes). The entry is not touched: the closing decision deletes it. */
  stop(): void {
    this.running?.off();
    this.running?.scheduler.dispose();
    this.running = null;
  }

  /**
   * The engine being away for a moment, or mesh files that are still being fetched, are no autosave problem: the scheduler tries again soon. A document
   * too large for a project file keeps its two sizes, so the notice can say what is wrong: the user learns it here, before he wants to save.
   */
  private async guardedWrite(write: Promise<AutosaveOutcome>): Promise<AutosaveOutcome> {
    try {
      return await write;
    } catch (error) {
      if (error instanceof EngineNotRunningError || error instanceof EngineCrashedError || error instanceof MeshFilesPending) {
        return { ok: false, soon: true, error: { code: "HC-FILE-020", systemCode: NOT_YET_CODE, systemText: error.message, path: "" } };
      }
      if (error instanceof HistoryTooLong) {
        return { ok: false, error: { code: "HC-FILE-020", systemCode: "", systemText: error.message, path: "", size: error.limit.actual, maxSize: error.limit.allowed } };
      }
      throw error;
    }
  }

  private showState(state: AutosaveState): void {
    const { notices, text, getFile } = this.options;
    const error = state.lastError;
    if (error === null) {
      notices.clear(AUTOSAVE_NOTICE_KEY);
      return;
    }
    if (error.systemCode === NOT_YET_CODE) return;
    const { t, language } = text();
    const name = getFile().displayName;
    const tooLong = error.size !== undefined && error.maxSize !== undefined ? limitValues({ what: "historyBytes", actual: error.size, allowed: error.maxSize }, language) : null;
    notices.show({
      key: AUTOSAVE_NOTICE_KEY,
      code: error.code,
      headline: t(tooLong ? "files.notice.autosaveTooLongTitle" : "files.notice.autosaveTitle"),
      details: [
        { kind: "text", text: tooLong ? t("files.notice.autosaveTooLongText", { name, ...tooLong }) : t("files.notice.autosaveText", { name, shortcut: t("files.menu.shortcutSave") }) },
        ...(error.systemCode ? [{ kind: "code" as const, text: `${t("files.problem.systemCode")}: ${error.systemCode}` }] : []),
        ...(error.systemText ? [{ kind: "code" as const, text: `${t("files.problem.systemText")}: ${error.systemText}` }] : []),
      ],
    });
  }
}
