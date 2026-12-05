// The register of the step kinds' UI modules: every steps/<kind>/ui.tsx that default-exports a StepUi, collected like the descriptors
// (registry.ts), but kept apart from them so the document and tree code can look a kind up without loading its React code.
import type { StepUi } from "./ui-types.ts";

const found = import.meta.glob<{ default?: unknown }>("./*/ui.tsx", { eager: true });

function isStepUi(value: unknown): value is StepUi {
  const u = value as Partial<StepUi> | null | undefined;
  return typeof u === "object" && u !== null && typeof u.type === "string" && typeof u.useCommand === "function";
}

/**
 * The UI modules for a list of modules, sorted by type so the hooks run in the same order every time. A type used twice or a module
 * without a StepUi is a mistake in the code: it throws, naming the type or the file.
 */
export function buildStepUiList(modules: readonly { file: string; ui: unknown }[]): readonly StepUi[] {
  const list = modules.map(({ file, ui }) => {
    if (!isStepUi(ui)) throw new Error(`${file} does not default-export a step UI (made with defineStepUi).`);
    return ui;
  });
  list.sort((x, y) => (x.type < y.type ? -1 : x.type > y.type ? 1 : 0));
  for (let i = 1; i < list.length; i += 1) {
    if (list[i]!.type === list[i - 1]!.type) throw new Error(`The step kind "${list[i]!.type}" has two UI modules.`);
  }
  return list;
}

let uiList: readonly StepUi[] | undefined;

/** The UI modules of all kinds that have one, sorted by type. Collected on first use. */
export function stepUis(): readonly StepUi[] {
  uiList ??= buildStepUiList(Object.entries(found).map(([file, module]) => ({ file, ui: module.default })));
  return uiList;
}
