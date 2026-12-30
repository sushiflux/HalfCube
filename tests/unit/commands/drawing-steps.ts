// Runs a drawing command that has to be exactly one undo step, or one that has to be refused and leave the document alone. Test help only.
import { expect } from "vitest";
import type { CommandResult } from "../../../app/src/commands/registry.ts";
import type { DocumentStore } from "../../../app/src/document/store.ts";
import type { Drawing } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { okResult, undoDepth } from "./helpers.ts";

export interface Runs {
  readonly store: DocumentStore;
  readonly commands: { run(command: string, params: object): Promise<CommandResult> };
}

export const drawingIn = (s: Runs): Drawing => s.store.getSnapshot().drawings![0]!;

/** One undo step, a sound document, and undo and redo lead back and forth. */
export async function step<T = unknown>(s: Runs, command: string, params: object): Promise<T> {
  const before = s.store.getSnapshot(), depth = undoDepth(s.store);
  const answer = await s.commands.run(command, { id: drawingIn(s).id, ...params });
  const result = okResult<T>(answer);
  const after = s.store.getSnapshot();
  expect(documentProblems(after)).toEqual([]);
  expect(undoDepth(s.store)).toBe(depth + 1);
  s.store.undo();
  expect(s.store.getSnapshot()).toBe(before);
  s.store.redo();
  expect(s.store.getSnapshot()).toBe(after);
  return result;
}

/** What the refusal is called: its word, or the reason of a general one. */
export async function refusal(s: Runs, command: string, params: object): Promise<string> {
  const before = s.store.getSnapshot(), depth = undoDepth(s.store);
  const answer = await s.commands.run(command, { id: drawingIn(s).id, ...params });
  expect(s.store.getSnapshot()).toBe(before);
  expect(undoDepth(s.store)).toBe(depth);
  if (answer.ok) throw new Error(`${command} was not refused`);
  const { code, details } = answer.error, { reason, drawing } = (details ?? {}) as { reason?: string; drawing?: string };
  return drawing ?? (reason === undefined || reason === "drawing" ? code : reason);
}
