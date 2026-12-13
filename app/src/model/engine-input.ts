// What the engine is sent of a document: the numbers, never the formulas. A value with a formula carries its text next to the value
// ({ value: 25, unit: "mm", expression: "d0 / 4" }); the application calculates and the engine reads only the number (the protocol
// says so for every `expression`). Taking the text out of what goes to the engine means a changed formula whose result is the same
// is the same work for the engine (its step cache is keyed by what it is sent), and an engine that predates the field still reads the
// document. The stored document, the file and everything the application shows keep the formulas.
//
// The other thing done on the way: the copies of every pattern are laid at their images again (layPatternCopies). A formula can change the
// numbers of a pattern (spacing, direction, angle) without the document's points moving, and the engine solves from the points it is sent.
import type { CommandInput } from "../engine/client.ts";
import type { HalfCubeDocument, SketchData } from "../document/types.ts";
import { layPatternCopies } from "./sketch-relations.ts";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The same data without the formula of any quantity (an object with a number `value` and a text `expression`). A parameter's own
 * text (its `value` is an object) stays: the engine has always read it. Unchanged parts keep their identity, so a document without
 * formulas comes back as the very same object and costs one walk.
 */
export function withoutFormulas<T>(data: T): T {
  if (Array.isArray(data)) {
    let changed = false;
    const out = data.map((item: unknown) => {
      const next = withoutFormulas(item);
      if (next !== item) changed = true;
      return next;
    });
    return (changed ? out : data) as T;
  }
  if (!isRecord(data)) return data;
  const dropping = typeof data["value"] === "number" && typeof data["expression"] === "string";
  let changed = dropping;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(data)) {
    if (dropping && key === "expression") continue;
    const next = withoutFormulas(item);
    if (next !== item) changed = true;
    out[key] = next;
  }
  return (changed ? out : data) as T;
}

/** The document with the copies of the patterns of its sketches laid at their images; the same object when nothing has to move. */
function withLaidPatterns(doc: HalfCubeDocument): HalfCubeDocument {
  let changed = false;
  const timeline = doc.timeline.map((f) => {
    if (f.type !== "sketch") return f;
    const sketch: SketchData = layPatternCopies(f.sketch);
    if (sketch === f.sketch) return f;
    changed = true;
    return { ...f, sketch };
  });
  return changed ? { ...doc, timeline } : doc;
}

/**
 * The command as the engine gets it: the commands that carry a document or a sketch without their formulas and with the copies of their
 * patterns where the patterns' numbers put them, the others as they are.
 */
export function forEngine<C extends CommandInput>(command: C): C {
  // model.maxValue builds steps of the document the shown answer was built for, and the engine finds the steps before in its cache by what
  // model.sync sent: it has to get the very same cleaned document, or no cache key matches and the search finds nothing cached.
  if (command.type === "model.sync" || command.type === "model.maxValue") return { ...command, document: withoutFormulas(withLaidPatterns(command.document)) };
  // sketch.curveOps describes the geometry of a sketch like sketch.solve does: the same numbers, the same copies of patterns.
  if (command.type === "sketch.solve" || command.type === "sketch.curveOps") return { ...command, sketch: withoutFormulas(layPatternCopies(command.sketch)) };
  return command;
}
