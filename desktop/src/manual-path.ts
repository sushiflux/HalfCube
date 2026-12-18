// Where the main process finds the offline HTML manual (built by scripts/docs-html/build.mjs). Pure functions of their inputs, so they
// are tested without Electron. No window, no IPC: whoever opens the manual later asks this module for the folder and the address.
//
// MANUAL LAYOUT IN THE INSTALLED PROGRAM (contract with the installer script, scripts/build-installer.ps1):
//   <install folder>\current\resources\handbuch\de\index.html   (+ manual.css, manual.js, anchors.json, assets\, fonts\, bilder\)
//   <install folder>\current\resources\handbuch\en\index.html
// Looked up at process.resourcesPath + "\handbuch\<language>" and never anywhere else when the program is packaged.
//
// IN DEVELOPMENT (program not packaged), in this order:
//   1. HALFCUBE_MANUAL_DIR (the folder that holds the language folders), for tests and for trying another build
//   2. _build\handbuch-html\<language> of the repository (npm run build:manual)
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { branding } from "../../app/src/branding.ts";

/** The languages the manual exists in. */
export type ManualLanguage = "de" | "en";

/** What a section id looks like ("s-7-12", or "s-7-12--slug" for an unnumbered sub-heading); the same rule as scripts/docs-html/anchors.mjs. */
export const MANUAL_ANCHOR_PATTERN = /^s-\d+(?:-\d+)*(?:--[a-z0-9]+(?:-[a-z0-9]+)*)?$/;

export interface ManualPathInput {
  packaged: boolean;
  /** process.resourcesPath of the running program. */
  resourcesPath: string;
  /** The repository root (two folders above the built main.cjs). Only used when not packaged. */
  repoRoot: string;
  env: Readonly<Record<string, string | undefined>>;
  /** Whether a file exists; injected so tests need no real files. */
  exists: (path: string) => boolean;
}

export type ManualPathResult = { ok: true; dir: string; indexFile: string; source: string } | { ok: false; message: string; details: string };

/** Whether `value` is a section id that may be put behind the "#" of the manual's address. */
export function isManualAnchor(value: unknown): value is string {
  return typeof value === "string" && value.length <= 200 && MANUAL_ANCHOR_PATTERN.test(value);
}

/** Folder and start page of the manual in `language`, or why there is none. */
export function resolveManualFolder(input: ManualPathInput & { language: ManualLanguage }): ManualPathResult {
  const { language } = input;
  const candidates: { dir: string; source: string }[] = [];
  if (input.packaged) {
    candidates.push({ dir: join(input.resourcesPath, "handbuch", language), source: "installed program" });
  } else {
    const override = input.env.HALFCUBE_MANUAL_DIR;
    if (override) candidates.push({ dir: join(resolve(override), language), source: "HALFCUBE_MANUAL_DIR" });
    else candidates.push({ dir: join(input.repoRoot, "_build", "handbuch-html", language), source: "development build" });
  }
  for (const c of candidates) {
    const indexFile = join(c.dir, "index.html");
    if (input.exists(indexFile)) return { ok: true, dir: c.dir, indexFile, source: c.source };
  }
  return {
    ok: false,
    message: input.packaged
      ? `The manual is missing from the installation (expected at ${candidates[0]?.dir}). Reinstall ${branding.name}.`
      : "The HTML manual was not built. Build it with: node scripts/docs-html/build.mjs",
    details: `Looked for: ${candidates.map((c) => join(c.dir, "index.html")).join("; ")}`,
  };
}

/**
 * The file address that opens the manual, at `anchor` when given and valid, in the colour mode `theme` when given (the page forces
 * light or dark with ?theme=). An anchor that is not a section id is left out, never passed on.
 */
export function manualUrl(indexFile: string, options: { anchor?: string; theme?: "light" | "dark" } = {}): string {
  const url = pathToFileURL(indexFile);
  if (options.theme === "light" || options.theme === "dark") url.searchParams.set("theme", options.theme);
  if (isManualAnchor(options.anchor)) url.hash = options.anchor;
  return url.href;
}

/** What the page sends to open the manual in the system browser. */
export interface OpenManualRequest {
  language: ManualLanguage;
  anchor: string | undefined;
  theme: "light" | "dark" | undefined;
}

/**
 * Checks what the page sent ("open the manual in the browser at this section"): the language must be one of the manual's, the anchor a section id,
 * the theme light or dark. Anything else is refused, never passed on. The address that is opened is built from the program's own manual file only.
 */
export function parseOpenManualRequest(raw: unknown): { ok: true; request: OpenManualRequest } | { ok: false; message: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, message: "The request to open the manual is not an object." };
  const { language, anchor, theme } = raw as Record<string, unknown>;
  if (language !== "de" && language !== "en") return { ok: false, message: "The manual exists in German (de) and English (en) only." };
  if (anchor !== undefined && !isManualAnchor(anchor)) return { ok: false, message: "The section of the manual is not a section id." };
  if (theme !== undefined && theme !== "light" && theme !== "dark") return { ok: false, message: "The theme must be light or dark." };
  return { ok: true, request: { language, anchor, theme } };
}
