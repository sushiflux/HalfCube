import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { isManualAnchor, manualUrl, resolveManualFolder } from "../../../desktop/src/manual-path.ts";
// @ts-expect-error plain ESM script without type declarations
import * as anchorModule from "../../../scripts/docs-html/anchors.mjs";

const base = {
  packaged: false,
  resourcesPath: "C:\\Programs\\HalfCube\\current\\resources",
  repoRoot: "C:\\work\\halfcube",
  env: {} as Record<string, string | undefined>,
};

describe("resolveManualFolder", () => {
  it("packaged: only resources/handbuch/<language>, whatever the environment says", () => {
    const dir = join(base.resourcesPath, "handbuch", "de");
    const seen: string[] = [];
    const r = resolveManualFolder({ ...base, packaged: true, language: "de", env: { HALFCUBE_MANUAL_DIR: "C:\\evil" }, exists: (p) => (seen.push(p), p === join(dir, "index.html")) });
    expect(r).toEqual({ ok: true, dir, indexFile: join(dir, "index.html"), source: "installed program" });
    expect(seen).toEqual([join(dir, "index.html")]);
  });

  it("packaged: names the expected folder when the manual is missing", () => {
    const r = resolveManualFolder({ ...base, packaged: true, language: "en", exists: () => false });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining(join(base.resourcesPath, "handbuch", "en")) });
    expect(JSON.stringify(r)).toContain("Reinstall");
  });

  it("development: the build folder of the repository, per language", () => {
    const dir = join(base.repoRoot, "_build", "handbuch-html", "en");
    const r = resolveManualFolder({ ...base, language: "en", exists: (p) => p === join(dir, "index.html") });
    expect(r).toEqual({ ok: true, dir, indexFile: join(dir, "index.html"), source: "development build" });
  });

  it("development: HALFCUBE_MANUAL_DIR replaces the build folder", () => {
    const dir = join(resolve("C:\\tmp\\other-manual"), "de");
    const r = resolveManualFolder({ ...base, language: "de", env: { HALFCUBE_MANUAL_DIR: "C:\\tmp\\other-manual" }, exists: (p) => p === join(dir, "index.html") });
    expect(r).toMatchObject({ ok: true, dir, source: "HALFCUBE_MANUAL_DIR" });
  });

  it("development: says how to build the manual when it is not there, and does not fall back to the other language", () => {
    const r = resolveManualFolder({ ...base, language: "de", exists: (p) => p.includes(join("handbuch-html", "en")) });
    expect(r).toMatchObject({ ok: false, message: expect.stringContaining("docs-html/build.mjs") });
  });
});

describe("manualUrl", () => {
  const index = "C:\\Program Files\\Half Cube\\resources\\handbuch\\de\\index.html";

  it("builds a file address with the section after the hash", () => {
    expect(manualUrl(index, { anchor: "s-7-12" })).toBe("file:///C:/Program%20Files/Half%20Cube/resources/handbuch/de/index.html#s-7-12");
  });

  it("can force a colour mode", () => {
    expect(manualUrl(index, { anchor: "s-7", theme: "dark" })).toBe("file:///C:/Program%20Files/Half%20Cube/resources/handbuch/de/index.html?theme=dark#s-7");
  });

  it("leaves out an anchor that is not a section id (nothing from outside reaches the address)", () => {
    const bare = "file:///C:/Program%20Files/Half%20Cube/resources/handbuch/de/index.html";
    for (const bad of ["", "7.12", "s-7-12#x", "s-7 12", "../x", "javascript:alert(1)", "s-7-12--", "s-" + "1".repeat(300)]) {
      expect({ bad, url: manualUrl(index, { anchor: bad }) }).toEqual({ bad, url: bare });
    }
    expect(manualUrl(index, { theme: "red" as unknown as "dark" })).not.toContain("theme");
  });
});

describe("the anchor rule of the main process matches the one of the build", () => {
  const buildPattern = (anchorModule as { ANCHOR_PATTERN: RegExp }).ANCHOR_PATTERN;
  it("accepts and rejects the same ids", () => {
    for (const id of ["s-1", "s-7-12", "s-7-12--was-if-tut", "s-7-12--a-b-2", "s-", "s-7-12--", "S-7", "s-7_1", "s-7-12--Ä", "7-12"]) {
      expect({ id, accepted: isManualAnchor(id) }).toEqual({ id, accepted: buildPattern.test(id) });
    }
  });
});
