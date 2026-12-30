// The Visual C++ runtime in the package is never older than the toolset the programs were built with, and one script decides about both.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileVersion, linkerVersion, noticeRuntimeVersion, runtimeProblems } from "../../../scripts/ci/vc-runtime-check-lib.ts";

const repo = join(import.meta.dirname, "..", "..", "..");
const text = (file: string) => readFileSync(join(repo, file), "utf8");

/** The few bytes of a Windows program the check reads. */
function program(major: number, minor: number, version?: [number, number, number, number]): Buffer {
  const data = Buffer.alloc(0x200);
  data.write("MZ", 0, "latin1");
  data.writeUInt32LE(0x80, 0x3c);
  data.write("PE\0\0", 0x80, "latin1");
  data[0x80 + 26] = major;
  data[0x80 + 27] = minor;
  if (version) {
    data.writeUInt32LE(0xfeef04bd, 0x100);
    for (const [i, at] of [10, 8, 14, 12].entries()) data.writeUInt16LE(version[i]!, 0x100 + at);
  }
  return data;
}
const runtime = (...v: [number, number, number, number]) => [{ name: "msvcp140.dll", data: program(14, 44, v) }];

describe("the Visual C++ runtime that ships", () => {
  it("is read from the files themselves", () => {
    expect(linkerVersion(program(14, 52))).toEqual({ major: 14, minor: 52 });
    expect(fileVersion(program(14, 44, [14, 44, 35211, 0]))).toBe("14.44.35211.0");
    expect(linkerVersion(Buffer.from("no program"))).toBeNull();
    expect(fileVersion(program(14, 44))).toBeNull();
  });

  it("may be as new as the toolset or newer", () => {
    const programs = [{ name: "a.exe", data: program(14, 44) }, { name: "b.dll", data: program(14, 0) }];
    expect(runtimeProblems(programs, runtime(14, 44, 35211, 0), "14.44.35211.0")).toEqual([]);
    expect(runtimeProblems(programs, runtime(14, 52, 37029, 0), "14.52.37029.0")).toEqual([]);
  });

  it("is refused when a program was built with a newer toolset", () => {
    const problems = runtimeProblems([{ name: "halfcube-engine.exe", data: program(14, 52) }], runtime(14, 44, 35211, 0), "14.44.35211.0");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("halfcube-engine.exe ist mit dem MSVC-Toolset 14.52 gebaut, die Laufzeit ist aelter (14.44)");
  });

  it("is refused when the licence notice names another version, when a file is no program and when nothing was given", () => {
    expect(runtimeProblems([{ name: "a.exe", data: program(14, 44) }], runtime(14, 44, 35211, 0), "14.44.1.0")[0]).toContain("nennt 14.44.1.0");
    expect(runtimeProblems([{ name: "a.exe", data: Buffer.alloc(9) }], runtime(14, 44, 35211, 0), "14.44.35211.0")[0]).toContain("kein Windows-Programm");
    expect(runtimeProblems([], [], "14.44.35211.0")).toHaveLength(2);
  });

  it("belongs to the toolset series and the notice", () => {
    const series = /\$HcToolsetSeries = '([\d.]+)'/.exec(text("engine/scripts/vsenv.ps1"))?.[1];
    expect(series).toBeTruthy();
    expect(noticeRuntimeVersion(join(repo, "third_party/notices.sources.json")).startsWith(`${series}.`)).toBe(true);
  });
});

describe("one place decides about toolset and runtime", () => {
  it("no other script looks for Visual Studio itself", () => {
    for (const f of ["scripts/build-installer.ps1", "scripts/notices/vc-runtime.ts", ".github/workflows/ci.yml", "render/scripts/build-windows.ps1", "engine/scripts/build-windows.ps1"]) {
      expect(text(f)).toContain("vsenv.ps1");
      expect(text(f)).not.toMatch(/vswhere\.exe|VCToolsVersion\.default/);
    }
    expect(text("scripts/build-installer.ps1")).toContain("vc-runtime-check.ts");
    // The cache keys carry the toolset that really compiles, not the newest one of the runner.
    expect(text(".github/workflows/ci.yml")).toContain("$msvc = $HcVs.Toolset");
  });

  it.runIf(process.platform === "win32")("takes the pinned series although a newer toolset lies next to it, and says what is missing", () => {
    // The search runs against made-up installations; vswhere is replaced by a script that lists them.
    const script = `
      $ErrorActionPreference = 'Stop'
      $t = Join-Path ([IO.Path]::GetTempPath()) ('hc-toolset-' + [guid]::NewGuid().ToString('N'))
      try {
        $pf = Join-Path $t 'pf'
        New-Item -ItemType Directory -Force (Join-Path $pf 'Microsoft Visual Studio\\Installer') | Out-Null
        function Add-File($p) { New-Item -ItemType Directory -Force (Split-Path $p) | Out-Null; Copy-Item (Join-Path $env:SystemRoot 'System32\\version.dll') $p }
        foreach ($v in '14.44.35207', '14.52.37025') { Add-File (Join-Path $t "vs\\VC\\Tools\\MSVC\\$v\\bin\\Hostx64\\x64\\cl.exe") }
        Add-File (Join-Path $t 'vs\\VC\\Redist\\MSVC\\14.44.35112\\x64\\Microsoft.VC143.CRT\\vcruntime140.dll')
        Add-File (Join-Path $t 'vs\\VC\\Redist\\MSVC\\14.52.37025\\x64\\Microsoft.VC145.CRT\\vcruntime140.dll')
        New-Item -ItemType Directory -Force (Join-Path $t 'newest') | Out-Null
        $src = Get-Content -Raw '${join(repo, "engine/scripts/vsenv.ps1").replaceAll("'", "''")}'
        $fn = [regex]::Match($src, '(?s)function Find-HcVisualStudio.*?\\r?\\n\\}').Value.Replace("'Microsoft Visual Studio\\Installer\\vswhere.exe'", "'Microsoft Visual Studio\\Installer\\list.ps1'")
        Set-Content (Join-Path $pf 'Microsoft Visual Studio\\Installer\\list.ps1') "'$t\\newest'; '$t\\vs'"
        \${env:ProgramFiles(x86)} = $pf
        Invoke-Expression $fn
        $r = Find-HcVisualStudio '14.44' 'Microsoft.VC143.CRT'
        "$($r.Toolset)|$(Split-Path (Split-Path (Split-Path $r.RuntimeDir)) -Leaf)|$(Split-Path $r.Root -Leaf)"
        try { Find-HcVisualStudio '14.60' 'Microsoft.VC146.CRT' } catch { "$_" }
      } finally { Remove-Item $t -Recurse -Force -ErrorAction SilentlyContinue }`;
    const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "-"], { input: `${script}\n\n`, encoding: "utf8", windowsHide: true });
    expect(r.stdout + r.stderr).toContain("14.44.35207|14.44.35112|vs");
    expect(r.stdout).toContain("No Visual Studio installation has both the MSVC toolset 14.60 and its runtime");
  });
});
