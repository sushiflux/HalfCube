// The files of linked parts on the real disk (nodeProbeFs, nodeDrives in desktop/src/files/node-ports.ts): junctions, sizes and times, the start of a real project, and
// what Windows says about its drives. Everything is made in a temporary folder.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileService } from "../../../desktop/src/files/file-service.ts";
import { nodeDrives, nodeFs, nodeProbeFs, nodeSystem, parseDrives } from "../../../desktop/src/files/node-ports.ts";
import { SourceFiles } from "../../../desktop/src/files/source-files.ts";
import { SourceMemory } from "../../../desktop/src/files/source-memory.ts";
import { placeOf, type Place } from "../../../desktop/src/files/source-path.ts";
import { HEAD_BYTES, SourceProbe } from "../../../desktop/src/files/source-probe.ts";
import { UserInput } from "../../../desktop/src/files/user-input.ts";
import { DIGEST } from "./source-helpers.ts";

const EXAMPLE = "website/assets/parts/barhocker.hcube";
const windows = process.platform === "win32";
let folder: string;
beforeEach(() => (folder = realpathSync.native(mkdtempSync(join(tmpdir(), "hc-source-")))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const place = (path: string): Place => placeOf(path)!;
const plain = { follow: false, known: null, cloud: false, network: false };

describe("a file on the disk", () => {
  it("the start holds the whole manifest of a real project, uncompressed, with its id and digest", async () => {
    const path = join(folder, "Hocker.hcube");
    writeFileSync(path, readFileSync(EXAMPLE));
    const look = await new SourceProbe(nodeProbeFs).peek(place(path), plain);
    if (look.state !== "head") throw new Error(look.state);
    const head = Buffer.from(look.head);
    expect(head.byteLength).toBeLessThanOrEqual(HEAD_BYTES);
    expect(head.readUInt32LE(0)).toBe(0x04034b50);
    expect(head.readUInt16LE(8)).toBe(0); // stored
    const name = head.readUInt16LE(26);
    expect(head.toString("utf8", 30, 30 + name)).toBe("manifest.json");
    const start = 30 + name + head.readUInt16LE(28);
    const manifest = JSON.parse(head.toString("utf8", start, start + head.readUInt32LE(18))) as Record<string, unknown>;
    expect(manifest.documentId).toEqual(expect.any(String));
    expect(manifest.historyDigest).toMatch(/^[0-9a-f]{64}$/);
  });

  it("the same size and time again reads nothing, and both survive being stored as JSON", async () => {
    const path = join(folder, "a.hcube");
    writeFileSync(path, "content");
    const probe = new SourceProbe(nodeProbeFs);
    const look = await probe.peek(place(path), plain);
    if (look.state !== "head") throw new Error(look.state);
    const known = JSON.parse(JSON.stringify({ size: look.facts.size, mtimeMs: look.facts.mtimeMs })) as { size: number; mtimeMs: number };
    expect((await probe.peek(place(path), { ...plain, known })).state).toBe("unchanged");
    utimesSync(path, new Date(), new Date(Date.now() + 5));
    expect((await probe.peek(place(path), { ...plain, known })).state).toBe("head");
  });

  it("stops at a junction: the file behind it could not be told from any other", async () => {
    mkdirSync(join(folder, "real", "Teile"), { recursive: true });
    writeFileSync(join(folder, "real", "Teile", "a.hcube"), "x");
    symlinkSync(join(folder, "real"), join(folder, "way"), "junction");
    const path = join(folder, "way", "Teile", "a.hcube");
    // What makes the check of every folder necessary: at the file itself nothing shows.
    expect((await nodeProbeFs.lstat(path)).kind).toBe("file");
    const probe = new SourceProbe(nodeProbeFs);
    expect(await probe.peek(place(path), plain)).toEqual({ state: "link" });
    expect(await probe.peek(place(path), { ...plain, follow: true })).toMatchObject({ state: "head", linked: true });
  });

  it.runIf(windows)("a file without its content on the drive is told by the space it takes, and not read", async () => {
    const path = join(folder, "a.hcube");
    writeFileSync(path, Buffer.alloc(200_000, 1));
    expect((await nodeProbeFs.lstat(path)).stored).toBeGreaterThanOrEqual(200_000);
    execFileSync("fsutil", ["sparse", "setflag", path], { windowsHide: true });
    execFileSync("fsutil", ["sparse", "setrange", path, "0", "200000"], { windowsHide: true });
    expect(await new SourceProbe(nodeProbeFs).peek(place(path), plain)).toMatchObject({ state: "onlineOnly", facts: { size: 200_000, stored: 0 } });
  });
});

it("chosen, changed, replaced by a junction: the whole way on the real disk", async () => {
  mkdirSync(join(folder, "Regal"));
  mkdirSync(join(folder, "Teile"));
  const bein = join(folder, "Teile", "Bein.hcube");
  const project = join(folder, "Regal", "Regal.hcube");
  writeFileSync(bein, "one");
  const { root } = place(bein);
  const input = new UserInput(() => performance.now());
  const files = new SourceFiles({
    input,
    memory: new SourceMemory({ file: join(folder, "memory.json"), fs: nodeFs, system: nodeSystem, log: () => undefined }),
    probe: new SourceProbe(nodeProbeFs),
    drives: { read: async () => ({ drives: new Map([[root[0]!, "own"]]), cloudFolders: [] }) },
    privacy: () => ({ user: "nobody-here", host: "", home: null }),
    randomHex: (bytes) => nodeSystem.randomHex(bytes),
    now: () => nodeSystem.now(),
    maxFileBytes: 1000,
    log: () => undefined,
  });
  const link = { document: "d", file: "Bein.hcube", folder: "../Teile" };
  const look = async (asked = false) => {
    if (asked) input.acted(1);
    return (await files.look(1, project, { links: [link], asked }))[0]!;
  };
  const source = files.chosen(1, (await files.choose(bein))!);
  expect(await files.folders(1, project, project, [{ source }])).toEqual([{ kind: "folder", folder: "../Teile" }]);
  expect(await files.remember(1, { source, document: "d", digest: DIGEST })).toEqual({ kept: true });
  // Outside Windows nothing says what kind of drive it is, so the program only looks when asked.
  const alone = !windows;
  expect(await look(alone)).toMatchObject({ state: "unchanged", digest: DIGEST });
  writeFileSync(bein, "second");
  expect(await look(alone)).toMatchObject({ state: "head", size: 6 });
  renameSync(join(folder, "Teile"), join(folder, "Anderswo"));
  symlinkSync(join(folder, "Anderswo"), join(folder, "Teile"), "junction");
  expect(await look(alone)).toMatchObject(alone ? { state: "refused", why: "link" } : { state: "notLooked", why: "link" });
  expect(await look(true)).toEqual({ state: "refused", why: "link" });
});

describe("what Windows says about its drives", () => {
  const answer = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString("base64");

  it("tells drives of the computer from others, and takes the folders of cloud services", () => {
    const facts = parseDrives(answer({ drives: ["C3", "E2", "Z4", "D5", "R6", "X1", "Q0", "nonsense", 7], cloud: ["C:\\Users\\\u00e4nne\\Wolke", ""] }), { OneDrive: "C:\\Users\\\u00e4nne\\OneDrive" });
    expect(facts && Object.fromEntries(facts.drives)).toEqual({ C: "own", E: "own", Z: "network", D: "other", R: "own", X: "other", Q: "other" });
    expect(facts?.cloudFolders).toEqual(["C:\\Users\\\u00e4nne\\Wolke", "C:\\Users\\\u00e4nne\\OneDrive"]);
    for (const bad of ["", "%%%", answer(null), answer({ drives: "C3" })]) expect(parseDrives(bad)).toBeNull();
  });

  it.runIf(windows)("the question to the system is answered on this computer", async () => {
    // The first start of PowerShell on a machine that was just set up can take longer than the program waits; the second one is quick.
    const facts = (await nodeDrives.read()) ?? (await nodeDrives.read());
    expect(facts?.drives.get(process.env.SystemDrive!.slice(0, 1).toUpperCase())).toBe("own");
  }, 30_000);
});

/** The file service of the program on the real disk; the native dialog answers with `picks`. */
function windowService(picks: string[], log: (line: string) => void, input = new UserInput(() => performance.now())): FileService {
  return new FileService({
    input,
    sources: new SourceFiles({
      input,
      memory: new SourceMemory({ file: join(folder, "memory.json"), fs: nodeFs, system: nodeSystem, log }),
      probe: new SourceProbe(nodeProbeFs),
      drives: { read: async () => null },
      privacy: () => ({ user: "nobody-here", host: "", home: null }),
      randomHex: (bytes) => nodeSystem.randomHex(bytes),
      now: () => nodeSystem.now(),
      maxFileBytes: 1000,
      log,
    }),
    fs: nodeFs,
    dialogs: { open: async () => picks.shift() ?? null, openMesh: async () => null, save: async () => null },
    system: nodeSystem,
    appName: "HalfCube",
    maxFileBytes: 1000,
    maxMeshBytes: 1000,
    log,
  });
}

it("a window gets a key for the project file it chose, and names its own project by the token only", async () => {
  mkdirSync(join(folder, "Teile"));
  const bein = join(folder, "Teile", "Bein.hcube");
  const regal = join(folder, "Regal.hcube");
  writeFileSync(bein, "bein");
  writeFileSync(regal, "regal");
  const picks = [bein, regal, join(folder, "Halter.step")];
  writeFileSync(picks[2]!, "ISO-10303-21;");
  const logs: string[] = [];
  const log = (line: string): void => void logs.push(line);
  const input = new UserInput(() => performance.now());
  const service = windowService(picks, log, input);
  const picked = await service.open(1, { projectOnly: true });
  if (picked.kind !== "imported" || picked.source === undefined) throw new Error("no key");
  expect(JSON.stringify({ ...picked, bytes: 0 })).not.toContain(folder.slice(3));
  const opened = await service.open(1, {});
  if (opened.kind !== "opened") throw new Error(opened.kind);
  expect(await service.open(1, { importOnly: true })).not.toHaveProperty("source");
  const { token } = opened;
  expect(await service.sourceFolders(1, { token, files: [{ source: picked.source }] })).toEqual([{ kind: "folder", folder: "Teile" }]);
  expect(await service.sourceFolders(1, { token: null, files: [{ source: picked.source }] })).toEqual([{ kind: "nameOnly", why: "unsaved" }]);
  const links = [{ document: "d", file: "Bein.hcube", folder: "Teile" }];
  expect(await service.lookAtSources(1, { token, links, asked: false })).toEqual([{ state: "notLooked", why: "unconfirmed" }]);
  expect(await service.lookAtSources(1, { token, links, asked: true })).toMatchObject([{ state: "head", place: "near" }]);
  expect(await service.readSource(1, picked.source)).toMatchObject({ kind: "read", displayName: "Bein.hcube" });
  await expect(service.lookAtSources(2, { token, links, asked: true })).rejects.toThrow("unknown in this window");
  await expect(service.sourceFolders(1, { token, from: "f".repeat(32), files: [] })).rejects.toThrow("unknown in this window");
  await service.releaseOwner(1);
  await expect(service.readSource(1, picked.source)).rejects.toThrow("unknown in this window");
  expect(logs.join("\n")).not.toMatch(/Bein|Teile\\/);
});

describe("the file of a part opened as the project of the window", () => {
  const LOCK = "~$Bein.hcube.lock";
  async function start() {
    mkdirSync(join(folder, "Teile"));
    const bein = join(folder, "Teile", "Bein.hcube");
    writeFileSync(bein, "bein");
    const logs: string[] = [];
    const input = new UserInput(() => performance.now());
    const files = windowService([bein], (line) => logs.push(line), input);
    // Every request of these tests is the answer to a click.
    const click = (): void => input.event(1, { type: "keyDown" });
    const service = {
      open: (...a: Parameters<FileService["open"]>) => (click(), files.open(...a)),
      openSource: (...a: Parameters<FileService["openSource"]>) => (click(), files.openSource(...a)),
      save: files.save.bind(files),
      release: files.release.bind(files),
      tokenCount: files.tokenCount.bind(files),
    };
    const picked = await service.open(1, { projectOnly: true });
    if (picked.kind !== "imported" || picked.source === undefined) throw new Error("no key");
    return { service, files, input, bein, source: picked.source, lock: join(folder, "Teile", LOCK), logs };
  }
  const text = (value: object): string => JSON.stringify({ ...value, bytes: 0 });

  it("has a token and a lock file, is saved like every other, and no answer names the folder", async () => {
    const { service, bein, source, lock } = await start();
    const opened = await service.openSource(1, source);
    if (opened.kind !== "opened") throw new Error(opened.kind);
    expect(opened).toMatchObject({ displayName: "Bein.hcube", displayPath: "Bein.hcube", lock: "held" });
    expect(new TextDecoder().decode(opened.bytes)).toBe("bein");
    expect(existsSync(lock)).toBe(true);
    const { token } = opened;
    const saved = await service.save(1, { token, saveAs: false, bytes: new TextEncoder().encode("neu") });
    expect(saved).toEqual({ kind: "saved", token, displayName: "Bein.hcube", displayPath: "Bein.hcube", lock: "held" });
    expect(readFileSync(bein, "utf8")).toBe("neu");
    rmSync(join(folder, "Teile"), { recursive: true });
    const failed = await service.save(1, { token, saveAs: false, bytes: new Uint8Array(1) });
    expect(failed).toMatchObject({ kind: "error", error: { path: "Bein.hcube" } });
    for (const answer of [opened, saved, failed]) expect(text(answer)).not.toMatch(/hc-source-|Teile/);
    await service.release(1, token);
  });

  it("somebody else has it open: the lock stays theirs until it is forced, and the path is looked at again then", async () => {
    const { service, source, lock } = await start();
    writeFileSync(lock, JSON.stringify({ user: "colleague", host: "OTHER-PC", pid: 4242, since: "2026-12-01T08:00:00.000Z", app: "HalfCube" }));
    const first = await service.openSource(1, source);
    if (first.kind !== "locked") throw new Error(first.kind);
    expect(first).toMatchObject({ displayPath: "Bein.hcube", holder: { user: "colleague" } });
    expect(text(first)).not.toMatch(/hc-source-|Teile/);
    await service.release(1, first.token);
    expect(readFileSync(lock, "utf8")).toContain("colleague");

    const again = await service.openSource(1, source);
    if (again.kind !== "locked") throw new Error(again.kind);
    renameSync(join(folder, "Teile"), join(folder, "Echt"));
    symlinkSync(join(folder, "Echt"), join(folder, "Teile"), "junction");
    expect(await service.open(1, { token: again.token, force: true })).toMatchObject({ kind: "error", error: { systemCode: "ELOOP", path: "" } });
    expect(readFileSync(lock, "utf8")).toContain("colleague");
    expect(service.tokenCount(1)).toBe(0);
    rmSync(join(folder, "Teile"));
    renameSync(join(folder, "Echt"), join(folder, "Teile"));

    const third = await service.openSource(1, source);
    if (third.kind !== "locked") throw new Error(third.kind);
    expect(await service.open(1, { token: third.token, force: true })).toMatchObject({ kind: "opened", displayPath: "Bein.hcube", lock: "held" });
    expect(readFileSync(lock, "utf8")).not.toContain("colleague");
    await service.release(1, third.token);
    expect(existsSync(lock)).toBe(false);
  });

  it("gone, too large, behind a junction or asked for by another window: no token, no lock file, no place in the answer", async () => {
    const { service, bein, source, lock, logs } = await start();
    await expect(service.openSource(2, source)).rejects.toThrow("unknown in this window");
    writeFileSync(bein, Buffer.alloc(1001));
    const large = await service.openSource(1, source);
    expect(large).toMatchObject({ kind: "error", error: { code: "HC-FILE-002", path: "" } });
    rmSync(bein);
    const gone = await service.openSource(1, source);
    expect(gone).toMatchObject({ kind: "error", error: { code: "HC-FILE-001", systemCode: "ENOENT", path: "" } });
    writeFileSync(bein, "bein");
    renameSync(join(folder, "Teile"), join(folder, "Echt"));
    symlinkSync(join(folder, "Echt"), join(folder, "Teile"), "junction");
    const linked = await service.openSource(1, source);
    expect(linked).toMatchObject({ kind: "error", error: { systemCode: "ELOOP", path: "" } });
    expect([existsSync(lock), service.tokenCount(1), service.tokenCount(2)]).toEqual([false, 0, 0]);
    expect(JSON.stringify([large, gone, linked, logs])).not.toMatch(/hc-source-|Teile/);
  });

  it("asked for by a page nobody clicked in, nothing is opened, and somebody else's lock is not taken over", async () => {
    const { files, input, source, lock, bein } = await start();
    input.forget(1);
    expect(await files.openSource(1, source)).toMatchObject({ kind: "error", error: { systemCode: "ECANCELED", path: "" } });
    expect([existsSync(lock), files.tokenCount(1)]).toEqual([false, 0]);
    writeFileSync(lock, JSON.stringify({ user: "colleague", host: "OTHER-PC", pid: 4242, since: "2026-12-01T08:00:00.000Z", app: "HalfCube" }));
    input.acted(1);
    const first = await files.openSource(1, source);
    if (first.kind !== "locked") throw new Error(first.kind);
    input.forget(1);
    expect(await files.open(1, { token: first.token, force: true })).toMatchObject({ kind: "locked" });
    expect(readFileSync(lock, "utf8")).toContain("colleague");
    expect(readFileSync(bein, "utf8")).toBe("bein");
  });
});

it("a file chosen in the dialog is an input of the user too: it can be opened right after", async () => {
  const project = join(folder, "Bein.hcube");
  writeFileSync(project, "bein");
  const service = windowService([project], () => undefined);
  const picked = await service.open(1, { projectOnly: true });
  if (picked.kind !== "imported") throw new Error(picked.kind);
  expect(await service.openSource(1, picked.source!)).toMatchObject({ kind: "opened", displayPath: "Bein.hcube" });
  await service.releaseOwner(1);
});

describe("a link in the place of the lock file", () => {
  it.runIf(process.platform === "win32")("is not followed: no lock, nothing read, created or removed behind it", async () => {
    const target = join(folder, "Ziel");
    const project = join(folder, "a.hcube");
    writeFileSync(project, "a");
    const lock = join(folder, "~$a.hcube.lock");
    const service = windowService([project, project], () => undefined);
    // A junction needs no right a user does not have; it stands for every kind of link here.
    mkdirSync(target);
    symlinkSync(target, lock, "junction");
    const opened = await service.open(1, {});
    expect(opened).toMatchObject({ kind: "opened", lock: "unavailable" });
    await service.releaseOwner(1);
    expect(realpathSync.native(lock)).toBe(target);
    rmSync(lock);
    // Exchanged while the lock is held: at the end it is left alone.
    expect(await service.open(1, {})).toMatchObject({ kind: "opened", lock: "held" });
    rmSync(lock);
    symlinkSync(target, lock, "junction");
    service.releaseAllSync();
    expect(realpathSync.native(lock)).toBe(target);
  });
});
