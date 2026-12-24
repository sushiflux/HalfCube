// Looking at the file of a linked part (desktop/src/files/source-probe.ts): what is touched and in which order, how much is read, and drives that do not answer.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEAD_BYTES, PROBE_LIMIT_MS, READ_STALL_MS, SourceProbe, type PeekOptions } from "../../../desktop/src/files/source-probe.ts";
import { FakeDrives, win } from "./source-helpers.ts";
import { sysError } from "./helpers.ts";

const PATH = "C:\\Work\\Teile\\Bein.hcube";
const plain: PeekOptions = { follow: false, known: null, cloud: false, network: false };
const setup = () => {
  const disk = new FakeDrives("C:\\", "D:\\", "E:\\");
  return { disk, probe: new SourceProbe(disk) };
};

describe("one look", () => {
  it("looks at every name of the path before the next, and reads the start of the file at most", async () => {
    const { disk, probe } = setup();
    disk.put(PATH, new Uint8Array(500_000).fill(7), 1234);
    const look = await probe.peek(win(PATH), plain);
    expect(look).toMatchObject({ state: "head", linked: false, facts: { size: 500_000, mtimeMs: 1234 } });
    expect(look.state === "head" && look.head.byteLength).toBe(HEAD_BYTES);
    expect(disk.touched).toEqual(["lstat C:\\", "lstat C:\\Work", "lstat C:\\Work\\Teile", `lstat ${PATH}`, `open ${PATH}`, `read ${PATH} ${HEAD_BYTES}`, `close ${PATH}`]);
  });

  it("reads nothing when size and time are the remembered ones, and does when either differs", async () => {
    const { disk, probe } = setup();
    disk.put(PATH, "12345", 1234);
    expect(await probe.peek(win(PATH), { ...plain, known: { size: 5, mtimeMs: 1234 } })).toMatchObject({ state: "unchanged" });
    expect(disk.touched.some((t) => t.startsWith("open"))).toBe(false);
    for (const known of [{ size: 4, mtimeMs: 1234 }, { size: 5, mtimeMs: 1233 }]) expect((await probe.peek(win(PATH), { ...plain, known })).state).toBe("head");
  });

  it("stops in front of a link in any folder: nothing behind it is touched", async () => {
    for (const link of ["C:\\Work", "C:\\Work\\Teile", PATH]) {
      const { disk, probe } = setup();
      disk.put(PATH, "x");
      disk.link(link);
      expect(await probe.peek(win(PATH), plain)).toEqual({ state: "link" });
      expect(disk.touched.at(-1)).toBe(`lstat ${link}`);
    }
  });

  it("goes through folders that are links only when told to, and says so; never through a file that is one", async () => {
    const { disk, probe } = setup();
    disk.put(PATH, "x");
    disk.link("C:\\Work\\Teile");
    expect(await probe.peek(win(PATH), { ...plain, follow: true })).toMatchObject({ state: "head", linked: true });
    disk.link(PATH);
    expect(await probe.peek(win(PATH), { ...plain, follow: true })).toEqual({ state: "link" });
  });

  it("tells a missing file, a missing folder, a drive that is not there, a folder of that name and a refused one apart", async () => {
    const { disk, probe } = setup();
    disk.put(PATH, "x");
    disk.put("C:\\Work\\Ordner.hcube\\y", "x");
    expect(await probe.peek(win("C:\\Work\\Teile\\Weg.hcube"), plain)).toEqual({ state: "missing" });
    expect(await probe.peek(win("C:\\Weg\\Bein.hcube"), plain)).toEqual({ state: "missing" });
    expect(await probe.peek(win("X:\\Bein.hcube"), plain)).toEqual({ state: "unreachable" });
    expect(await probe.peek(win("C:\\Work\\Ordner.hcube"), plain)).toEqual({ state: "notAFile" });
    disk.beforeOpen = () => {
      throw sysError("EACCES");
    };
    expect(await probe.peek(win(PATH), plain)).toEqual({ state: "unreadable", systemCode: "EACCES" });
  });

  it("does not read a file whose content is not on the computer", async () => {
    const { disk, probe } = setup();
    const node = disk.put(PATH, new Uint8Array(100_000));
    node.stored = 0;
    expect(await probe.peek(win(PATH), plain)).toMatchObject({ state: "onlineOnly" });
    // Partly there: nothing special on a compressed drive, but it is in the folder of a cloud service.
    node.stored = 50_000;
    expect(await probe.peek(win(PATH), { ...plain, cloud: true })).toMatchObject({ state: "onlineOnly" });
    expect(disk.touched.some((t) => t.startsWith("open"))).toBe(false);
    expect(await probe.peek(win(PATH), plain)).toMatchObject({ state: "head" });
    // What a server says about the space a file takes means nothing here.
    node.stored = 0;
    expect(await probe.peek(win(PATH), { ...plain, network: true })).toMatchObject({ state: "head" });
  });

  it("reads no other file that took the place between looking and opening: looks again, and gives up the second time", async () => {
    const { disk, probe } = setup();
    disk.put(PATH, "old", 1);
    disk.beforeOpen = () => disk.put(PATH, "new", 1);
    const look = await probe.peek(win(PATH), plain);
    expect(look.state === "head" && new TextDecoder().decode(look.head)).toBe("new");
    expect(disk.touched.filter((t) => t.startsWith("read"))).toHaveLength(1);
    const again = (): void => {
      disk.put(PATH, "x", 1);
      queueMicrotask(() => (disk.beforeOpen = again));
    };
    disk.beforeOpen = again;
    expect(await probe.peek(win(PATH), plain)).toEqual({ state: "unreadable", systemCode: "EBUSY" });
  });

  it("reads a whole file up to the limit and refuses a larger one, also one that grew since", async () => {
    const { disk, probe } = setup();
    const options = { follow: false, network: false, maxBytes: 10 };
    disk.put(PATH, "0123456789");
    const read = await probe.read(win(PATH), options);
    expect(read.state === "read" && new TextDecoder().decode(read.bytes)).toBe("0123456789");
    disk.put(PATH, "0123456789+");
    disk.touched.length = 0;
    expect(await probe.read(win(PATH), options)).toMatchObject({ state: "tooLarge", facts: { size: 11 } });
    expect(disk.touched.some((t) => t.startsWith("open"))).toBe(false);
    const grown = disk.put(PATH, "0123456789");
    grown.bytes = new Uint8Array(1000);
    expect(await probe.read(win(PATH), options)).toMatchObject({ state: "tooLarge" });
  });
});

describe("drives that do not answer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const many = (drive: string, count: number) => Array.from({ length: count }, (_, i) => win(`${drive}:\\T\\${i}.hcube`));

  it("looks at two files at once at most", async () => {
    const { disk, probe } = setup();
    for (const p of many("C", 10)) disk.put(`${p.root}${p.names.join("\\")}`, "x");
    let open = 0;
    let most = 0;
    const lstat = disk.lstat.bind(disk);
    disk.lstat = async (path) => {
      most = Math.max(most, ++open);
      await new Promise((resolve) => setTimeout(resolve, 5));
      open--;
      return lstat(path);
    };
    const looks = Promise.all(many("C", 10).map((p) => probe.peek(p, plain)));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await looks).every((l) => l.state === "head")).toBe(true);
    expect(most).toBe(2);
  });

  it("answers after two seconds, starts nothing more on that drive while the call hangs, and other drives still work", async () => {
    const { disk, probe } = setup();
    disk.put("C:\\T\\0.hcube", "x");
    disk.put("D:\\T\\0.hcube", "x");
    disk.hanging.add("D:\\");
    let answer: unknown = null;
    void probe.peek(win("D:\\T\\0.hcube"), plain).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(PROBE_LIMIT_MS - 1);
    expect(answer).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(answer).toEqual({ state: "unreachable" });
    const before = disk.touched.length;
    expect(await probe.peek(win("D:\\T\\0.hcube"), plain)).toEqual({ state: "unreachable" });
    expect(await probe.peek(win("d:\\Other\\1.hcube"), plain)).toEqual({ state: "unreachable" });
    expect(disk.touched).toHaveLength(before);
    expect((await probe.peek(win("C:\\T\\0.hcube"), plain)).state).toBe("head");
    // The drive is back: the call that hung returns, nothing follows it, and the next look goes there again.
    const after = disk.touched.length;
    disk.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(disk.touched).toHaveLength(after);
    expect((await probe.peek(win("D:\\T\\0.hcube"), plain)).state).toBe("head");
  });

  it("ten files on a drive that hangs are all answered within the one limit, with two calls", async () => {
    const { disk, probe } = setup();
    disk.hanging.add("D:\\");
    const looks = Promise.all(many("D", 10).map((p) => probe.peek(p, plain)));
    await vi.advanceTimersByTimeAsync(PROBE_LIMIT_MS);
    expect(await looks).toEqual(Array(10).fill({ state: "unreachable" }));
    expect(disk.touched).toHaveLength(2);
  });

  it("with two drives hanging nothing is started any more: the rest is busy, not lost", async () => {
    const { disk, probe } = setup();
    disk.put("C:\\T\\0.hcube", "x");
    disk.hanging.add("D:\\").add("E:\\");
    const looks = Promise.all(["D:\\a.hcube", "E:\\a.hcube", "C:\\T\\0.hcube"].map((p) => probe.peek(win(p), plain)));
    await vi.advanceTimersByTimeAsync(PROBE_LIMIT_MS);
    expect(await looks).toEqual([{ state: "unreachable" }, { state: "unreachable" }, { state: "busy" }]);
    expect(disk.touched.some((t) => t.includes("C:\\"))).toBe(false);
    disk.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect((await probe.peek(win("C:\\T\\0.hcube"), plain)).state).toBe("head");
  });

  it("closes a file that hung while it was opened, and reads nothing of it", async () => {
    const { disk, probe } = setup();
    disk.put("D:\\a.hcube", "x");
    disk.hanging.add("D:\\a.hcube");
    disk.lstat = (path) => Promise.resolve({ kind: path.endsWith("\\") ? "folder" : "file", size: 1, mtimeMs: 1, stored: 1, id: "1" });
    const look = probe.peek(win("D:\\a.hcube"), plain);
    await vi.advanceTimersByTimeAsync(PROBE_LIMIT_MS);
    expect(await look).toEqual({ state: "unreachable" });
    disk.wake();
    await vi.advanceTimersByTimeAsync(0);
    expect(disk.touched).toEqual(["open D:\\a.hcube", "close D:\\a.hcube"]);
  });

  it("a long file may take its time as long as it goes on", async () => {
    const { disk, probe } = setup();
    disk.put(PATH, new Uint8Array(9 * 1024 * 1024));
    const open = disk.open.bind(disk);
    let stall = READ_STALL_MS - 1;
    disk.open = async (path) => {
      const file = await open(path);
      return { ...file, read: async (length, position) => (await new Promise((r) => setTimeout(r, stall)), file.read(length, position)) };
    };
    const options = { follow: false, network: false, maxBytes: 20 * 1024 * 1024 };
    const read = probe.read(win(PATH), options);
    await vi.advanceTimersByTimeAsync(4 * READ_STALL_MS);
    expect(await read).toMatchObject({ state: "read" });
    stall = READ_STALL_MS + 1;
    const stuck = probe.read(win(PATH), options);
    await vi.advanceTimersByTimeAsync(READ_STALL_MS);
    expect(await stuck).toEqual({ state: "unreachable" });
    await vi.advanceTimersByTimeAsync(READ_STALL_MS);
  });
});
