// The IPC of the bug report (desktop/src/report/report-ipc.ts): only the program's own page may call, every argument is checked again, the page names neither an
// address nor a path, and the names of the account and of the computer are taken out.
import { join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Frame = { url: string; parent: unknown } | null;
type Handler = (event: { senderFrame: Frame; sender: { id: number } }, raw?: unknown) => Promise<unknown>;
const handlers = new Map<string, Handler>();

vi.mock("electron", () => ({ ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } }));

const { installReportIpc, parseReportSave, ReportService } = await import("../../../desktop/src/report/report-ipc.ts");
const { RelayClient } = await import("../../../desktop/src/report/relay-client.ts");
const types = await import("../../../app/src/report/report-types.ts");
const { FakeFs, FakeSystem, sysError } = await import("../files/helpers.ts");

const own: Frame = { url: "app://halfcube/index.html", parent: null };
const folder = resolve("work", "reports");
const payload = { v: 1, kind: "general", subject: "Cannot open", text: "It does not open at all." };
const system = { osName: "Windows 11 Pro", osBuild: "26100", memoryGib: 16, displays: [] };

function setup() {
  handlers.clear();
  const fs = new FakeFs();
  const logs: string[] = [];
  const posted: unknown[] = [];
  const picks: (string | null)[] = [];
  const asked: string[] = [];
  const log = (line: string) => logs.push(line);
  const relay = new RelayClient({
    endpoint: "https://reports.example.workers.dev/",
    fetch: (_url, init) => {
      posted.push(JSON.parse(init.body as string));
      return Promise.resolve(Response.json({ ok: true, number: "R-20261218-7K3QF" }));
    },
    log,
  });
  const service = new ReportService({
    relay,
    system: () => Promise.resolve(system),
    ownNames: () => ["Max Muster", "PC-MAX", "max"],
    pickTarget: (_owner, { defaultPath }) => {
      asked.push(defaultPath);
      return Promise.resolve(picks.shift() ?? null);
    },
    fs,
    files: new FakeSystem(),
    log,
  });
  installReportIpc({ service, isTrustedFrame: (frame) => frame !== null && frame.parent === null && frame.url.startsWith("app://halfcube/"), log });
  return { fs, logs, posted, picks, asked };
}
const call = (channel: string, raw?: unknown, frame: Frame = own): Promise<unknown> => handlers.get(channel)!({ senderFrame: frame, sender: { id: 7 } }, raw);

let ctx: ReturnType<typeof setup>;
beforeEach(() => {
  ctx = setup();
});

describe("who may call", () => {
  it("refuses other pages and inner frames on every channel", async () => {
    for (const frame of [null, { url: "https://example.com/", parent: null }, { url: "app://halfcube/index.html", parent: own }])
      for (const channel of [types.IPC_REPORT_INFO, types.IPC_REPORT_REDACT, types.IPC_REPORT_SEND, types.IPC_REPORT_SAVE]) await expect(call(channel, payload, frame)).rejects.toThrow("own page");
    expect(ctx.posted).toEqual([]);
  });
});

describe("sending", () => {
  it("passes on a report of the fixed shape and answers with its number", async () => {
    expect(await call(types.IPC_REPORT_SEND, payload)).toEqual({ kind: "sent", number: "R-20261218-7K3QF" });
    expect(ctx.posted).toEqual([payload]);
  });

  it("refuses an address, extra fields and texts over the limit", async () => {
    for (const raw of [undefined, "x", { ...payload, url: "https://example.com/" }, { ...payload, text: "x".repeat(20_000) }]) await expect(call(types.IPC_REPORT_SEND, raw)).rejects.toThrow("not a report");
    expect(ctx.posted).toEqual([]);
  });
});

describe("facts and names", () => {
  it("says whether sending is possible and what the computer is", async () => {
    expect(await call(types.IPC_REPORT_INFO)).toEqual({ canSend: true, system });
  });

  it("takes the account's and the computer's names out", async () => {
    expect(await call(types.IPC_REPORT_REDACT, { text: "max on pc-max: MAX MUSTER, Maximum", by: "<Name>" })).toBe("<Name> on <Name>: <Name>, Maximum");
    for (const raw of [{ text: 5, by: "x" }, { text: "a", by: "" }, { text: "a".repeat(50_000), by: "x" }, { text: "a", by: "x", more: 1 }]) await expect(call(types.IPC_REPORT_REDACT, raw)).rejects.toThrow(TypeError);
  });
});

describe("saving as a file", () => {
  const request = { text: "Report\nline", suggestedName: "Bug report.txt" };

  it("writes the text where the user pointed and answers with the name only", async () => {
    ctx.picks.push(join(folder, "Mine"));
    expect(await call(types.IPC_REPORT_SAVE, request)).toEqual({ kind: "saved", displayName: "Mine.txt" });
    expect(ctx.asked).toEqual(["Bug report.txt"]);
    expect(new TextDecoder().decode(await ctx.fs.readFile(join(folder, "Mine.txt")))).toBe("Report\nline\n");
  });

  it("is quiet when cancelled and names a failure with its code, without the folder", async () => {
    expect(await call(types.IPC_REPORT_SAVE, request)).toEqual({ kind: "cancelled" });
    ctx.picks.push(join(folder, "Mine.txt"));
    vi.spyOn(ctx.fs, "createExclusive").mockRejectedValue(sysError("EACCES", `EACCES: permission denied, open '${join(folder, "Mine.txt")}'`));
    const result = await call(types.IPC_REPORT_SAVE, request);
    expect(result).toMatchObject({ kind: "error", error: { code: "HC-REPORT-007" } });
    expect(JSON.stringify(result)).not.toContain("reports");
  });

  it("takes no path and no other text", () => {
    for (const raw of [{ ...request, suggestedName: "..\\x.txt" }, { ...request, path: "C:\\x" }, { ...request, text: "" }, { ...request, text: "x".repeat(200_001) }, { ...request, text: "a\u0000b" }]) expect(() => parseReportSave(raw)).toThrow(TypeError);
  });
});
