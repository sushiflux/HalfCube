// Loads the two fonts the text tool draws its outlines from (Geist and Geist Mono, the variable WOFF2 files of the program) into
// fonts/outline.ts. The files are assets of the bundle: their URL is read with fetch (same origin, allowed by the page's content policy)
// and handed to fontkit as bytes, so nothing here needs Node's Buffer or file system.
//
// Loading starts when this file is first imported and is shared by everyone who asks (`loadTextFonts()` always answers with the same
// promise, a failure included, until `retryTextFonts()`). Outside a page (the unit tests, which register the fonts from disk themselves)
// nothing is fetched.
import geistUrl from "../assets/fonts/Geist-Variable.woff2?url";
import geistMonoUrl from "../assets/fonts/GeistMono-Variable.woff2?url";
import { registerFont, type TextFont } from "./outline.ts";

const FILES: Readonly<Record<TextFont, string>> = { Geist: geistUrl, "Geist Mono": geistMonoUrl };

export type FontLoadState = { state: "idle" } | { state: "loading" } | { state: "ready" } | { state: "failed"; message: string };

let current: FontLoadState = { state: "idle" };
let pending: Promise<void> | null = null;
const listeners = new Set<() => void>();

const set = (next: FontLoadState): void => {
  current = next;
  for (const l of [...listeners]) l();
};

export const textFontState = (): FontLoadState => current;

/** Tells `listener` whenever the state of the loading changes; returns the way to stop. */
export function onTextFontState(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function fetchFont(name: TextFont, url: string): Promise<void> {
  const answer = await fetch(url);
  if (!answer.ok) throw new Error(`The font file of ${name} could not be read (${url}: HTTP ${answer.status}).`);
  registerFont(name, new Uint8Array(await answer.arrayBuffer()));
}

/** Starts loading both fonts (once) and answers when they are in; rejects with the reason when one could not be read. */
export function loadTextFonts(): Promise<void> {
  if (pending) return pending;
  set({ state: "loading" });
  pending = Promise.all(Object.entries(FILES).map(([name, url]) => fetchFont(name as TextFont, url))).then(
    () => set({ state: "ready" }),
    (error: unknown) => {
      set({ state: "failed", message: error instanceof Error ? error.message : String(error) });
      throw error;
    },
  );
  // A failure is reported through the state; nobody has to catch the first promise for the program to go on.
  pending.catch(() => undefined);
  return pending;
}

/** After a failure: forgets it and starts again. */
export function retryTextFonts(): Promise<void> {
  if (current.state === "failed") pending = null;
  return loadTextFonts();
}

if (typeof document !== "undefined") void loadTextFonts().catch(() => undefined);
