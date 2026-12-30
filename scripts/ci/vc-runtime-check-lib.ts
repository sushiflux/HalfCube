// Does the Visual C++ runtime that ships fit the programs it ships with? Microsoft supports a runtime that is as new as the toolset the programs were
// built with, or newer, never an older one (https://learn.microsoft.com/en-us/cpp/windows/determining-which-dlls-to-redistribute). The toolset is read
// from the files themselves: the linker writes its version into every program and library.
import { readFileSync } from "node:fs";
import { basename } from "node:path";

export interface Version {
  major: number;
  minor: number;
}

/** The linker version in the header of a Windows program or library; null when the file is none. */
export function linkerVersion(file: Buffer): Version | null {
  if (file.length < 0x40 || file.readUInt16LE(0) !== 0x5a4d) return null;
  const header = file.readUInt32LE(0x3c);
  if (header + 28 > file.length || file.readUInt32LE(header) !== 0x4550) return null;
  return { major: file.readUInt8(header + 26), minor: file.readUInt8(header + 27) };
}

/** The file version of a Windows program or library ("14.44.35211.0"); null without version information. */
export function fileVersion(file: Buffer): string | null {
  const at = file.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe]));
  if (at < 0 || at + 16 > file.length) return null;
  return [at + 10, at + 8, at + 14, at + 12].map((o) => file.readUInt16LE(o)).join(".");
}

export interface NamedFile {
  name: string;
  data: Buffer;
}

/** What is wrong with this combination, in the words of the build log; empty when it may ship. */
export function runtimeProblems(programs: NamedFile[], runtime: NamedFile[], noticeVersion: string): string[] {
  const problems: string[] = [];
  if (programs.length === 0) problems.push("Keine Programme zum Pruefen angegeben.");
  if (runtime.length === 0) problems.push("Keine Laufzeitdateien zum Pruefen angegeben.");
  let oldest: Version | null = null;
  for (const { name, data } of runtime) {
    const version = fileVersion(data);
    if (!version) {
      problems.push(`${name}: keine Versionsangabe in der Datei.`);
      continue;
    }
    if (version !== noticeVersion) problems.push(`${name} hat die Version ${version}, der Lizenzhinweis (third_party/notices.sources.json, Eintrag "vcrt") nennt ${noticeVersion}.`);
    const [major, minor] = version.split(".").map(Number) as [number, number];
    if (!oldest || major < oldest.major || (major === oldest.major && minor < oldest.minor)) oldest = { major, minor };
  }
  for (const { name, data } of programs) {
    const linker = linkerVersion(data);
    if (!linker) problems.push(`${name}: kein Windows-Programm.`);
    else if (oldest && (linker.major > oldest.major || (linker.major === oldest.major && linker.minor > oldest.minor)))
      problems.push(`${name} ist mit dem MSVC-Toolset ${linker.major}.${linker.minor} gebaut, die Laufzeit ist aelter (${oldest.major}.${oldest.minor}). Mit engine\\scripts\\build-windows.ps1 und render\\scripts\\build-windows.ps1 -Install neu bauen.`);
  }
  return problems;
}

/** The version the licence notice of the runtime names. */
export function noticeRuntimeVersion(sourcesFile: string): string {
  const { entries } = JSON.parse(readFileSync(sourcesFile, "utf8")) as { entries: { id: string; from: { version?: string } }[] };
  const version = entries.find((e) => e.id === "vcrt")?.from.version;
  if (!version) throw new Error(`${sourcesFile}: der Eintrag "vcrt" hat keine Version.`);
  return version;
}

export const readNamed = (path: string): NamedFile => ({ name: basename(path), data: readFileSync(path) });
