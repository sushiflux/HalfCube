// Helpers of the file specs: the native file dialogs (stubbed in the main process, they cannot be driven), project files on disk
// (a valid one is saved by the program itself; a newer, foreign and damaged one are made here), lock files, a document with a sketch
// and an extrude, and a reader of what the document holds.
//
// The native dialogs: the main process shows them through Electron's `dialog` module (desktop/src/files/files-main.ts). The tests
// replace its two functions inside the running main process, through Playwright's electron.evaluate, with ones that answer from a
// queue the test fills. Nothing in the product changes for this and nothing of it exists in a normal start.
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir, userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { crc32, deflateRawSync } from "node:zlib";
import type { ElectronApplication, Page } from "@playwright/test";
import { expect, test as base, type AppUnderTest } from "./fixtures.ts";
import { repoRoot } from "./paths.ts";
import { ownerMark } from "../../../desktop/src/files/lock-owner.ts";

// ---- the stubbed native dialogs ------------------------------------------------------------------------------------------

export interface DialogCall {
  kind: "open" | "save";
  /** Window title, default path and the extensions of the file filter the program asked for. */
  title: string | undefined;
  defaultPath: string | undefined;
  extensions: string[];
  /** The dialog was modal to the program's window. */
  modal: boolean;
}

interface DialogState {
  open: (string | null)[];
  save: (string | null)[];
  calls: DialogCall[];
  originals?: { open: unknown; save: unknown };
}

type MainGlobals = { __e2eDialogs?: DialogState };

/** Replaces the two file dialogs of the program; every later call answers from the queues (an empty queue means "cancelled"). */
export async function stubDialogs(electron: ElectronApplication): Promise<void> {
  await electron.evaluate(({ dialog }) => {
    const g = globalThis as unknown as MainGlobals;
    if (g.__e2eDialogs) return;
    const functions = dialog as unknown as Record<string, unknown>;
    const state: DialogState = { open: [], save: [], calls: [], originals: { open: functions.showOpenDialog, save: functions.showSaveDialog } };
    g.__e2eDialogs = state;
    const record = (kind: "open" | "save", args: unknown[]): void => {
      const modal = args.length > 1;
      const options = (args.length > 1 ? args[1] : args[0]) as { title?: string; defaultPath?: string; filters?: { extensions: string[] }[] };
      state.calls.push({ kind, title: options.title, defaultPath: options.defaultPath, extensions: (options.filters ?? []).flatMap((f) => f.extensions), modal });
    };
    (dialog as unknown as Record<string, unknown>).showOpenDialog = (...args: unknown[]) => {
      record("open", args);
      const next = state.open.shift();
      return Promise.resolve(next === undefined || next === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [next] });
    };
    (dialog as unknown as Record<string, unknown>).showSaveDialog = (...args: unknown[]) => {
      record("save", args);
      const next = state.save.shift();
      return Promise.resolve(next === undefined || next === null ? { canceled: true, filePath: undefined } : { canceled: false, filePath: next });
    };
  });
}

/** Gives the real dialogs back (the program of a worker is shared by its tests). */
export async function unstubDialogs(electron: ElectronApplication): Promise<void> {
  await electron.evaluate(({ dialog }) => {
    const g = globalThis as unknown as MainGlobals;
    const state = g.__e2eDialogs;
    if (!state?.originals) return;
    (dialog as unknown as Record<string, unknown>).showOpenDialog = state.originals.open;
    (dialog as unknown as Record<string, unknown>).showSaveDialog = state.originals.save;
    delete g.__e2eDialogs;
  });
}

export interface FilesHarness {
  /** A folder of its own for this test; removed afterwards. */
  dir: string;
  path(name: string): string;
  /** The answer of the next native open dialog (null: the user cancels). */
  answerOpen(path: string | null): Promise<void>;
  /** The answer of the next native save dialog (null: the user cancels). */
  answerSave(path: string | null): Promise<void>;
  calls(): Promise<DialogCall[]>;
}

export async function makeHarness(electron: ElectronApplication, dir: string): Promise<FilesHarness> {
  await stubDialogs(electron);
  const push = (kind: "open" | "save", path: string | null) =>
    electron.evaluate(
      (_modules, a) => {
        (globalThis as unknown as MainGlobals).__e2eDialogs![a.kind].push(a.path);
      },
      { kind, path },
    );
  return {
    dir,
    path: (name) => join(dir, name),
    answerOpen: (path) => push("open", path),
    answerSave: (path) => push("save", path),
    calls: () => electron.evaluate(() => (globalThis as unknown as MainGlobals).__e2eDialogs?.calls ?? []),
  };
}

/** `test` with the fixture `files`: the stubbed dialogs and a throw-away folder for project files. */
export const test = base.extend<{ files: FilesHarness }>({
  files: async ({ app }, provide) => {
    const dir = mkdtempSync(join(tmpdir(), "halfcube-e2e-files-"));
    const harness = await makeHarness(app.electron, dir);
    try {
      await provide(harness);
    } finally {
      await unstubDialogs(app.electron).catch(() => undefined);
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  },
});

export { expect };

// ---- project files on disk ------------------------------------------------------------------------------------------------

interface ProtocolFile {
  constants: { name: string; value: string | number }[];
}

/** A constant of the engine protocol (the format identifier and the digest context are read from there, never copied). */
function protocolConstant(name: string): string {
  const protocol = JSON.parse(readFileSync(join(repoRoot, "protocol", "engine-protocol.json"), "utf8")) as ProtocolFile;
  const found = protocol.constants.find((c) => c.name === name);
  if (!found) throw new Error(`protocol constant ${name} not found`);
  return String(found.value);
}

interface ZipEntry {
  name: string;
  data: Buffer;
  deflate: boolean;
}

/** A plain ZIP container (the same layout the engine's own reader accepts: sizes in the headers, no data descriptors). */
export function buildZip(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const packed = e.deflate ? deflateRawSync(e.data) : e.data;
    const name = Buffer.from(e.name, "utf8");
    const crc = crc32(e.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(e.deflate ? 8 : 0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(e.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, packed);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0, 8);
    head.writeUInt16LE(e.deflate ? 8 : 0, 10);
    head.writeUInt16LE(0, 12);
    head.writeUInt16LE(0x21, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(e.data.length, 24);
    head.writeUInt16LE(name.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** A project file of a format version this program does not read yet, as a newer HalfCube would write it. */
export function newerFormatFile(formatVersion: number, writtenBy: string): Buffer {
  const history = JSON.stringify({ format: formatVersion, documentId: "e2e-newer", settings: { lengthUnit: "mm" }, nextId: 1, parameters: [], components: [], timeline: [] });
  const digest = createHash("sha256")
    .update(Buffer.concat([Buffer.from(protocolConstant("historyDigestContext"), "ascii"), Buffer.from([0]), Buffer.from(history, "utf8")]))
    .digest("hex");
  const manifest = JSON.stringify({
    format: protocolConstant("documentFormatId"),
    formatVersion,
    generator: { name: "HalfCube", version: writtenBy },
    documentId: "e2e-newer",
    historyDigest: digest,
  });
  return buildZip([
    { name: "manifest.json", data: Buffer.from(manifest, "utf8"), deflate: false },
    { name: "history.json", data: Buffer.from(history, "utf8"), deflate: true },
  ]);
}

/** A file that is no project at all: plain text with the project extension. */
export function notAProjectFile(): Buffer {
  return Buffer.from("This is a shopping list, not a HalfCube project.\nbread\nmilk\n", "utf8");
}

/** The same file cut off in the middle: the container's directory at its end is gone. */
export function truncated(valid: Buffer): Buffer {
  return valid.subarray(0, Math.floor(valid.length / 2));
}

// ---- lock files ------------------------------------------------------------------------------------------------------------

/** The name of the lock file of a project (desktop/src/files/file-service.ts: lockPathFor). */
export const lockFileOf = (projectPath: string): string => join(dirname(projectPath), `~$${basename(projectPath)}.lock`);

export interface LockRecordFields {
  user: string;
  host: string;
  pid: number;
  since: string;
  app: string;
}

/** A lock file of format 2 (desktop/src/files/lock-owner.ts): no names, an owner mark. */
export interface LockRecordV2 {
  v: 2;
  app: string;
  pid: number;
  since: string;
  owner: string;
}

/**
 * The secret key behind the owner marks of a program's lock files: the file lock-key in its user data folder (the folder
 * of the settings file's "data"). The program creates it with its first lock, so open or save a project before.
 */
export function lockKeyOf(settingsFile: string): Uint8Array {
  return new Uint8Array(Buffer.from(readFileSync(join(dirname(settingsFile), "lock-key"), "utf8").trim(), "hex"));
}

/** A format 2 lock as a HalfCube with `key` writes it for that user, computer and process. */
export function lockV2(key: Uint8Array, fields: { user: string; host: string; pid: number; since: Date }): LockRecordV2 {
  const since = fields.since.toISOString();
  return { v: 2, app: "HalfCube", pid: fields.pid, since, owner: ownerMark(key, { user: fields.user, host: fields.host, pid: fields.pid, since }) };
}

/** A lock of format 1 (written by HalfCube versions before 2026-12, with the names in plain text) or of format 2. */
export function writeLock(projectPath: string, fields: LockRecordFields | LockRecordV2): string {
  const path = lockFileOf(projectPath);
  writeFileSync(path, JSON.stringify(fields));
  return path;
}

export const readLock = (projectPath: string): LockRecordFields => JSON.parse(readFileSync(lockFileOf(projectPath), "utf8")) as LockRecordFields;

/** The lock a colleague on another computer would have left, in format 1 (an older HalfCube, names in plain text). */
export function foreignLock(since: Date): LockRecordFields {
  return { user: "colleague", host: "OTHER-PC", pid: 4242, since: since.toISOString(), app: "HalfCube" };
}

/** A process id that is not in use any more: a short-lived process was started and has ended. */
export function deadPid(): number {
  const r = spawnSync(process.execPath, ["-e", "process.stdout.write(String(process.pid))"], { encoding: "utf8" });
  const pid = Number(r.stdout);
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`could not get a process id: ${r.stdout} ${r.stderr}`);
  return pid;
}

/** The lock a HalfCube of this user on this computer left behind after it crashed, in format 1. */
export function ownStaleLock(since: Date): LockRecordFields {
  return { user: userInfo().username, host: hostname(), pid: deadPid(), since: since.toISOString(), app: "HalfCube" };
}

// ---- the document in the page ----------------------------------------------------------------------------------------------

interface Hooks {
  __halfcube: {
    model: unknown;
    editor: { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }> };
  };
}

/** What the document of the window holds: the timeline in short form, its unit and whether it has unsaved changes. */
export interface DocumentFacts {
  timeline: { type: string; name: string; distance?: number }[];
  lengthUnit: string;
  dirty: boolean;
  /** Volumes of the committed bodies the engine reported last. */
  volumes: number[];
}

export function readDocument(page: Page): Promise<DocumentFacts> {
  return page.evaluate(() => {
    type Model = {
      getModelView(): { bodies: { preview: boolean; volume: number }[] };
      document: { getSnapshot(): { timeline: Record<string, unknown>[]; settings?: { lengthUnit?: string } }; isDirty: boolean };
    };
    const model = (window as unknown as { __halfcube?: { model: unknown } }).__halfcube?.model as Model | undefined;
    if (!model) throw new Error("no model");
    const doc = model.document.getSnapshot();
    return {
      timeline: doc.timeline.map((f) => ({
        type: f.type as string,
        name: f.name as string,
        ...(f.type === "extrude" ? { distance: (f.distance as { value: number }).value } : {}),
      })),
      lengthUnit: doc.settings?.lengthUnit ?? "mm",
      dirty: model.document.isDirty,
      volumes: model.getModelView().bodies.filter((b) => !b.preview).map((b) => b.volume),
    };
  });
}

/** Opens the main window past the welcome screen and waits until the engine answers. */
export async function openMain(app: AppUnderTest, lang: "en" | "de" = "en"): Promise<void> {
  await app.open(`?screen=main&lang=${lang}`);
  await expect(app.page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(app.page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
}

/** A sketch on the top plane with a rectangle, finished (drawn through the function the sketch tools call). */
export async function makeSketchWithRectangle(page: Page, width = 40, height = 25): Promise<void> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  const drawn = await page.evaluate(([w, h]) => (window as unknown as Hooks).__halfcube.editor.addRectangle({ x: 0, y: 0 }, { x: w, y: h }), [width, height] as const);
  expect(drawn.ok).toBe(true);
  await page.getByTestId("finish-sketch").click();
  await expect(page.getByTestId("tab-sketch")).toHaveCount(0);
  await expect(page.getByTestId("tool-extrude")).toBeEnabled({ timeout: 30_000 });
}

/** Extrudes the finished sketch with the dialog: `text` is typed into the distance field exactly as a user would. */
export async function extrudeWithDialog(page: Page, text: string): Promise<void> {
  await page.getByTestId("tool-extrude").click();
  await expect(page.getByTestId("extrude-dialog")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("extrude-distance").fill(text);
  await page.getByTestId("extrude-ok").click();
  await expect(page.getByTestId("extrude-dialog")).toHaveCount(0);
}

/** The recovery folder of a program's user data folder: record files (not the instance markers). */
export function recoveryRecords(userData: string): string[] {
  const dir = join(userData, "data", "recovery");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith(".json"));
}

/** Containers (.hcube) in the recovery folder. */
export function recoveryContainers(userData: string): string[] {
  const dir = join(userData, "data", "recovery");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.endsWith(".hcube"));
}

/** Chooses the document unit in the browser tree ("Document settings > Units"; E86), opening the node first when it is closed. */
export async function chooseUnit(page: Page, unit: "mm" | "cm" | "m" | "in" | "ft"): Promise<void> {
  const select = page.getByTestId("units-select");
  if ((await select.count()) === 0) await page.getByTestId("tree-row-settings").click();
  await select.click();
  await page.getByTestId(`unit-option-${unit}`).click();
  await expect(select).toHaveAttribute("data-unit", unit);
}

/** The document has exactly one committed body with this volume (the engine's float result is compared to 3 decimals). */
export async function expectOneBodyWithVolume(page: Page, volume: number): Promise<void> {
  await expect
    .poll(async () => {
      const { volumes } = await readDocument(page);
      return volumes.length === 1 ? volumes[0]! : -1;
    }, { message: `one committed body with the volume ${volume}`, timeout: 20_000 })
    .toBeCloseTo(volume, 3);
}

/** Runs an entry of the "File" menu with the mouse. */
export async function fileMenu(page: Page, key: "new" | "open" | "save" | "saveAs"): Promise<void> {
  await page.getByTestId("file-menu-button").click();
  await page.getByTestId(`file-menu-${key}`).click();
}

/** "Save as" into `path` (the native dialog answers with it); waits until the tab names the file. */
export async function saveAs(page: Page, files: FilesHarness, path: string): Promise<void> {
  await files.answerSave(path);
  await fileMenu(page, "saveAs");
  await expect(page.getByTestId("document-name")).toHaveText(basename(path));
  await expect(page.getByTestId("document-tab")).toHaveAttribute("data-unsaved", "false");
}

/** The number of native dialogs of one kind that were shown so far. */
export async function dialogCount(files: FilesHarness, kind: "open" | "save"): Promise<number> {
  return (await files.calls()).filter((c) => c.kind === kind).length;
}

/** The main window of a program started by a test of its own (not the shared one): past the welcome screen, engine answering. */
export async function startMain(launched: { page: Page }, lang: "en" | "de" = "en"): Promise<Page> {
  const { page } = launched;
  await page.goto(`app://halfcube/index.html?screen=main&lang=${lang}`);
  await expect(page.getByTestId("loading-screen")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("tool-sketch")).toBeEnabled({ timeout: 60_000 });
  return page;
}

/** The document names the autosave records of a program's user data folder carry ("Untitled", "part.hcube"). */
export function recoveryNames(userData: string): string[] {
  const dir = join(userData, "data", "recovery");
  return recoveryRecords(userData)
    .map((n) => (JSON.parse(readFileSync(join(dir, n), "utf8")) as { displayName: string }).displayName)
    .sort();
}

interface SketchView {
  dimensions: { id: string; value: { value: number; unit: string } }[];
}

/** The numbers of the open sketch's dimensions as stored (mm). */
export const storedDimensions = (page: Page): Promise<number[]> =>
  page.evaluate(() => (window as unknown as { __halfcube: { editor: { getView(): SketchView } } }).__halfcube.editor.getView().dimensions.map((d) => d.value.value));

/** Opens a sketch on the top plane with a 40 x 25 mm rectangle and puts a distance dimension of `mm` on its bottom edge; the sketch stays open. */
export async function sketchWithWidth(page: Page, mm: number): Promise<string> {
  await page.getByTestId("tool-sketch").click();
  await page.getByTestId("tree-row-plane:xy").click();
  await expect(page.getByTestId("finish-sketch")).toBeVisible({ timeout: 30_000 });
  return page.evaluate(async (value) => {
    type View = { points: { id: string; x: number; y: number }[]; lines: { id: string; p1: string; p2: string }[]; dimensions: { id: string }[] };
    type Editor = { addRectangle(a: unknown, b: unknown): Promise<{ ok: boolean }>; getView(): View; addDimension(k: string, refs: string[], v: unknown, label: unknown): Promise<{ ok: boolean }> };
    const editor = (window as unknown as { __halfcube: { editor: Editor } }).__halfcube.editor;
    if (!(await editor.addRectangle({ x: 0, y: 0 }, { x: 40, y: 25 })).ok) throw new Error("the rectangle was refused");
    const view = editor.getView();
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const bottom = view.lines.find((l) => at(l.p1).y === at(l.p2).y && at(l.p1).y === Math.min(...view.points.map((p) => p.y)))!;
    if (!(await editor.addDimension("distance", [bottom.id], { value, unit: "mm" }, { x: 20, y: -8 })).ok) throw new Error("the dimension was refused");
    return editor.getView().dimensions[0]!.id;
  }, mm);
}

