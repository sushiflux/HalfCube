// Finding the slicers: the uninstall entries of a fake registry and a fake file system; nothing reads the real registry or disk.
import { describe, expect, it } from "vitest";
import { detectSlicers, folderOfCommand, foldersOfEntry, isProgramPath, parseRegQuery, programName, standardFolders, UNINSTALL_ROOTS } from "../../../desktop/src/print/slicer-detect.ts";

const ENV = { ProgramW6432: "C:\\Program Files", ProgramFiles: "C:\\Program Files", "ProgramFiles(x86)": "C:\\Program Files (x86)", LOCALAPPDATA: "C:\\Users\\anna\\AppData\\Local" };

/** The output of `reg query <root> /s` in reg.exe's layout. */
const regOutput = (entries: Array<{ key: string; values: Record<string, string> }>): string =>
  entries.map((e) => [`HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${e.key}`, ...Object.entries(e.values).map(([n, v]) => `    ${n}    REG_SZ    ${v}`), ""].join("\r\n")).join("\r\n");

const files = (...paths: string[]) => {
  const set = new Set(paths.map((p) => p.toLowerCase()));
  const asked: string[] = [];
  return { asked, isFile: async (path: string) => (asked.push(path), set.has(path.toLowerCase())) };
};

describe("reading the registry's output", () => {
  it("splits keys and string values, also names with blanks and empty values; other types are skipped", () => {
    const text = [
      "",
      "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\OrcaSlicer",
      "    DisplayName    REG_SZ    OrcaSlicer",
      "    Inno Setup: App Path    REG_SZ    C:\\Program Files\\OrcaSlicer",
      "    EstimatedSize    REG_DWORD    0x1000",
      "    Comments    REG_SZ    ",
      "    DisplayIcon    REG_EXPAND_SZ    C:\\Program Files\\OrcaSlicer\\orca-slicer.exe,0",
      "",
      "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Other",
      "    DisplayName    REG_SZ    Other Program",
    ].join("\r\n");
    const entries = parseRegQuery(text);
    expect(entries).toHaveLength(2);
    expect(entries[0]!.values).toEqual({ DisplayName: "OrcaSlicer", "Inno Setup: App Path": "C:\\Program Files\\OrcaSlicer", Comments: "", DisplayIcon: "C:\\Program Files\\OrcaSlicer\\orca-slicer.exe,0" });
    expect(entries[1]!.values).toEqual({ DisplayName: "Other Program" });
  });

  it("takes the folder from a quoted or unquoted program path, with an icon index or arguments", () => {
    expect(folderOfCommand('"C:\\Program Files\\Bambu Studio\\uninst.exe" /S')).toBe("C:\\Program Files\\Bambu Studio");
    expect(folderOfCommand("C:\\Program Files\\OrcaSlicer\\orca-slicer.exe,0")).toBe("C:\\Program Files\\OrcaSlicer");
    expect(folderOfCommand("C:\\Program Files\\OrcaSlicer\\Uninstall.exe /x")).toBe("C:\\Program Files\\OrcaSlicer");
    expect(folderOfCommand("MsiExec.exe /X{123}")).toBeNull();
    expect(folderOfCommand('"unterminated')).toBeNull();
    expect(folderOfCommand(undefined)).toBeNull();
  });

  it("lists the install location, the icon's and the uninstaller's folder once each", () => {
    expect(
      foldersOfEntry({ key: "x", values: { InstallLocation: '"D:\\Slicer\\"', DisplayIcon: "D:\\Slicer\\bambu-studio.exe", UninstallString: "D:\\Slicer\\uninst.exe" } }),
    ).toEqual(["D:\\Slicer\\", "D:\\Slicer"]);
    expect(foldersOfEntry({ key: "x", values: { InstallLocation: "relative\\path" } })).toEqual([]);
  });

  it("knows the standard folders only from absolute environment values", () => {
    expect(standardFolders(ENV)).toEqual(["C:\\Program Files", "C:\\Program Files (x86)", "C:\\Users\\anna\\AppData\\Local\\Programs"]);
    expect(standardFolders({ ProgramFiles: "relative" })).toEqual([]);
  });
});

describe("finding the slicers", () => {
  it("finds a slicer in the folder its uninstall entry names, also outside the standard folders", async () => {
    const fake = files("D:\\Tools\\Bambu\\bambu-studio.exe");
    const registry = async (root: string) =>
      root === UNINSTALL_ROOTS[0] ? regOutput([{ key: "Bambu Studio", values: { DisplayName: "Bambu Studio", InstallLocation: "D:\\Tools\\Bambu" } }]) : "";
    expect(await detectSlicers({ platform: "win32", env: ENV, registry, isFile: fake.isFile })).toEqual([{ id: "bambu", path: "D:\\Tools\\Bambu\\bambu-studio.exe" }]);
  });

  it("finds all three in the standard folders without any registry entry, in a fixed order", async () => {
    const fake = files(
      "C:\\Program Files\\Prusa3D\\PrusaSlicer\\prusa-slicer.exe",
      "C:\\Program Files\\OrcaSlicer\\orca-slicer.exe",
      "C:\\Users\\anna\\AppData\\Local\\Programs\\Bambu Studio\\bambu-studio.exe",
    );
    const found = await detectSlicers({ platform: "win32", env: ENV, registry: async () => "", isFile: fake.isFile });
    expect(found).toEqual([
      { id: "bambu", path: "C:\\Users\\anna\\AppData\\Local\\Programs\\Bambu Studio\\bambu-studio.exe" },
      { id: "orca", path: "C:\\Program Files\\OrcaSlicer\\orca-slicer.exe" },
      { id: "prusa", path: "C:\\Program Files\\Prusa3D\\PrusaSlicer\\prusa-slicer.exe" },
    ]);
  });

  it("lists nothing for an entry whose program file is missing, and does not take another program's entry", async () => {
    const fake = files();
    const registry = async () =>
      regOutput([
        { key: "OrcaSlicer", values: { DisplayName: "OrcaSlicer", InstallLocation: "C:\\Gone\\OrcaSlicer" } },
        { key: "Bambu Lab Handy", values: { DisplayName: "Bambu Handy", InstallLocation: "C:\\Program Files\\Bambu Studio" } },
      ]);
    expect(await detectSlicers({ platform: "win32", env: ENV, registry, isFile: fake.isFile })).toEqual([]);
    expect(fake.asked).toContain("C:\\Gone\\OrcaSlicer\\orca-slicer.exe");
    // "Bambu Handy" is not Bambu Studio: its folder is not tried for bambu-studio.exe through the registry (only as a standard folder).
    expect(fake.asked.filter((p) => p === "C:\\Program Files\\Bambu Studio\\bambu-studio.exe")).toHaveLength(1);
  });

  it("goes on when a registry root cannot be read", async () => {
    const fake = files("C:\\Program Files\\OrcaSlicer\\orca-slicer.exe");
    const registry = async () => {
      throw new Error("access denied");
    };
    expect(await detectSlicers({ platform: "win32", env: ENV, registry, isFile: fake.isFile })).toEqual([{ id: "orca", path: "C:\\Program Files\\OrcaSlicer\\orca-slicer.exe" }]);
  });

  it("looks only in the given folders when the tests point it at a folder of fake programs, and never into the registry", async () => {
    const fake = files("E:\\fake\\OrcaSlicer\\orca-slicer.exe", "C:\\Program Files\\Bambu Studio\\bambu-studio.exe");
    let asked = 0;
    const registry = async () => (asked++, regOutput([{ key: "Bambu Studio", values: { DisplayName: "Bambu Studio", InstallLocation: "C:\\Program Files\\Bambu Studio" } }]));
    expect(await detectSlicers({ platform: "win32", env: ENV, registry, isFile: fake.isFile, programFolders: ["E:\\fake"] })).toEqual([{ id: "orca", path: "E:\\fake\\OrcaSlicer\\orca-slicer.exe" }]);
    expect(asked).toBe(0);
  });

  it("does not look on Linux and macOS yet", async () => {
    const fake = files("/usr/bin/prusa-slicer");
    expect(await detectSlicers({ platform: "linux", env: {}, isFile: fake.isFile })).toEqual([]);
    expect(await detectSlicers({ platform: "darwin", env: {}, isFile: fake.isFile })).toEqual([]);
    expect(fake.asked).toEqual([]);
  });
});

describe("a program the user picks", () => {
  it("must be an absolute .exe on Windows: no script that needs a shell, no device path, no control characters", () => {
    expect(isProgramPath("C:\\Program Files\\UltiMaker Cura 5.9\\UltiMaker-Cura.exe", "win32")).toBe(true);
    expect(isProgramPath("\\\\server\\share\\slicer.EXE", "win32")).toBe(true);
    for (const path of ["slicer.exe", "C:\\tools\\slicer.bat", "C:\\tools\\slicer.cmd", "C:\\tools\\slicer.ps1", "\\\\.\\C:\\x.exe", "\\\\?\\C:\\x.exe", "C:\\a\nb.exe", ""]) {
      expect(isProgramPath(path, "win32")).toBe(false);
    }
    expect(isProgramPath("/opt/slicer/slicer", "linux")).toBe(true);
    expect(isProgramPath("slicer", "linux")).toBe(false);
    expect(isProgramPath("/", "linux")).toBe(false);
  });

  it("is shown by its file name without the extension", () => {
    expect(programName("C:\\Program Files\\UltiMaker Cura 5.9\\UltiMaker-Cura.exe")).toBe("UltiMaker-Cura");
    expect(programName("/opt/slicer/slic3r")).toBe("slic3r");
  });
});
