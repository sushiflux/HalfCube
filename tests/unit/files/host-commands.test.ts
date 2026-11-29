// runFileCommand (app/src/files/host.ts): a file command that does not run is never silent (review 1.1, finding 4).
import { describe, expect, it, vi } from "vitest";
import type { CommandResult } from "../../../app/src/commands/registry.ts";
import { FILE_COMMAND_ATTEMPTS, FILE_COMMAND_CODE, FILE_COMMAND_NOTICE_KEY, runFileCommand } from "../../../app/src/files/host.ts";
import { NoticeStore } from "../../../app/src/files/notices.ts";
import { makeState } from "../../../app/src/i18n/core.ts";

const busy: CommandResult = { ok: false, error: { code: "busy", message: "document.new: Another change is in progress (an undo group is open).", details: { reason: "undo_group_open" } } };
const ok: CommandResult = { ok: true, result: {} };

function setup(answers: CommandResult[], language: "de" | "en" = "de") {
  const notices = new NoticeStore();
  const state = makeState(language);
  const run = vi.fn<(id: string, params: Record<string, unknown>, options: { source: "ui" | "shortcut" }) => Promise<CommandResult>>(async () => answers.shift() ?? ok);
  const waits: number[] = [];
  const logs: string[] = [];
  const deps = {
    commands: { run },
    notices,
    text: () => ({ t: state.t }),
    wait: async (ms: number) => void waits.push(ms),
    log: (line: string) => logs.push(line),
  };
  return { deps, notices, run, waits, logs };
}

describe("runFileCommand", () => {
  it("runs the command once when it works, and shows nothing", async () => {
    const t = setup([ok]);
    await runFileCommand(t.deps, "document.save", "shortcut");
    expect(t.run).toHaveBeenCalledTimes(1);
    expect(t.run).toHaveBeenCalledWith("document.save", {}, { source: "shortcut" });
    expect(t.notices.getNotices()).toEqual([]);
  });

  it("tries again while busy, and shows nothing when a later try works", async () => {
    const t = setup([busy, busy, ok]);
    await runFileCommand(t.deps, "document.open");
    expect(t.run).toHaveBeenCalledTimes(3);
    expect(t.waits).toHaveLength(2);
    expect(t.notices.getNotices()).toEqual([]);
  });

  it("a command that stays busy gives a notice with the command named, the reason and the complete registry text", async () => {
    const t = setup(Array.from({ length: FILE_COMMAND_ATTEMPTS }, () => busy));
    await runFileCommand(t.deps, "document.new");
    expect(t.run).toHaveBeenCalledTimes(FILE_COMMAND_ATTEMPTS);
    const [notice] = t.notices.getNotices();
    expect(notice).toMatchObject({ key: FILE_COMMAND_NOTICE_KEY, code: FILE_COMMAND_CODE });
    expect(notice?.headline).toBe("Neu gerade nicht möglich");
    expect(notice?.details.map((d) => d.text).join("\n")).toContain("Another change is in progress");
    expect(t.logs).toHaveLength(1);
  });

  it("the English text names the command with the English label", async () => {
    const t = setup(Array.from({ length: FILE_COMMAND_ATTEMPTS }, () => busy), "en");
    await runFileCommand(t.deps, "document.saveAs");
    expect(t.notices.getNotices()[0]?.headline).toBe("Save as is not possible right now");
  });

  it("another failure is not retried and is shown with its code and text", async () => {
    const t = setup([{ ok: false, error: { code: "internal", message: "document.save: unexpected failure: boom" } }]);
    await runFileCommand(t.deps, "document.save");
    expect(t.run).toHaveBeenCalledTimes(1);
    const [notice] = t.notices.getNotices();
    expect(notice?.headline).toBe("Speichern nicht ausgeführt");
    expect(notice?.details.map((d) => d.text).join("\n")).toContain("boom");
  });

  it("a notice the user closed earlier does not hide the next failure, and a success removes it", async () => {
    const stuck = setup(Array.from({ length: FILE_COMMAND_ATTEMPTS * 2 }, () => busy));
    await runFileCommand(stuck.deps, "document.new");
    stuck.notices.dismiss(FILE_COMMAND_NOTICE_KEY);
    await runFileCommand(stuck.deps, "document.new");
    expect(stuck.notices.getNotices()).toHaveLength(1);
    stuck.deps.commands.run.mockResolvedValueOnce(ok);
    await runFileCommand(stuck.deps, "document.new");
    expect(stuck.notices.getNotices()).toEqual([]);
  });
});
