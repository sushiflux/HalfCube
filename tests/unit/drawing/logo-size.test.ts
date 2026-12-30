// The stored logo is measured before it is read: a file too large to be one is never taken into memory.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type * as Fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { MAX_DRAWING_LOGO_BYTES } from "../../../app/src/engine/generated/protocol.ts";

const reads = vi.hoisted(() => ({ count: 0 }));

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn<() => void>() } }));
vi.mock("node:fs/promises", async (original) => {
  const fs = await original<typeof Fs>();
  return {
    ...fs,
    readFile: (...args: Parameters<typeof Fs.readFile>) => {
      reads.count++;
      return fs.readFile(...args);
    },
    open: async (...args: Parameters<typeof Fs.open>) => {
      const file = await fs.open(...args);
      return {
        stat: () => file.stat(),
        close: () => file.close(),
        readFile: () => {
          reads.count++;
          return file.readFile();
        },
      };
    },
  };
});
const { DrawingLogoStore, LOGO_FILE } = await import("../../../desktop/src/files/drawing-logo.ts");

it("does not read a file that is too large for a logo", async () => {
  const folder = mkdtempSync(join(tmpdir(), "halfcube-logo-size-"));
  try {
    const store = new DrawingLogoStore(folder);
    const bytes = new Uint8Array(MAX_DRAWING_LOGO_BYTES + 1);
    bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    writeFileSync(join(folder, LOGO_FILE), bytes);
    expect(await store.load()).toBeNull();
    expect(reads.count).toBe(0);
    writeFileSync(join(folder, LOGO_FILE), bytes.subarray(0, 64));
    expect((await store.load())?.byteLength).toBe(64);
    expect(reads.count).toBe(1);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
