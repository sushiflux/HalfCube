// The material library the program ships: library.json read and checked once (library.ts is strict, so a wrong entry stops the program at its first use
// instead of reaching a document). The file is data; everything that uses the library goes through this one function.
import libraryFile from "./library.json" with { type: "json" };
import { parseMaterialLibrary } from "./library.ts";
import type { MaterialLibrary } from "./types.ts";

let loaded: MaterialLibrary | undefined;

/** The shipped library. Throws with every problem of the file when it is not valid (the test of the file makes sure it is). */
export function shippedLibrary(): MaterialLibrary {
  if (loaded) return loaded;
  const parsed = parseMaterialLibrary(libraryFile);
  if (!parsed.ok) throw new Error(`The material library (library.json) is not valid:\n${parsed.problems.join("\n")}`);
  loaded = parsed.library;
  return loaded;
}
