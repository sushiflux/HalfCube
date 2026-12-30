// Several files into one folder: one choice of place, one question about what is there, and an exact account of what was saved and what was not.
import { describe, expect, it, vi } from "vitest";
import type { ExportError, ExportFolderResult, ExportPartRequest, ExportPartResult } from "../../../app/src/files/export-types.ts";
import { saveSeveral } from "../../../app/src/screens/main/drawing/output/save-several.ts";

const names = ["Tisch Blatt 1.svg", "Tisch Blatt 2.svg", "Tisch Blatt 3.svg"];
const full: ExportError = { code: "HC-EXPORT-001", systemCode: "ENOSPC", systemText: "no space", path: "D:\\x" };

function run(options: { chosen?: ExportFolderResult; agree?: boolean; answer?: (part: ExportPartRequest) => ExportPartResult; make?: (i: number) => Promise<Uint8Array>; control?: AbortController } = {}) {
  const parts: ExportPartRequest[] = [];
  const agree = vi.fn<(existing: readonly string[], folder: string) => Promise<boolean>>(async () => options.agree ?? true);
  const chooseFolder = vi.fn<() => Promise<ExportFolderResult>>(async () => options.chosen ?? { kind: "chosen", ticket: "t", displayPath: "D:\\Aus", existing: [] });
  const outcome = saveSeveral({
    bridge: {
      chooseFolder,
      savePart: async (part) => {
        parts.push(part);
        return options.answer?.(part) ?? { kind: "saved", displayName: names[part.index]!, displayPath: `D:\\Aus\\${names[part.index]}` };
      },
    },
    format: "svg",
    names,
    title: "Ordner",
    agree,
    make: options.make ?? (async (i) => new Uint8Array([i])),
    words: {
      made: (error) => ({ reason: "made", code: "M", detail: String(error) }),
      written: (error) => ({ reason: "written", code: error.code, detail: error.systemText }),
      appeared: (path) => ({ reason: "appeared", code: "A", detail: path }),
    },
    signal: (options.control ?? new AbortController()).signal,
  });
  return { outcome, parts, agree, chooseFolder };
}

describe("several files into one folder", () => {
  it("asks for the folder once and for nothing else, and writes every file by its place", async () => {
    const { outcome, parts, agree, chooseFolder } = run();
    expect(await outcome).toEqual({ kind: "done", folder: "D:\\Aus", saved: 3, failed: [], stopped: false });
    expect(chooseFolder).toHaveBeenCalledExactlyOnceWith({ format: "svg", names, labels: { title: "Ordner" } });
    expect(agree).not.toHaveBeenCalled();
    expect(parts.map((p) => [p.index, p.replace, p.bytes[0]])).toEqual([[0, false, 0], [1, false, 1], [2, false, 2]]);
  });

  it("asks once about all files that are there, and writes nothing without a yes", async () => {
    const chosen = { kind: "chosen", ticket: "t", displayPath: "D:\\Aus", existing: [0, 2] } as const;
    const yes = run({ chosen: { ...chosen, existing: [0, 2] } });
    expect(await yes.outcome).toMatchObject({ saved: 3 });
    expect(yes.agree).toHaveBeenCalledExactlyOnceWith([names[0], names[2]], "D:\\Aus");
    expect(yes.parts.map((p) => p.replace)).toEqual([true, false, true]);
    const no = run({ chosen: { ...chosen, existing: [0, 2] }, agree: false });
    expect(await no.outcome).toEqual({ kind: "cancelled" });
    expect(no.parts).toEqual([]);
  });

  it("goes on after a file that fails and names each one with its reason", async () => {
    const { outcome } = run({
      make: async (i) => {
        if (i === 0) throw new Error("too large");
        return new Uint8Array([i]);
      },
      answer: ({ index }) => (index === 1 ? { kind: "error", error: full } : { kind: "exists", displayPath: "D:\\Aus\\3" }),
    });
    expect(await outcome).toEqual({
      kind: "done",
      folder: "D:\\Aus",
      saved: 0,
      stopped: false,
      failed: [
        { name: names[0], reason: "made", code: "M", detail: "Error: too large" },
        { name: names[1], reason: "written", code: "HC-EXPORT-001", detail: "no space" },
        { name: names[2], reason: "appeared", code: "A", detail: "D:\\Aus\\3" },
      ],
    });
  });

  it("stops after the file that is being made, says how many are saved and calls none of the others failed", async () => {
    const control = new AbortController();
    const { outcome, parts } = run({
      control,
      make: async (i) => {
        if (i === 1) {
          control.abort();
          throw new Error("cancelled");
        }
        return new Uint8Array([i]);
      },
    });
    expect(await outcome).toEqual({ kind: "done", folder: "D:\\Aus", saved: 1, failed: [], stopped: true });
    expect(parts).toHaveLength(1);
  });

  it("a closed dialog and a folder that cannot be used write nothing", async () => {
    expect(await run({ chosen: { kind: "cancelled" } }).outcome).toEqual({ kind: "cancelled" });
    expect(await run({ chosen: { kind: "error", error: full } }).outcome).toEqual({ kind: "refused", error: full });
  });
});
