// Fakes for the file flow: a scripted desktop bridge (queued answers, every call recorded), a stand-in engine, and an asker that
// answers the flow's questions from a script. Nothing here touches a disk, an engine or a window.
import { vi, type Mock } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import type { ErrorMessage } from "../../../app/src/engine/generated/protocol.ts";
import type { UnpackedDocument, FileEngine } from "../../../app/src/files/file-engine.ts";
import { FileFlow, type FileFlowDeps } from "../../../app/src/files/flow.ts";
import { NoticeStore } from "../../../app/src/files/notices.ts";
import type { AnswerOf, Asker, Prompt, PromptOf } from "../../../app/src/files/prompts.ts";
import type {
  FileOpenResult,
  FileSaveResult,
  LockHolder,
  RecoveryDiscardResult,
  RecoveryListResult,
  RecoveryRestoreResult,
  RecoveryWriteResult,
} from "../../../app/src/files/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

export const newDoc = (id = "00000000-0000-4000-8000-000000000001"): HalfCubeDocument => createEmptyDocument({ rootName: "Root", documentId: id });

/** One valid edit: the document unit changes (the document then differs from the saved state). */
export function edit(store: DocumentStore, unit: "mm" | "cm" | "m" | "in" | "ft" = "cm"): void {
  store.commit((d) => ({ ...d, settings: { ...d.settings, lengthUnit: unit } }));
}

export class ScriptedAsker implements Asker {
  readonly asked: Prompt[] = [];
  readonly save: ("save" | "discard" | "cancel")[] = [];
  readonly lock: ("force" | "cancel")[] = [];
  /** The recovery models the flow opened, newest last (the test drives them). */
  readonly recoveries: PromptOf<"recovery">["model"][] = [];

  ask<K extends Prompt["kind"]>(prompt: PromptOf<K>): Promise<AnswerOf[K]> {
    this.asked.push(prompt);
    if (prompt.kind === "save") {
      const answer = this.save.shift();
      if (answer === undefined) throw new Error("The test did not script an answer for the save question.");
      return Promise.resolve(answer as AnswerOf[K]);
    }
    if (prompt.kind === "lock") {
      const answer = this.lock.shift();
      if (answer === undefined) throw new Error("The test did not script an answer for the lock question.");
      return Promise.resolve(answer as AnswerOf[K]);
    }
    const asked: Prompt = prompt;
    if (asked.kind === "recovery") {
      const model = asked.model;
      this.recoveries.push(model);
      return new Promise<AnswerOf[K]>((resolve) => {
        const off = model.subscribe(() => {
          if (!model.getState().open) {
            off();
            resolve(undefined as AnswerOf[K]);
          }
        });
      });
    }
    return Promise.resolve(undefined as AnswerOf[K]);
  }

  kinds(): string[] {
    return this.asked.map((p) => p.kind);
  }

  problems(): string[] {
    return this.asked.flatMap((p) => (p.kind === "problem" ? [p.problem.code] : []));
  }
}

type OpenFn = (request?: unknown) => Promise<FileOpenResult>;
type SaveFn = (request: { token: string | null; saveAs: boolean; bytes: Uint8Array; force?: boolean; suggestedName?: string }) => Promise<FileSaveResult>;
type ReleaseFn = (token: string) => Promise<void>;
type ListFn = () => Promise<RecoveryListResult>;
type WriteFn = (request: unknown) => Promise<RecoveryWriteResult>;
type RestoreFn = (request: { id: string; token?: string; force?: boolean }) => Promise<RecoveryRestoreResult>;
type DiscardFn = (id: string) => Promise<RecoveryDiscardResult>;

export interface FakeBridge {
  open: Mock<OpenFn>;
  save: Mock<SaveFn>;
  release: Mock<ReleaseFn>;
  recovery: { list: Mock<ListFn>; write: Mock<WriteFn>; restore: Mock<RestoreFn>; discard: Mock<DiscardFn> };
  openResults: FileOpenResult[];
  saveResults: FileSaveResult[];
  restoreResults: RecoveryRestoreResult[];
}

export function fakeBridge(): FakeBridge {
  const bridge: FakeBridge = {
    openResults: [],
    saveResults: [],
    restoreResults: [],
    open: vi.fn<OpenFn>(async () => bridge.openResults.shift() ?? { kind: "cancelled" }),
    save: vi.fn<SaveFn>(async () => bridge.saveResults.shift() ?? { kind: "cancelled" }),
    release: vi.fn<ReleaseFn>(async () => undefined),
    recovery: {
      list: vi.fn<ListFn>(async () => ({ kind: "listed", entries: [] })),
      write: vi.fn<WriteFn>(async () => ({ kind: "written", autosavedAt: "2026-11-27T10:00:00.000Z" })),
      restore: vi.fn<RestoreFn>(async () => bridge.restoreResults.shift() ?? { kind: "error", error: { code: "HC-FILE-021", systemCode: "", systemText: "nothing scripted", path: "" } }),
      discard: vi.fn<DiscardFn>(async () => ({ kind: "discarded" })),
    },
  };
  return bridge;
}

export const engineError = (code: ErrorMessage["code"], message: string, extra: Partial<ErrorMessage> = {}): EngineCommandError =>
  new EngineCommandError({ type: "error", replyTo: 1, code, message, ...extra }, 1);

export interface FakeEngine extends FileEngine {
  pack: Mock<FileEngine["pack"]>;
  unpack: Mock<FileEngine["unpack"]>;
  /** What unpack answers next (a document), or an error to throw. */
  unpacks: ((Omit<UnpackedDocument, "digest"> & { digest?: string }) | Error)[];
}

export function fakeEngine(supported = 1): FakeEngine {
  const engine: FakeEngine = {
    unpacks: [],
    pack: vi.fn<FileEngine["pack"]>(async (doc: HalfCubeDocument) => new TextEncoder().encode(JSON.stringify(doc))),
    unpack: vi.fn<FileEngine["unpack"]>(async () => {
      const next = engine.unpacks.shift();
      if (next === undefined) throw new Error("The test did not script an answer for unpack.");
      if (next instanceof Error) throw next;
      return { digest: "0".repeat(64), ...next };
    }),
    supportedFormat: () => supported,
  };
  return engine;
}

export interface Rig {
  store: DocumentStore;
  bridge: FakeBridge;
  engine: FakeEngine;
  asker: ScriptedAsker;
  notices: NoticeStore;
  flow: FileFlow;
  host: { prepared: number; thumbnails: number; thumbnail: Uint8Array | null | Error };
  /** What the flow told the autosave: the ids it was switched to, and whether an entry of each existed already. */
  autosave: { ids: string[]; entryExists: boolean[] };
  stored: { value: unknown };
  logs: string[];
  /** The mesh files the flow handed over, and whether the document that names them was already there. */
  meshes: { files: Map<string, Uint8Array>; afterDocument: boolean };
}

/** A flow on real stores with fake bridge, engine and asker. The language is German, the clock fixed. */
export function rig(options: { identity?: unknown; language?: "de" | "en"; modelGuard?: FileFlowDeps["modelGuard"]; importDialog?: FileFlowDeps["importDialog"]; pictures?: FileFlowDeps["pictures"]; replaced?: () => void } = {}): Rig {
  const store = new DocumentStore(newDoc());
  const bridge = fakeBridge();
  const engine = fakeEngine();
  const asker = new ScriptedAsker();
  const notices = new NoticeStore();
  const state = makeState(options.language ?? "de");
  const autosave = { ids: [] as string[], entryExists: [] as boolean[] };
  const stored = { value: options.identity ?? null };
  const logs: string[] = [];
  const meshes: Rig["meshes"] = { files: new Map(), afterDocument: false };
  const meshNames = (doc: HalfCubeDocument) => doc.timeline.flatMap((f) => (f.type === "meshImport" ? [f.checksum] : []));
  let n = 0;
  const deps: FileFlowDeps = {
    store,
    bridge,
    engine,
    asker,
    notices,
    createDocument: () => newDoc("00000000-0000-4000-8000-0000000000ff"),
    text: () => ({ t: state.t, language: state.language }),
    autosave: {
      replace: (id, options) => {
        autosave.ids.push(id);
        autosave.entryExists.push(options?.entryExists === true);
        return Promise.resolve();
      },
    },
    identity: {
      read: () => stored.value as never,
      write: (value) => {
        stored.value = value;
      },
    },
    meshes: {
      add: (checksum, bytes) => {
        meshes.files.set(checksum, bytes);
        meshes.afterDocument ||= meshNames(store.getSnapshot()).includes(checksum);
      },
      missingOf: (doc) => [...new Set(meshNames(doc))].filter((c) => !meshes.files.has(c)),
    },
    newRecoveryId: () => `rec-${++n}`,
    ...(options.modelGuard ? { modelGuard: options.modelGuard } : {}),
    ...(options.importDialog ? { importDialog: options.importDialog } : {}),
    ...(options.pictures ? { pictures: options.pictures } : {}),
    ...(options.replaced ? { replaced: options.replaced } : {}),
    now: () => new Date("2026-11-27T12:00:00.000Z"),
    log: (line) => logs.push(line),
  };
  const flow = new FileFlow(deps);
  const host = { prepared: 0, thumbnails: 0, thumbnail: new Uint8Array([1, 2, 3]) as Uint8Array | null | Error };
  flow.attachHost({
    thumbnail: async () => {
      host.thumbnails += 1;
      if (host.thumbnail instanceof Error) throw host.thumbnail;
      return host.thumbnail;
    },
    prepareReplace: async () => {
      host.prepared += 1;
    },
  });
  return { store, bridge, engine, asker, notices, flow, host, autosave, stored, logs, meshes };
}

export const saved = (token = "tok-1", name = "part.hcube", lock: "held" | "unavailable" = "held"): FileSaveResult => ({ kind: "saved", token, displayName: name, displayPath: `C:\\work\\${name}`, lock });

export const opened = (token = "tok-2", name = "other.hcube", lock: "held" | "unavailable" = "held"): FileOpenResult => ({
  kind: "opened",
  token,
  displayName: name,
  displayPath: `C:\\work\\${name}`,
  bytes: new Uint8Array([1, 2, 3, 4]),
  lock,
});

export const holder: LockHolder = { who: "named", user: "Jonas Beispiel", host: "WERKSTATT-PC", since: "2026-11-27T11:08:00.000Z" };
