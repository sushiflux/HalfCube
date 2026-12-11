// The register of the analysis kinds (zebra, curvature map, curvature comb and those that follow): everything the menu, the browser tree, the commands
// and the loop over the entries ask about a kind is asked here instead of being decided by its name in the shared code.
//
// A kind is one folder, analyses/<kind>/:
//   rules.ts   what the document layer needs (defaults, targets, menu place); listed in the table analyses/rules.ts, which the compiler checks,
//   ready.ts   for a kind that is still being built: the switch that offers it (off: it is in no menu and no command adds it),
//   index.ts   default-exports the descriptor made with defineAnalysis; found by being there,
//   ui.tsx     default-exports its properties and legend made with defineAnalysisUi; found by ui-registry.ts.
// Its texts are two files, i18n/de/main/analysis-<kind>.ts and i18n/en/main/analysis-<kind>.ts (main.analysis.* in the catalogue).
//
// Code that runs outside the bundler must not import this file: import.meta.glob exists only under Vite and Vitest. The document layer asks the
// rules table instead (tests/unit/steps/node-safe.test.ts guards it).
import type { AnalysisDescriptor } from "./descriptor.ts";
import type { AnalysisKind } from "./types.ts";

const found = import.meta.glob<{ default?: unknown }>("./*/index.ts", { eager: true });

function isDescriptor(value: unknown): value is AnalysisDescriptor {
  const d = value as Partial<AnalysisDescriptor> | null | undefined;
  return typeof d === "object" && d !== null && typeof d.kind === "string" && typeof d.glyph === "string" && typeof d.plan === "function" && typeof d.build === "function";
}

/**
 * The register for a list of modules, by kind. A kind registered twice or a module without a descriptor is a mistake in the code, not something to
 * pick from: it throws, naming the kind or the file.
 */
export function buildAnalysisRegister(modules: readonly { file: string; descriptor: unknown }[]): ReadonlyMap<string, AnalysisDescriptor> {
  const byKind = new Map<string, AnalysisDescriptor>();
  for (const { file, descriptor } of modules) {
    if (!isDescriptor(descriptor)) throw new Error(`${file} does not default-export an analysis descriptor (made with defineAnalysis).`);
    if (byKind.has(descriptor.kind)) throw new Error(`The analysis kind "${descriptor.kind}" is registered twice.`);
    byKind.set(descriptor.kind, descriptor);
  }
  return byKind;
}

// Collected on first use, not when this file loads: the modules of the folders import code that imports this file again.
let register: ReadonlyMap<string, AnalysisDescriptor> | undefined;

function analysisRegister(): ReadonlyMap<string, AnalysisDescriptor> {
  register ??= buildAnalysisRegister(Object.entries(found).map(([file, module]) => ({ file, descriptor: module.default })));
  return register;
}

/** Every registered kind, offered or not. */
export const allAnalyses = (): readonly AnalysisDescriptor[] => [...analysisRegister().values()];

/** The descriptor of a kind; every kind of the protocol has one (tests/unit/analyses/registry.test.ts). */
export function analysisOf(kind: AnalysisKind): AnalysisDescriptor {
  const d = analysisRegister().get(kind);
  if (!d) throw new Error(`No analysis kind "${kind}" is registered (known: ${[...analysisRegister().keys()].join(", ") || "none"}).`);
  return d;
}
