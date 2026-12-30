// How the HTML manual reaches the program window: the page asks for app://<host>/handbuch/<language>/<file>, and the main process answers from the
// manual folder (manual-path.ts) of that language. The manual is shown in a frame of the window, and the program's content policy lets a frame and a
// video load only from the window's own origin, so the manual has to be served from there and not from file://.
//
// Only the checks live here (pure functions, tested without Electron): which requests are manual requests, which file a request may name, and the content
// type of each kind of file. The reading and the answering stay in main.ts. The rules are strict on purpose:
//   - the language is one of the manual's languages, nothing else;
//   - the file is named relative to the manual folder: no "..", no absolute path, no drive letter, no backslash, no control characters;
//   - only the kinds of file the manual consists of are served (pages, styles, scripts, images, fonts, video), never anything else that might lie there.
import { extname, join, relative, sep } from "node:path";
import type { ManualLanguage } from "./manual-path.ts";

/** The part of the address every manual file starts with. */
export const MANUAL_PREFIX = "/handbuch/";

/** The kinds of file the manual folder holds, with their content type. Everything else is refused. */
export const MANUAL_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
};

const LANGUAGES: readonly ManualLanguage[] = ["de", "en"];

// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f\\:]/;

export interface ManualRequest {
  language: ManualLanguage;
  /** The file inside the manual folder, with forward slashes ("index.html", "clips/line.webm"). */
  file: string;
}

/**
 * The manual request an address path (already decoded) stands for, or null when it is no manual request or names something it must not.
 * "/handbuch/de/" and "/handbuch/de" name the start page.
 */
export function parseManualRequest(pathname: string): ManualRequest | null {
  if (!pathname.startsWith(MANUAL_PREFIX)) return null;
  const rest = pathname.slice(MANUAL_PREFIX.length);
  if (FORBIDDEN.test(rest)) return null;
  const slash = rest.indexOf("/");
  const language = slash < 0 ? rest : rest.slice(0, slash);
  if (!(LANGUAGES as readonly string[]).includes(language)) return null;
  const tail = slash < 0 ? "" : rest.slice(slash + 1);
  const file = tail === "" ? "index.html" : tail;
  const parts = file.split("/");
  // No empty part (a double slash), no "." or ".." part, no part that begins or ends with a space or a dot (Windows ignores those at the end of a name).
  if (parts.some((part) => part === "" || part === "." || part === ".." || /^[\s.]|[\s.]$/.test(part))) return null;
  return { language: language as ManualLanguage, file };
}

/** The content type of a file the manual may serve, or null for any other kind of file. */
export function manualContentType(file: string): string | null {
  const type = MANUAL_CONTENT_TYPES[extname(file).toLowerCase()];
  return type ?? null;
}

/**
 * The full path of the file a request names inside the manual folder `dir`, or null when it is of a kind the manual does not serve or would lie outside
 * the folder. This is the lexical check; the caller also compares the real paths (symbolic links) before it reads.
 */
export function manualFilePath(dir: string, request: ManualRequest): string | null {
  if (manualContentType(request.file) === null) return null;
  const full = join(dir, ...request.file.split("/"));
  const inside = relative(dir, full);
  if (inside === "" || inside.startsWith("..") || inside.includes(`..${sep}`) || inside.split(sep).some((part) => part === "..")) return null;
  // On Windows "relative" answers an absolute path (another drive) when the folders have nothing in common.
  if (/^[a-zA-Z]:/.test(inside) || inside.startsWith(sep)) return null;
  return full;
}

/** Whether `real` (the real path of a file, links resolved) lies inside `realDir` (the real path of the folder). */
export function isInsideFolder(realDir: string, real: string): boolean {
  const inside = relative(realDir, real);
  return inside !== "" && !inside.startsWith("..") && !/^[a-zA-Z]:/.test(inside) && !inside.startsWith(sep);
}

/** The part of a file a "Range: bytes=…" header asks for (both ends included), or null for the whole file; "invalid" when the range cannot be served (answer 416). */
export function parseByteRange(header: string | null, size: number): { start: number; end: number } | "invalid" | null {
  if (header === null) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  // Several ranges and other units are answered with the whole file (allowed by the protocol).
  if (!match) return null;
  const [, from = "", to = ""] = match;
  if (from === "" && to === "") return null;
  if (from === "") {
    // "-N": the last N bytes.
    const last = Number(to);
    if (last === 0) return "invalid";
    return { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(from);
  const end = to === "" ? size - 1 : Math.min(Number(to), size - 1);
  if (start >= size || start > end) return "invalid";
  return { start, end };
}

/** The address (inside the manual folder) of the list of the clips of a language; there is no such file, the main process makes the list from the folder. */
export const CLIPS_INDEX = "clips/index.json";

/** The name of a clip file: the tool's id ("line", "patternRect", "sketch-fillet") and ".webm". */
export const CLIP_FILE = /^[A-Za-z0-9][A-Za-z0-9-]*\.webm$/;

/** The list of the clips as the program reads it: the names of the clip files without ".webm", sorted; other files are not clips. Always a list, also an empty one, so asking never fails. */
export function clipsIndexOf(fileNames: readonly string[]): string {
  return JSON.stringify(fileNames.filter((name) => CLIP_FILE.test(name)).map((name) => name.slice(0, -".webm".length)).sort());
}
