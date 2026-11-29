// Shared pieces of the built-in commands: availability checks, mapping editor outcomes to command errors, and the ids a
// sketch edit added (what a command answers, so a caller can refer to the new elements in the next command).
import type { SketchData } from "../document/types.ts";
import { sketchFeature } from "../model/doc-edit.ts";
import type { EditOutcome } from "../model/editors.ts";
import { fail, type AvailabilityContext, type Unavailable } from "./registry.ts";

export const noOpenSketch: Unavailable = { reason: "no_open_sketch", message: "No sketch is open; open one with sketch.create or sketch.edit." };
export const sketchIsOpen: Unavailable = { reason: "sketch_open", message: "A sketch is open; finish it with sketch.finish first." };

export const needsOpenSketch = (ctx: AvailabilityContext): true | Unavailable => (ctx.workspace.sketch ? true : noOpenSketch);
export const needsNoOpenSketch = (ctx: AvailabilityContext): true | Unavailable => (ctx.workspace.sketch ? sketchIsOpen : true);

/** Answers a refused edit with its command error; does nothing for { ok: true }. */
export function expectOk(outcome: EditOutcome): void {
  if (outcome.ok) return;
  switch (outcome.reason) {
    case "rejected":
      return fail("refused", `The change was refused: ${outcome.problem.message}`, {
        problem: outcome.problem,
        conflicting: outcome.conflicting,
        redundant: outcome.redundant,
      });
    case "engine":
      return fail("engine", `The engine did not answer, nothing was changed: ${outcome.error.message}`, { error: outcome.error.message });
    case "invalid":
      return fail("invalid", outcome.message);
  }
}

/** An exception from an engine request (crash, restart, time limit) as a command error. */
export function engineFailure(e: unknown, what: string): never {
  const text = e instanceof Error ? e.message : String(e);
  return fail("engine", `${what}: ${text}`, { error: text });
}

export interface SketchIds {
  points: string[];
  lines: string[];
  circles: string[];
  constraints: string[];
}

const idsOf = (s: SketchData | undefined): SketchIds => ({
  points: s?.points.map((p) => p.id) ?? [],
  lines: s?.lines.map((l) => l.id) ?? [],
  circles: s?.circles.map((c) => c.id) ?? [],
  constraints: s?.constraints.map((c) => c.id) ?? [],
});

/** The ids that are in after but not in before, per kind, in document order. */
export function addedIds(before: SketchData | undefined, after: SketchData | undefined): SketchIds {
  const a = idsOf(before);
  const b = idsOf(after);
  const added = (was: string[], now: string[]) => {
    const old = new Set(was);
    return now.filter((id) => !old.has(id));
  };
  return { points: added(a.points, b.points), lines: added(a.lines, b.lines), circles: added(a.circles, b.circles), constraints: added(a.constraints, b.constraints) };
}

/** The data of the open sketch as the document holds it now. */
export function openSketchData(ctx: AvailabilityContext): SketchData | undefined {
  const editor = ctx.workspace.sketch;
  return editor ? sketchFeature(ctx.store.getSnapshot(), editor.sketchId)?.sketch : undefined;
}
