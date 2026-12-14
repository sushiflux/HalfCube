// Finds the installed slicers (Bambu Studio, OrcaSlicer, PrusaSlicer) once, for "3D drucken". The result is remembered by the print
// service (print-store.ts); this module only looks.
//
// Windows: the uninstall entries of the registry (machine-wide, the 32-bit view, and the current user) name each installed program by its
// display name and usually its folder (InstallLocation, the icon or the uninstaller next to the program); the program file must then exist
// in that folder under its known name. After that the standard install folders are tried (Program Files and the per-user Programs folder).
// The registry is read with the system's own reg.exe (no shell, arguments as an array); a failure there only means "nothing found there".
//
// The names come from the slicers' build files: OrcaSlicer's CMake/CPack setup installs "orca-slicer.exe" into Program Files\OrcaSlicer
// and registers the uninstall key "OrcaSlicer"; Bambu Studio's and PrusaSlicer's build files name the program files "bambu-studio" and
// "prusa-slicer". Their installers are not part of their sources, so for those two the folder comes from the uninstall entry and the
// usual folders "Bambu Studio" and "Prusa3D\PrusaSlicer" are only a fallback.
//
// Linux and macOS: not looked for yet (TODO when those platforms are taken up: the AppImage, Flatpak and /usr/bin names on Linux, the
// .app bundles in /Applications on macOS, which are started through "open -a" rather than as a file). "Anderes Programm wählen…" works there.
import { dirname, isAbsolute, win32 } from "node:path";
import { KNOWN_SLICERS, type KnownSlicerId } from "../../../app/src/print/print-types.ts";

/** What a slicer is called in the uninstall entries, its program file, and the folders below the standard install folders. */
interface SlicerLook {
  displayName: RegExp;
  exe: string;
  folders: readonly string[];
}

export const SLICER_LOOKS: Readonly<Record<KnownSlicerId, SlicerLook>> = {
  bambu: { displayName: /^bambu\s*studio\b/i, exe: "bambu-studio.exe", folders: ["Bambu Studio", "BambuStudio"] },
  orca: { displayName: /^orca\s*slicer\b/i, exe: "orca-slicer.exe", folders: ["OrcaSlicer", "Orca Slicer"] },
  prusa: { displayName: /^prusa\s*slicer\b/i, exe: "prusa-slicer.exe", folders: [win32.join("Prusa3D", "PrusaSlicer"), "PrusaSlicer"] },
};

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

/** The uninstall roots of the registry: machine-wide (64-bit view), machine-wide 32-bit programs, and the current user. */
export const UNINSTALL_ROOTS = [
  "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
  "HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall",
] as const;

export interface DetectPorts {
  platform: NodeJS.Platform;
  /** The environment variables the standard folders come from (ProgramW6432, ProgramFiles, ProgramFiles(x86), LOCALAPPDATA). */
  env: Readonly<Record<string, string | undefined>>;
  /** The output of `reg query <root> /s`; "" when the key does not exist or reg.exe failed. Absent: the registry is not read (tests, the e2e folder). */
  registry?: (root: string) => Promise<string>;
  /** True for an existing regular file. */
  isFile(path: string): Promise<boolean>;
  /** Only these folders stand for the standard install folders (the end-to-end tests point it at a folder of fake programs). */
  programFolders?: readonly string[];
}

export interface FoundSlicer {
  id: KnownSlicerId;
  path: string;
}

export interface RegistryEntry {
  key: string;
  values: Record<string, string>;
}

/**
 * Splits the output of `reg query <root> /s` into its keys and their string values: a line that starts with "HKEY_" opens a key, an indented
 * line "    Name    REG_SZ    Value" is a value of it (REG_EXPAND_SZ too; other types are skipped). Names may hold single blanks ("Inno Setup: App Path").
 */
export function parseRegQuery(text: string): RegistryEntry[] {
  const entries: RegistryEntry[] = [];
  let current: RegistryEntry | null = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith("HKEY_")) {
      current = { key: raw.trim(), values: {} };
      entries.push(current);
      continue;
    }
    if (!current || !/^\s/.test(raw)) continue;
    // Name, type and value are separated by runs of four blanks (reg.exe's layout); the value may be empty.
    const m = /^\s+(.+?)\s{4}(REG_SZ|REG_EXPAND_SZ)(?:\s{4}(.*))?$/.exec(raw);
    if (m) current.values[m[1]!] = (m[3] ?? "").trim();
  }
  return entries;
}

/** The folder a path value of an uninstall entry points into: the path of a program file (quoted or not, with an icon index ",0") minus the file. */
export function folderOfCommand(value: string | undefined): string | null {
  if (!value) return null;
  let path = value.trim();
  if (path.startsWith('"')) {
    const end = path.indexOf('"', 1);
    if (end < 0) return null;
    path = path.slice(1, end);
  } else {
    // Unquoted: up to ".exe" (an uninstaller with arguments), else without an icon index.
    const exe = /^(.*?\.exe)\b/i.exec(path);
    path = exe ? exe[1]! : path.replace(/,\s*-?\d+$/, "");
  }
  return win32.isAbsolute(path) && /\.exe$/i.test(path) ? win32.dirname(path) : null;
}

/** The folders an uninstall entry names for the program: its InstallLocation, the folder of its icon and of its uninstaller. */
export function foldersOfEntry(entry: RegistryEntry): string[] {
  const out: string[] = [];
  const location = entry.values["InstallLocation"]?.replace(/^"|"$/g, "").trim();
  if (location && win32.isAbsolute(location)) out.push(location);
  for (const name of ["DisplayIcon", "UninstallString"]) {
    const folder = folderOfCommand(entry.values[name]);
    if (folder) out.push(folder);
  }
  return [...new Set(out)];
}

/** The standard install folders on Windows: Program Files (64-bit and the 32-bit one) and the per-user Programs folder. */
export function standardFolders(env: Readonly<Record<string, string | undefined>>): string[] {
  const out: string[] = [];
  for (const value of [env["ProgramW6432"], env["ProgramFiles"], env["ProgramFiles(x86)"]]) if (value && win32.isAbsolute(value)) out.push(value);
  const local = env["LOCALAPPDATA"];
  if (local && win32.isAbsolute(local)) out.push(win32.join(local, "Programs"));
  return [...new Set(out)];
}

/** Looks for the known slicers; each is listed once, with the first program file found. Nothing is started. */
export async function detectSlicers(ports: DetectPorts): Promise<FoundSlicer[]> {
  if (ports.platform !== "win32") return [];
  const found = new Map<KnownSlicerId, string>();
  const tryFile = async (id: KnownSlicerId, folder: string): Promise<void> => {
    if (found.has(id)) return;
    const path = win32.join(folder, SLICER_LOOKS[id].exe);
    if (win32.isAbsolute(path) && (await ports.isFile(path))) found.set(id, path);
  };

  if (ports.registry && !ports.programFolders) {
    for (const root of UNINSTALL_ROOTS) {
      let text = "";
      try {
        text = await ports.registry(root);
      } catch {
        // A root that cannot be read (a policy, no such key) is a root without slicers.
        text = "";
      }
      for (const entry of parseRegQuery(text)) {
        const name = entry.values["DisplayName"] ?? "";
        for (const id of KNOWN_SLICERS) {
          if (!SLICER_LOOKS[id].displayName.test(name)) continue;
          for (const folder of foldersOfEntry(entry)) await tryFile(id, folder);
        }
      }
    }
  }

  const bases = ports.programFolders ?? standardFolders(ports.env);
  for (const id of KNOWN_SLICERS) for (const base of bases) for (const sub of SLICER_LOOKS[id].folders) await tryFile(id, win32.join(base, sub));

  return KNOWN_SLICERS.filter((id) => found.has(id)).map((id) => ({ id, path: found.get(id)! }));
}

/** The name a program the user chose is shown with: its file name without the extension ("UltiMaker-Cura"). */
export function programName(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  const stem = base.replace(/\.exe$/i, "");
  return stem === "" ? base : stem;
}

/** True when a path may be remembered and started as a program: absolute and, on Windows, an .exe (a .bat or .cmd would need a shell). */
export function isProgramPath(path: string, platform: NodeJS.Platform): boolean {
  if (typeof path !== "string" || path.length === 0 || path.length > 1024 || CONTROL.test(path)) return false;
  if (platform === "win32") return win32.isAbsolute(path) && !/^[\\/]{2}[.?][\\/]/.test(path) && /\.exe$/i.test(path);
  return isAbsolute(path) && dirname(path) !== path;
}
