// Takes out of an error text what must not leave the computer: folders, file names, the names the user gave things, addresses. Only technical text
// passes through here (headline, details, stack); what the user typed into the report stays as typed. When in doubt, more is removed than needed: the
// error code and the code position carry the useful part. Pure and without the app's translation, because the crash page uses it too; the names of the
// user and of the computer are replaced by the main process, which knows them (replaceNames, called in desktop/src/report/report-ipc.ts).
import { branding } from "../branding.ts";
import { cleanText } from "./wire.ts";

/** What stands in the place of something removed, with its angle brackets, in the language of the report. */
export interface ScrubWords {
  file: string;
  path: string;
  name: string;
  address: string;
}

export interface ScrubOptions {
  words: ScrubWords;
  /** Names of the open document: its title, bodies, steps, parameters. */
  names?: readonly string[];
  /** True for a text in quotation marks that the program itself writes (a button, a tool): it stays. */
  isOwnText?: (text: string) => boolean;
}

/** More than this is never looked at: the report takes far less. */
const MAX_INPUT = 20_000;

/** Files whose names say nothing about the user. */
const OWN_FILES: ReadonlySet<string> = new Set([
  "manifest.json",
  "document.json",
  "settings.sqlite",
  "licenses.chromium.html",
  `${branding.slug}.exe`,
  `${branding.slug}-engine.exe`,
  `${branding.slug}-sandbox.exe`,
  "update.exe",
]);

const EXTENSIONS =
  "hcube|3mf|stl|obj|mtl|step|stp|iges|igs|dxf|dwg|f3d|f3z|ipt|iam|sldprt|sldasm|brep|skp|fcstd|blend|3dm|sat|x_[tb]|ply|amf|glb|gltf|wrl|off|csv|tsv|json|sqlite|db|zip|7z|rar|txt|log|pdf|png|jpe?g|gif|bmp|tiff?|webp|avif|ico|svg|ttf|otf|woff2?|hdr|exr|gcode|exe|dll|lnk|html?|md|xml|ini|tmp|bak|lock|part|docx?|xlsx?";

// A file name may hold spaces, so it is taken back to the last sign that cannot belong to the sentence before it.
const FILE_NAME = new RegExp(`[^\\s:"“”„«»‹›<>|*?()\\[\\],;/\\\\'][^\\n:"“”„«»‹›<>|*?()\\[\\],;/\\\\]{0,180}?(?<=[^\\s.])\\.(?:${EXTENSIONS})(?![\\p{L}\\p{N}_]|\\.[\\p{L}\\p{N}])`, "giu");
/** Looking for a name costs up to 180 steps per character, so it happens only in lines with a known file ending. */
const HAS_FILE_ENDING = new RegExp(`\\.(?:${EXTENSIONS})(?![\\p{L}\\p{N}_])`, "iu");
// A single character before the dot ("a.stl").
const SHORT_FILE_NAME = new RegExp(`(?<![\\p{L}\\p{N}._-])[\\p{L}\\p{N}_-]\\.(?:${EXTENSIONS})(?![\\p{L}\\p{N}_]|\\.[\\p{L}\\p{N}])`, "giu");

// Where a path begins: a drive, a network share, file:, the home folder, a folder variable, or a rooted Unix path (with two strokes: a share).
const PATH_START = String.raw`(?:file:\/{2,3}|\\\\[?.]\\|(?<![\p{L}\p{N}])[A-Za-z]:[\\/]|\\\\(?=[^\s\\])|(?<![\p{L}\p{N}~])~[\\/]|%[A-Za-z_]+%[\\/]|\$(?:HOME|USER|\{HOME\})[\\/]|(?<=^|[\s("'\x60=,[])\/{1,2}(?=[^\s/]+\/))`;

// Code positions keep the file's base name: "at update (app://halfcube/assets/index-1a.js:10:20)" says where, not whose.
const CODE_POSITION = new RegExp(String.raw`(?:[a-z][a-z0-9+.-]*:\/\/|${PATH_START})[^\n"<>|*]*?[\\/]([\w.@+-]+\.[cm]?[jt]sx?)(?:\?[^\s:)]*)?((?::\d+){1,2})`, "gimu");
const QUOTED_PATH = new RegExp(String.raw`(["'\x60„“«»‹])${PATH_START}[^\n"“”«»›\x60]*?(["'\x60“”«»›])(?![\p{L}\p{N}])`, "gimu");
const BARE_PATH = new RegExp(String.raw`${PATH_START}[^\n"“”„«»<>|*?]*`, "gimu");
/** Folders without a root: "Max\\Teile\\x". */
const RELATIVE_PATH = /[^\s\\/:*?"“”„«»<>|()]+(?:\\[^\\/:*?"“”„«»<>|\n()]+)+/gu;

const WEB_ADDRESS = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'“”„«»<>)\]]+/giu;
const MAIL_ADDRESS = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
const IPV4 = /(?<![\w.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\w]|\.\d)/g;
const IPV6 = /(?<![\w:])(?:(?:[0-9a-f]{1,4}:){4,7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?)(?![\w:])/gi;
const ACCOUNT_ID = /\bS-1-\d+(?:-\d+){2,}\b/g;

const TYPOGRAPHIC_QUOTES = /([„“«‹])([^„“”«»‹›\n]{1,300})([“”»›])/gu;
const STRAIGHT_QUOTES = /"([^"\n]{1,300})"/g;
// An apostrophe inside a word opens nothing; "(reading 'x')" names a property of the code.
const SINGLE_QUOTES = /(?<=^|[\s([=:,])(?<!\((?:reading|setting) )'([^'\n]{1,300})'(?![\p{L}\p{N}])/gmu;

const PATH_END = new RegExp(`\\.(?:${EXTENSIONS})(?=$|[\\s,;:)\\]'\x60]|\\.(?:\\s|$))`, "gi");

/**
 * What of a path's end belongs to the sentence again: everything behind the last known file extension, else behind a colon or the signs at the very end. A folder may
 * be called "Dr. Max Muster, v1.2 - old (2)", so no other sign says that the name is over; the rest of the sentence goes with it then.
 */
function restAfterPath(path: string): string {
  const tail = path.slice(Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1);
  const last = [...tail.matchAll(PATH_END)].at(-1);
  if (last !== undefined) return tail.slice(last.index + last[0].length);
  return /:(?=\s|$).*$|[.,;)\]'\x60]+\s*$/s.exec(tail)?.[0] ?? "";
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Replaces whole words (or word groups), the longest first, without regard to case. An underscore ends a word, and an umlaut is found in both ways of writing it. */
export function replaceNames(text: string, names: readonly string[], by: string): string {
  const written = names.map((n) => n.trim()).filter((n) => n.length >= 2).flatMap((n) => [n, n.normalize("NFC"), n.normalize("NFD")]);
  const wanted = [...new Set(written)].sort((a, b) => b.length - a.length);
  let out = text;
  for (let i = 0; i < wanted.length; i += 200) {
    const group = wanted.slice(i, i + 200).map(escapeRegExp).join("|");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${group})(?![\\p{L}\\p{N}])`, "giu"), () => by);
  }
  return out;
}

/** Changes only the lines that can hold a match at all: the search for names and addresses is slow on long text without any. */
const inLines = (text: string, canMatch: (line: string) => boolean, change: (line: string) => string): string =>
  text.split("\n").map((line) => (canMatch(line) ? change(line) : line)).join("\n");

export function scrubText(raw: string, options: ScrubOptions): string {
  const { words, names = [], isOwnText = () => false } = options;
  const placeholders = new Set<string>(Object.values(words));
  const keepsFile = (match: string): boolean => OWN_FILES.has(match.toLowerCase()) || OWN_FILES.has((/\S+$/.exec(match)?.[0] ?? "").toLowerCase());
  const quoted = (inner: string): string => {
    const text = inner.trim();
    return placeholders.has(text) || keepsFile(text) || isOwnText(text) ? inner : words.name;
  };

  let text = cleanText(raw);
  // A cut in the middle of a name could leave half of it; the last, possibly broken line goes with the rest.
  if (text.length > MAX_INPUT) text = text.slice(0, Math.max(text.lastIndexOf("\n", MAX_INPUT), 0) || MAX_INPUT - 400);

  text = text.replace(CODE_POSITION, (_all, file: string, position: string) => `${file}${position}`);
  text = text.replace(QUOTED_PATH, (_all, open: string, close: string) => `${open}${words.path}${close}`);
  text = text.replace(BARE_PATH, (path) => `${words.path}${restAfterPath(path)}`);
  text = text.replace(WEB_ADDRESS, (address) => {
    const url = URL.canParse(address) ? new URL(address) : null;
    const isPublic = url !== null && /^https?:$/.test(url.protocol) && /\.[a-z]{2,}$/i.test(url.hostname);
    return isPublic ? `${url.protocol}//${url.hostname}` : words.address;
  });
  text = inLines(text, (line) => line.includes("@"), (line) => line.replace(MAIL_ADDRESS, () => words.address));
  text = inLines(text, (line) => line.includes("\\"), (line) => line.replace(RELATIVE_PATH, (path) => `${words.path}${restAfterPath(path)}`));
  text = inLines(text, (line) => HAS_FILE_ENDING.test(line), (line) => line.replace(FILE_NAME, (file) => (keepsFile(file) ? file : words.file)));
  text = text.replace(SHORT_FILE_NAME, () => words.file);
  text = text.replace(TYPOGRAPHIC_QUOTES, (_all, open: string, inner: string, close: string) => `${open}${quoted(inner)}${close}`);
  text = text.replace(STRAIGHT_QUOTES, (_all, inner: string) => `"${quoted(inner)}"`);
  text = text.replace(SINGLE_QUOTES, (_all, inner: string) => `'${quoted(inner)}'`);
  text = text.replace(ACCOUNT_ID, () => words.name).replace(IPV6, () => words.address).replace(IPV4, () => words.address);
  return replaceNames(text, names.filter((n) => !placeholders.has(`<${n}>`)), words.name);
}
