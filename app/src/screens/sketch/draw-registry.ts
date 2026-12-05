// The registry of the sketch tools that are not built in: every module in draw/ (the drawing tools and the dimension tool), in modify/
// (the tools that change what is there: trim, fillet, offset, move ...) and in constraints/ (the constraint tools, group "constraints") that
// default-exports a DrawToolModule, collected when the program (or a test) loads this file. The folders hold only tool modules, so a new tool
// is found by being put there. The ToolId type and the keys come from the modules, not from a list kept here.
import type { DrawToolId, DrawToolModule } from "./tool.ts";

/**
 * The registry for a list of modules, in toolbar order (lower `order` first, ties by id). A tool id or a key used twice, or a key
 * that is not one letter or digit, is a mistake in the code: it throws at load, naming both tools.
 */
export function buildDrawRegistry(modules: readonly DrawToolModule[]): readonly DrawToolModule[] {
  const sorted = [...modules].sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ids = new Set<string>();
  const keys = new Map<string, string>();
  for (const m of sorted) {
    if (typeof m.repeatable !== "boolean") throw new Error(`The sketch tool "${m.id}" does not say whether it is repeatable (repeatable: true or false).`);
    if (ids.has(m.id)) throw new Error(`The sketch tool "${m.id}" is registered twice.`);
    ids.add(m.id);
    if (m.key === undefined) continue;
    if (!/^[A-Z0-9]$/.test(m.key)) throw new Error(`The key of the sketch tool "${m.id}" must be one upper-case letter or digit, got "${m.key}".`);
    const other = keys.get(m.key);
    if (other !== undefined) throw new Error(`The sketch tools "${other}" and "${m.id}" both use the key ${m.key}.`);
    keys.set(m.key, m.id);
  }
  return sorted;
}

const found = import.meta.glob<DrawToolModule>("./draw/*.ts", { eager: true, import: "default" });
const foundModify = import.meta.glob<DrawToolModule>("./modify/*.ts", { eager: true, import: "default" });
const foundConstraints = import.meta.glob<DrawToolModule>("./constraints/*.ts", { eager: true, import: "default" });
// The projection tools ("Projizieren", "Schnittmenge").
const foundProject = import.meta.glob<DrawToolModule>("./project/tools/*.ts", { eager: true, import: "default" });

/** Every registered tool of the toolbar, in toolbar order. */
export const drawTools: readonly DrawToolModule[] = buildDrawRegistry(
  Object.entries({ ...found, ...foundModify, ...foundConstraints, ...foundProject }).map(([file, module]) => {
    if (typeof module?.id !== "string") throw new Error(`${file} does not default-export a sketch tool module.`);
    return module;
  }),
);

/** The module of a tool id, or undefined for an id no module registers (the built-in tools among them). */
export function drawToolOf(id: string): DrawToolModule | undefined {
  return drawTools.find((m) => m.id === id);
}

export type { DrawToolId };
