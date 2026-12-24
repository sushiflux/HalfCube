// Where the file of a linked part is, as text only: nothing here touches a drive.
//
// Two directions. nearPlace() turns what a project says (a folder and a file name, from a file that may come from anybody) into a path, and refuses everything that
// could lead out of the surroundings of the project. folderFor() turns a known path into what may be written into the project.
//
// Paths are taken apart by the rules below, not by node:path: path.win32.isAbsolute("C:x.hcube") says false while resolve() lands in the current folder of the drive.
// A path that is not plainly "drive or share, then names" is none here.
import { fileNameFault, folderFault } from "../../../app/src/document/links.ts";
import { PROJECT_FILE_EXTENSION } from "../../../app/src/files/types.ts";

export type PathRules = "win32" | "posix";

/** A full path taken apart. */
export interface Place {
  /** What the names hang on: "C:\", "\\server\share\" or "/". */
  root: string;
  /** The letter of the drive in upper case; null for a share and outside Windows. */
  letter: string | null;
  /** A path of a server (\\server\share). A letter can stand for one too, which only the system knows. */
  share: boolean;
  /** The folders and, last, the file. */
  names: string[];
  rules: PathRules;
}

export const hostRules: PathRules = process.platform === "win32" ? "win32" : "posix";

const DRIVE = /^([A-Za-z]):\\/;
// Not "\\?\" and "\\.\": those switch the checks of Windows off or name a device.
const SHARE = /^\\\\([^\\/:*?"<>|]+)\\([^\\/:*?"<>|]+)\\/;

/** The parts of a full path of a file, or null when it is not plainly one. */
export function placeOf(path: string, rules: PathRules = hostRules): Place | null {
  if (path.includes("\u0000")) return null;
  if (rules === "posix") return path.startsWith("/") ? withNames({ root: "/", letter: null, share: false, rules }, path.slice(1).split("/")) : null;
  const text = path.replaceAll("/", "\\");
  const drive = DRIVE.exec(text);
  if (drive) return withNames({ root: `${drive[1]!.toUpperCase()}:\\`, letter: drive[1]!.toUpperCase(), share: false, rules }, text.slice(3).split("\\"));
  const share = SHARE.exec(text);
  if (!share || share[1] === ".") return null;
  return withNames({ root: share[0], letter: null, share: true, rules }, text.slice(share[0].length).split("\\"));
}

function withNames(place: Omit<Place, "names">, names: string[]): Place | null {
  const bad = names.some((n) => n === "" || n === "." || n === ".." || (place.rules === "win32" && n.includes(":")));
  return bad ? null : { ...place, names };
}

/** The path of the first `count` names of a place; without a count of all. */
export const pathOf = (place: Place, count = place.names.length): string => place.root + place.names.slice(0, count).join(place.rules === "win32" ? "\\" : "/");

/** Text for comparing names: Windows makes no difference between upper and lower case, and one letter can be written in two ways. */
const plain = (text: string, rules: PathRules): string => (rules === "win32" ? text.normalize("NFC").toLowerCase() : text.normalize("NFC"));

export const sameName = (a: string, b: string, rules: PathRules = hostRules): boolean => plain(a, rules) === plain(b, rules);

export const samePlace = (a: Place, b: Place): boolean => sameName(pathOf(a), pathOf(b), a.rules);

/** Whether the place lies in the folder. */
export function liesIn(place: Place, folder: Place): boolean {
  return sameName(place.root, folder.root, place.rules) && place.names.length > folder.names.length && folder.names.every((n, i) => sameName(n, place.names[i]!, place.rules));
}

/**
 * The folder all places lie in that a project can name (nearPlace): two folders up from its own. A project that was opened from a place of that kind has no such folder of
 * its own, or step by step every folder of the drive could be reached.
 */
export const surroundings = (project: Place): Place => ({ ...project, names: project.names.slice(0, -1).slice(0, -2) });

/** The folder at this path, also the root of a drive; null when it is not plainly one. */
export function folderAt(path: string, rules: PathRules = hostRules): Place | null {
  const inIt = placeOf(/[\\/]$/.test(path) ? `${path}x` : `${path}/x`, rules);
  return inIt && { ...inIt, names: inIt.names.slice(0, -1) };
}

/** The console devices, which the common rule for file names does not list. */
const CONSOLE = /^CON(?:IN|OUT)\$ *(?:\.|$)/i;

/** Whether a link may name this file at all: one plain name, and that of a project file. */
export const isSourceName = (file: string): boolean => fileNameFault(file) === null && !CONSOLE.test(file) && file.toLowerCase().endsWith(PROJECT_FILE_EXTENSION);

/**
 * The place a project names for the file of a linked part: at most two folders up from the project, then only down, on the same drive or share. Null when the text is
 * not that, or when it would lead above the root.
 */
export function nearPlace(project: Place, link: { file: string; folder?: string }): Place | null {
  if (!isSourceName(link.file)) return null;
  const steps = link.folder === undefined ? [] : link.folder.split("/");
  if (link.folder !== undefined && (folderFault(link.folder) !== null || steps.some((s) => CONSOLE.test(s)))) return null;
  const up = steps.filter((s) => s === "..").length;
  const folders = project.names.slice(0, -1);
  if (up > folders.length) return null;
  return { ...project, names: [...folders.slice(0, folders.length - up), ...steps.slice(up), link.file] };
}

// ------------------------------------------------------------------------------------------------ what may be written

/** The names that must not get into a project that is passed on. */
export interface Privacy {
  user: string;
  host: string;
  /** The user's own folder, or null when it is not known. */
  home: string | null;
}

export type FolderText = { kind: "folder"; folder: string } | { kind: "same" } | { kind: "nameOnly"; why: "elsewhere" | "tooFar" | "private" };

/** The short form Windows makes of a long name (ANNAMU~1): it can hide a name from the comparison. */
const SHORT_FORM = /^[^.]{1,8}~\d/;

/**
 * What a project may say about the folder of a source. Only a way that stays within a folder both have in common is written, and only when that folder says nothing
 * about the computer: not the drive or the share itself, not the user's own folder or one above it. No name of the way may hold the name of the user or the computer.
 * Longer names count wherever they stand in a word (Annas Teile), those of one or two letters only as a word of their own.
 */
export function folderFor(project: Place, source: Place, privacy: Privacy): FolderText {
  const { rules } = project;
  if (!sameName(project.root, source.root, rules)) return { kind: "nameOnly", why: "elsewhere" };
  const from = project.names.slice(0, -1);
  const to = source.names.slice(0, -1);
  let common = 0;
  while (common < from.length && common < to.length && sameName(from[common]!, to[common]!, rules)) common++;
  if (common === from.length && common === to.length) return { kind: "same" };
  if (common === 0) return { kind: "nameOnly", why: "elsewhere" };
  const home = privacy.home === null ? null : placeOf(privacy.home, rules);
  const holdsHome = home !== null && sameName(home.root, project.root, rules) && common <= home.names.length && from.slice(0, common).every((n, i) => sameName(n, home.names[i]!, rules));
  if (holdsHome) return { kind: "nameOnly", why: "private" };
  const up = from.length - common;
  const down = to.slice(common);
  const secrets = [privacy.user, privacy.host, home?.names.at(-1) ?? ""];
  if (down.some((name) => SHORT_FORM.test(name) || secrets.some((s) => holds(name, s)))) return { kind: "nameOnly", why: "private" };
  const folder = [...Array.from({ length: up }, () => ".."), ...down].join("/");
  // Also names Linux allows and Windows does not: the project has to be readable everywhere.
  return folderFault(folder) !== null || down.some((name) => CONSOLE.test(name)) ? { kind: "nameOnly", why: "tooFar" } : { kind: "folder", folder };
}

function holds(name: string, secret: string): boolean {
  const word = secret.normalize("NFC").toLowerCase().trim();
  if (word === "") return false;
  const text = name.normalize("NFC").toLowerCase();
  if (text === word) return true;
  return word.length > 2 ? text.includes(word) : text.split(/[^\p{L}\p{N}]+/u).includes(word);
}
