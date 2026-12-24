// Where the main process finds the picture program and how it starts it.
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { renderMemoryLimit, resolveRenderProgram, type RenderPathInput } from "../../../desktop/src/render-path.ts";

const GIB = 1024 ** 3;
const base: RenderPathInput = { packaged: false, resourcesPath: "C:\\Programs\\App\\resources", repoRoot: "G:\\work\\app", platform: "win32", env: {}, totalMemory: 32 * GIB, exists: () => true };
const installed = join(base.resourcesPath, "engine", "halfcube-render.exe");

describe("resolveRenderProgram", () => {
  it("installed: only beside the engine, whatever the environment says, and never without the sandbox", () => {
    const env = { HALFCUBE_RENDER_EXE: "C:\\evil.exe", HALFCUBE_RENDER_MEMORY_MB: "999999" };
    expect(resolveRenderProgram({ ...base, packaged: true, env })).toEqual({
      ok: true, exe: installed, source: "installed program",
      launcher: { exe: join(dirname(installed), "halfcube-engine-sandbox.exe"), args: ["--program=render", `--memory-mb=${renderMemoryLimit(32 * GIB)}`, "--installed"] },
    });
    expect(resolveRenderProgram({ ...base, packaged: true, exists: (p) => p === installed })).toMatchObject({ ok: false, message: expect.stringContaining("sandbox") });
    expect(resolveRenderProgram({ ...base, packaged: true, exists: () => false })).toMatchObject({ ok: false, message: expect.stringContaining(installed) });
  });

  it("development: the environment, then a build, then the stand-in", () => {
    expect(resolveRenderProgram({ ...base, env: { HALFCUBE_RENDER_EXE: "D:\\r\\halfcube-render.exe" } })).toMatchObject({ exe: "D:\\r\\halfcube-render.exe" });
    expect(resolveRenderProgram(base)).toMatchObject({ source: "build", exe: join(base.repoRoot, "engine", "_build", "windows-release", "bin", "halfcube-render.exe") });
    expect(resolveRenderProgram({ ...base, exists: (p) => !p.includes(`${"bin"}\\`) })).toMatchObject({ source: "stand-in" });
    expect(resolveRenderProgram({ ...base, exists: () => false })).toMatchObject({ ok: false });
    expect(resolveRenderProgram({ ...base, env: { HALFCUBE_RENDER_MEMORY_MB: "4096" } })).toMatchObject({ launcher: { args: ["--program=render", "--memory-mb=4096"] } });
  });

  it("the memory limit is a part of the computer's memory, never too little and never nothing", () => {
    expect(renderMemoryLimit(32 * GIB)).toBe(Math.floor(32 * 1024 * 0.6));
    expect(renderMemoryLimit(2 * GIB)).toBe(2048);
    expect(renderMemoryLimit(Number.NaN)).toBe(2048);
  });
});
