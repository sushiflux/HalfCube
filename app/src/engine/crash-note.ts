// The crash note of the engine: when the engine dies of a hardware fault or an abort while model.sync builds a step or
// meshes a body, it writes one line to stderr just before it ends: the protocol's crashNotePrefix, the step id, then " (", what it was
// doing, ")". "halfcube-engine: crashed in step f2 (building it)" or "... (meshing body b3)". The native transport hands the end of the
// engine's stderr to the page as ExitInfo.diagnostics; this reads the step out of it. Pure text in, value out.
import { CRASH_NOTE_PREFIX } from "./generated/protocol.ts";
import type { CrashedStep } from "./transport.ts";

/** What the engine writes after the step id when it was meshing a body the step left (the body id follows). */
const MESHING = "meshing body ";

/**
 * The step the engine was working on when it ended, read from the last crash note in its diagnostic output; null when there is none.
 * The last note counts: a process writes its note as the last thing before it ends. The step id ends at the first space; a line that
 * names no step is no note.
 */
export function parseCrashNote(diagnostics: string | undefined): CrashedStep | null {
  if (!diagnostics) return null;
  const at = diagnostics.lastIndexOf(CRASH_NOTE_PREFIX);
  if (at < 0) return null;
  // Up to the end of the line (the engine ends it with a newline; a pipe on Windows may turn that into CR LF).
  const rest = diagnostics.slice(at + CRASH_NOTE_PREFIX.length).split(/\r?\n/, 1)[0] ?? "";
  const space = rest.indexOf(" ");
  const id = space < 0 ? rest : rest.slice(0, space);
  if (id === "") return null;
  const open = space < 0 ? "" : rest.slice(space).trim();
  // "(meshing body b3)"; a line the buffer cut short has no closing bracket, and the body id is then what is left of it.
  const what = open.startsWith("(") ? open.slice(1).replace(/\)\s*$/, "") : "";
  const body = what.startsWith(MESHING) ? what.slice(MESHING.length).trim() : "";
  return { id, body: body === "" ? null : body };
}
