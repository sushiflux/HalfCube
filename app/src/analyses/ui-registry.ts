// The register of the analysis kinds' React side: every analyses/<kind>/ui.tsx that default-exports an AnalysisUi, collected like the descriptors
// (registry.ts), but kept apart from them so the commands and the tree can look a kind up without loading its components.
import type { AnalysisKind } from "./types.ts";
import type { AnalysisUi } from "./ui-types.ts";

const found = import.meta.glob<{ default?: unknown }>("./*/ui.tsx", { eager: true });

function isAnalysisUi(value: unknown): value is AnalysisUi {
  const u = value as Partial<AnalysisUi> | null | undefined;
  return typeof u === "object" && u !== null && typeof u.kind === "string" && typeof u.Target === "function" && typeof u.Settings === "function";
}

/** The UI modules for a list of modules, by kind. A kind used twice or a module without a UI is a mistake in the code: it throws, naming the kind or the file. */
export function buildAnalysisUiRegister(modules: readonly { file: string; ui: unknown }[]): ReadonlyMap<string, AnalysisUi> {
  const byKind = new Map<string, AnalysisUi>();
  for (const { file, ui } of modules) {
    if (!isAnalysisUi(ui)) throw new Error(`${file} does not default-export an analysis UI (made with defineAnalysisUi).`);
    if (byKind.has(ui.kind)) throw new Error(`The analysis kind "${ui.kind}" has two UI modules.`);
    byKind.set(ui.kind, ui);
  }
  return byKind;
}

let register: ReadonlyMap<string, AnalysisUi> | undefined;

/** The UI of a kind; undefined for a kind that is not built yet (its entries show their name and a note only). */
export function analysisUiOf(kind: AnalysisKind): AnalysisUi | undefined {
  register ??= buildAnalysisUiRegister(Object.entries(found).map(([file, module]) => ({ file, ui: module.default })));
  return register.get(kind);
}
