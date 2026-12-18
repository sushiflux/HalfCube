// The clips of a language go into the HTML manual as they are: only files with a clip's name, no folder, nothing when there are none.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
// @ts-expect-error plain ESM script without type declarations
import * as buildModule from "../../../scripts/docs-html/build.mjs";

const build = buildModule as unknown as { CLIP_NAME: RegExp; copyClips: (from: string, to: string) => number };

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "hc-clips-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("copying the clips into the manual", () => {
  it("copies the webm files named like a tool and leaves everything else", () => {
    const from = join(dir, "clips");
    mkdirSync(join(from, "nested.webm"), { recursive: true });
    for (const name of ["line.webm", "sketch-fillet.webm", "patternRect.webm", "run.exe", "notes.txt", "a.webm.exe", "-x.webm", "x_y.webm"]) writeFileSync(join(from, name), "x");
    const to = join(dir, "out", "clips");
    expect(build.copyClips(from, to)).toBe(3);
    expect(readdirSync(to).sort()).toEqual(["line.webm", "patternRect.webm", "sketch-fillet.webm"]);
  });

  it("without a clips folder nothing is made", () => {
    expect(build.copyClips(join(dir, "missing"), join(dir, "out"))).toBe(0);
    expect(existsSync(join(dir, "out"))).toBe(false);
  });

  it("a clip's name is the id of a tool, also one with a capital letter", () => {
    expect(build.CLIP_NAME.test("patternRect.webm")).toBe(true);
  });
});
