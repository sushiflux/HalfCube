// A window with linked parts from end to end without a browser: the real file flow, the real commands with the stand-in engine, the real main process side on made-up
// drives (source-helpers.ts), and project files with their real container. The user is played by the test.
import { vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { FileFlow } from "../../../app/src/files/flow.ts";
import { LINK_COMMANDS } from "../../../app/src/files/link-types.ts";
import { LinkWatch } from "../../../app/src/files/link-watch.ts";
import { NoticeStore } from "../../../app/src/files/notices.ts";
import { packPlain } from "../../../app/src/files/plain-pack.ts";
import { readSourceHead } from "../../../app/src/files/source-head.ts";
import type { SourceLookRequest, SourcesBridge } from "../../../app/src/files/source-types.ts";
import type { FileOpenResult, FileSaveResult, FilesBridge } from "../../../app/src/files/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { okResult, setup } from "../commands/helpers.ts";
import { fakeBridge, ScriptedAsker } from "./flow-helpers.ts";
import { pathOf as pathOfPlace } from "../../../desktop/src/files/source-path.ts";
import { computer } from "./source-helpers.ts";

export const PROJECT = "C:\\Work\\Regal\\Regal.hcube";
export const BEIN = "C:\\Work\\Teile\\Bein.hcube";

export function world(options: { maxFileBytes?: number } = {}) {
  const pc = computer({ maxFileBytes: 50_000_000, ...options });
  const { model, commands, store } = setup();
  const written = new Map<string, HalfCubeDocument>();
  const paths = new Map<string, string>();
  const asker = new ScriptedAsker();
  const logs: string[] = [];
  const clock = { now: 1_000_000 };
  const looks: SourceLookRequest[] = [];
  /** What the native dialog answers next. */
  const chosen: string[] = [];
  /** Files somebody else has open. */
  const locked = new Set<string>();
  let waiting: (() => void) | null = null;
  let tokens = 0;

  const pathOf = (token: string | null): string | null => (token === null ? null : (paths.get(token) ?? null));
  const tokenFor = (path: string): string => {
    const known = [...paths].find(([, p]) => p === path)?.[0];
    const token = known ?? `tok-${++tokens}`;
    paths.set(token, path);
    return token;
  };
  const nameOf = (path: string): string => path.split("\\").at(-1)!;
  /** The save with this number, from 1, finds the drive full. */
  const failSave = { at: 0 };
  const saves = vi.fn<(request: { token: string | null; saveAs: boolean }) => void>();

  /** Another program (or this one) writes a project file. */
  const put = async (path: string, doc: HalfCubeDocument, mtimeMs = 1000): Promise<string> => {
    const bytes = (await packPlain(doc, "test"))!;
    const { digest } = readSourceHead(bytes)!;
    written.set(digest, doc);
    pc.disk.put(path, bytes, mtimeMs);
    return digest;
  };
  const bytesAt = async (path: string): Promise<Uint8Array> => {
    const file = await pc.disk.open(path);
    return file.read(100_000_000, 0);
  };

  const sources: SourcesBridge = {
    look: (request) => {
      looks.push(request);
      return pc.files.look(1, pathOf(request.token), request);
    },
    remember: (request) => pc.files.remember(1, request),
    folders: ({ token, from, files }) => pc.files.folders(1, pathOf(token), from === undefined ? pathOf(token) : pathOf(from), files),
    read: (source) => pc.files.read(1, source),
    open: (source) => openSource(source, false),
  };
  /** The tokens of files opened from a part, for going on after "locked". */
  const fromPart = new Map<string, string>();
  /** "Open anyway": the file is known by the token of the answer. */
  const openLocked = async (token: string): Promise<FileOpenResult> => {
    pc.click();
    return openSource(fromPart.get(token)!, true);
  };
  const openSource = async (source: string, force: boolean): Promise<FileOpenResult> => {
    const seen = pc.files.toOpen(1, source);
    if ("code" in seen) return { kind: "error", error: seen };
    const path = pathOfPlace(seen.place);
    const error = await pc.files.obstacle(seen);
    if (error) return { kind: "error", error };
    const token = tokenFor(path);
    fromPart.set(token, source);
    const names = { displayName: nameOf(path), displayPath: nameOf(path) };
    if (locked.has(path) && !force) return { kind: "locked", token, ...names, holder: { who: "other", user: null, host: null, since: null } };
    const read = await pc.files.content(seen);
    return read.ok ? { kind: "opened", token, ...names, bytes: read.bytes, lock: "held" } : { kind: "error", error: read.error };
  };
  const fake = fakeBridge();
  const bridge = {
    ...fake,
    open: async (request: Parameters<FilesBridge["open"]>[0]): Promise<FileOpenResult> => {
      if (request?.token !== undefined) return openLocked(request.token);
      const path = chosen.shift();
      if (path === undefined) return { kind: "cancelled" as const };
      pc.input.acted(1);
      const bytes = await bytesAt(path);
      if (request?.importOnly === true || request?.projectOnly === true) return { kind: "imported" as const, displayName: nameOf(path), bytes, source: pc.files.chosen(1, (await pc.files.choose(path))!) };
      return { kind: "opened" as const, token: tokenFor(path), displayName: nameOf(path), displayPath: path, bytes, lock: "held" as const };
    },
    save: async (request: { token: string | null; saveAs: boolean; bytes: Uint8Array }): Promise<FileSaveResult> => {
      saves(request);
      if (saves.mock.calls.length === failSave.at) return { kind: "error", error: { code: "HC-FILE-011", systemCode: "ENOSPC", systemText: "C:\\Work\\Regal is full", path: "" } };
      const path = request.token === null || request.saveAs ? chosen.shift() : pathOf(request.token)!;
      if (path === undefined) return { kind: "cancelled" };
      pc.disk.put(path, request.bytes, ++clock.now);
      return { kind: "saved", token: tokenFor(path), displayName: nameOf(path), displayPath: path, lock: "held" };
    },
    sources,
  };
  const { t, language } = makeState("de");
  const flow = new FileFlow({
    store,
    bridge,
    engine: {
      pack: async (doc) => {
        const bytes = (await packPlain(doc, "test"))!;
        written.set(readSourceHead(bytes)!.digest, doc);
        return bytes;
      },
      unpack: async (bytes) => {
        const { digest } = readSourceHead(bytes)!;
        return { doc: written.get(digest)!, digest, savedAt: "2026-12-01T10:00:00.000Z" };
      },
      supportedFormat: () => 9,
    },
    asker,
    notices: new NoticeStore(),
    createDocument: () => createEmptyDocument({ rootName: "Root", documentId: "doc-new" }),
    text: () => ({ t, language }),
    log: (line) => logs.push(line),
  });
  const watch = new LinkWatch({
    store,
    sources,
    flow,
    takeOver: (component) => commands.run(LINK_COMMANDS.takeOver, { component, known: true }, { source: "ui" }),
    claim: () => commands.workspace.claimDialog("linkedPart"),
    whenShown: (run) => {
      waiting = run;
      return () => {
        if (waiting === run) waiting = null;
      };
    },
    now: () => clock.now,
    log: (line) => logs.push(line),
  });
  // The user is the test: a command, a button of the list and a look he asks for each begin with a click, which the main process sees for itself.
  const clicked =
    <A extends unknown[], R>(run: (...args: A) => R) =>
    (...args: A): R => {
      pc.click();
      return run(...args);
    };
  /** The same without a click before them. */
  const bare = { look: watch.look.bind(watch), takeOverAll: watch.takeOverAll.bind(watch) };
  watch.look = clicked(bare.look);
  watch.readKnown = clicked(watch.readKnown.bind(watch));
  watch.openFile = clicked(watch.openFile.bind(watch));
  watch.takeOverAll = clicked((decide: Parameters<typeof bare.takeOverAll>[0], stopped?: () => boolean) => bare.takeOverAll(clicked(decide), stopped));
  const never = () => Promise.reject(new Error("not asked for"));
  commands.workspace.provideFiles({ newDocument: never, open: never, save: never, saveAs: never, importFile: never, pickProject: () => flow.pickProject(), linked: watch });

  return {
    ...pc,
    store,
    commands,
    model,
    flow,
    watch,
    bare,
    asker,
    logs,
    clock,
    looks,
    chosen,
    sources,
    saves,
    locked,
    release: fake.release,
    failSave,
    put,
    /** The document a file on the disk holds. */
    documentAt: async (path: string): Promise<HalfCubeDocument> => written.get(readSourceHead(await bytesAt(path))!.digest)!,
    /** The picture of the opened document is drawn. */
    picture: async (): Promise<void> => {
      const run = waiting;
      waiting = null;
      run?.();
      await settled();
    },
    isWaiting: (): boolean => waiting !== null,
    open: async (path: string): Promise<void> => {
      chosen.push(path);
      if ((await flow.open()) !== "done") throw new Error(`not opened: ${asker.problems().join()}`);
    },
    saveAs: async (path: string): Promise<void> => {
      chosen.push(path);
      if ((await flow.saveAs()) !== "done") throw new Error(`not saved: ${asker.problems().join()}`);
    },
    /** Chooses a file in the dialog and puts it in as a linked part. */
    insert: async (path: string, name = nameOf(path).replace(".hcube", "")): Promise<string> => {
      chosen.push(path);
      const { component } = okResult<{ component: string }>(await commands.run(LINK_COMMANDS.insert, { name }));
      await settled();
      return component;
    },
  };
}

/** Lets everything that is under way in memory come to its end. */
export async function settled(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

