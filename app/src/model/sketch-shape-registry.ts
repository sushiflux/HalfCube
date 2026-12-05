// The registry of sketch shapes: every module in sketch-shapes/ that default-exports a ShapeModule, collected when the program
// (or a test) loads this file. The folder holds only shape modules, so a new shape is found by being put there.
import type { Normalizer } from "./sketch-normalize.ts";
import type { RemovalHooks, RemovableKind } from "./sketch-removal.ts";
import type { ShapeId, ShapeModule } from "./sketch-shape.ts";

/**
 * The registry for a list of modules. A shape id used twice is a mistake in the code, not something to pick from: it throws at
 * load, naming the id. Sorted by id, so the registry does not depend on the order the files were found in.
 */
export function buildShapeRegistry(modules: readonly ShapeModule[]): ReadonlyMap<string, ShapeModule> {
  const byId = new Map<string, ShapeModule>();
  for (const m of [...modules].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    if (byId.has(m.id)) throw new Error(`The sketch shape "${m.id}" is registered twice.`);
    byId.set(m.id, m);
  }
  return byId;
}

/**
 * The removal hooks of a list of modules, merged: one hook per kind of element. Two modules that set a hook for the same kind are a mistake
 * in the code (which one should win?): it throws, naming the kind and both shapes.
 */
export function collectRemovalHooks(modules: readonly ShapeModule[]): RemovalHooks {
  const hooks: Partial<Record<RemovableKind, unknown>> = {};
  const owner = new Map<string, string>();
  for (const m of [...modules].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))) {
    for (const [kind, hook] of Object.entries(m.removal ?? {})) {
      if (owner.has(kind)) throw new Error(`The sketch shapes "${owner.get(kind)}" and "${m.id}" both set a removal hook for ${kind}.`);
      owner.set(kind, m.id);
      hooks[kind as RemovableKind] = hook;
    }
  }
  return hooks as RemovalHooks;
}

/** The normalisers of a list of modules, in the order of the modules' ids. */
export function collectNormalizers(modules: readonly ShapeModule[]): readonly Normalizer[] {
  return [...modules]
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
    .flatMap((m) => (m.normalize === undefined ? [] : Array.isArray(m.normalize) ? m.normalize : [m.normalize as Normalizer]));
}

const found = import.meta.glob<ShapeModule>("./sketch-shapes/*.ts", { eager: true, import: "default" });

const modules = Object.entries(found).map(([file, module]) => {
  if (typeof module?.id !== "string") throw new Error(`${file} does not default-export a sketch shape module.`);
  return module;
});
const registry = buildShapeRegistry(modules);

/** The removal hooks the shapes bring, one per kind of element (model/sketch-removal.ts). */
export const removalHooks: RemovalHooks = collectRemovalHooks(modules);

/** The normalisation rules the shapes bring (model/sketch-normalize.ts). */
export const shapeNormalizers: readonly Normalizer[] = collectNormalizers(modules);

/** The ids of all registered shapes. */
export const shapeIds: readonly ShapeId[] = [...registry.keys()] as ShapeId[];

/** The module of a shape, or undefined for an id that no module registers. */
export function shapeModule<K extends ShapeId>(id: K): ShapeModule<K> | undefined;
export function shapeModule(id: string): ShapeModule | undefined;
export function shapeModule(id: string): ShapeModule | undefined {
  return registry.get(id);
}
