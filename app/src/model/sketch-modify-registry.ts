// The registry of the sketch modifications: every module in sketch-modify/ that default-exports a ModifyModule, collected when the program (or a
// test) loads this file. The folder holds only modification modules, so a new modification is found by being put there. Like sketch-shape-registry.ts.
import type { ModifyId, ModifyModule } from "./sketch-modify.ts";

/**
 * The registry for a list of modules. A module id used twice is a mistake in the code, not something to pick from: it throws at load, naming the
 * id. Sorted by id, so the registry does not depend on the order the files were found in.
 */
export function buildModifyRegistry(modules: readonly ModifyModule[]): ReadonlyMap<string, ModifyModule> {
  const byId = new Map<string, ModifyModule>();
  for (const m of [...modules].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    if (byId.has(m.id)) throw new Error(`The sketch modification "${String(m.id)}" is registered twice.`);
    byId.set(m.id, m);
  }
  return byId;
}

const found = import.meta.glob<ModifyModule>("./sketch-modify/*.ts", { eager: true, import: "default" });

const registry = buildModifyRegistry(
  Object.entries(found).map(([file, module]) => {
    if (typeof module?.id !== "string") throw new Error(`${file} does not default-export a sketch modification module.`);
    return module;
  }),
);

/** The ids of all registered modifications. */
export const modifyIds: readonly ModifyId[] = [...registry.keys()] as ModifyId[];

/** The module of a modification, or undefined for an id that no module registers. */
export function modifyModule<K extends ModifyId>(id: K): ModifyModule<K> | undefined;
export function modifyModule(id: string): ModifyModule | undefined;
export function modifyModule(id: string): ModifyModule | undefined {
  return registry.get(id);
}
