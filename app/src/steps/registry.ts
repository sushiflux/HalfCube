// The register of step kinds. Every timeline step has a kind (the protocol's `type`: "sketch", "extrude", ...), and everything the app
// needs to know about a kind that is not the kind's own business (which icon it has, what the tree and the timeline call it, whether it
// makes a body, which bodies it works on, where its commands are defined) is asked here instead of being decided by an `if (type ===
// "extrude")` in the shared code.
//
// A kind is one folder, steps/<kind>/, whose index.ts default-exports a descriptor made with defineStep. The folder is found by
// being there: this file collects steps/*/index.ts, so a new kind needs no change to a shared file. The UI side of a kind (the hook that
// runs its dialog) is a second, separate module of the same folder, steps/<kind>/ui.tsx, collected by ui-registry.ts: this file stays
// light enough for the document and tree code to import.
// The kind's texts are two more files, i18n/de/<kind>.ts and i18n/en/<kind>.ts (steps.<kind>.* in the catalogue, see i18n/core.ts).
//
// Code that runs outside the bundler (the end-to-end specs and the desktop process load some app modules directly in Node) must not
// import this file: import.meta.glob exists only under Vite and Vitest. The document layer (document/) therefore keeps its own rules for the
// step kinds it validates (see the note in steps/extrude/index.ts); tests/unit/steps/node-safe.test.ts guards the list of such modules.
import type { CommandRegistry } from "../commands/registry.ts";
import type { Feature, HalfCubeDocument, Quantity } from "../document/types.ts";
import type { SubStep, TimelineText } from "../screens/main/timeline-model.ts";
import type { StepToolbar } from "../screens/main/toolbar-types.ts";
import type { GlyphName } from "../ui/glyph-data.ts";

/** What the app knows about one kind of timeline step. Methods (not function-valued fields), so a descriptor of a narrower kind fits the register's list. */
export interface StepDescriptor<F extends Feature = Feature> {
  /** The protocol's type name of the step ("sketch", "extrude"); the folder is named after it. */
  readonly type: F["type"];
  /** The type guard of the kind: whether a feature of the document is a step of this kind. */
  is(feature: Feature): feature is F;
  /** The icon of the step in the browser tree and in the timeline. */
  readonly glyph: GlyphName;
  /** The icon of one step when it depends on how the step was made (a plane through three points has another symbol than an offset plane); absent: `glyph` for every step. */
  glyphOf?(feature: F): GlyphName;
  /** What the browser tree and the timeline call the step. */
  label(feature: F): string;
  /** Whether the step makes a body of its own (a new body that the document lists); a step that only changes bodies does not. */
  makesBody(feature: F): boolean;
  /**
   * The bodies the step works on without making them: the body whose face it starts from, the body it joins into. When the step fails, the
   * browser tree shows the failure at these bodies too. Not the body the step makes itself.
   */
  affectedBodies(feature: F): readonly string[];
  /**
   * The earlier steps of the document this step cannot exist without, as the engine's own list of needs (the sketch of a profile, the step
   * that makes a body it reads or changes, the step that named a face): the steps that go with it when it is deleted, and the ones
   * whose suppression suppresses it. Steps that only changed a body before do not count. Ids may name steps that are not in the timeline.
   */
  needs(feature: F, doc: Pick<HalfCubeDocument, "components">): readonly string[];
  /** The bodies whose shape the step changes (a join into a body), as opposed to the ones it only reads (the body whose face it extrudes). */
  changesBodies(feature: F): readonly string[];
  /** The start values of a new step of this kind; a length starts at 10 mm. */
  readonly defaults?: { readonly length?: Quantity };
  /**
   * Where the kind has its tool in the toolbar (tab, group, rank, whether it is one of the group's most used) and its words there. Without it the
   * kind has no tool of its own (the sketch is started by its own tool, which is no step command).
   */
  readonly toolbar?: StepToolbar;
  /** The inner steps the timeline lists under the step (only a sketch has them). */
  subSteps?(feature: F, text: TimelineText): SubStep[];
  /** Defines the kind's commands (the ids the command interface, shortcuts and tests call) on the command registry of a model. */
  defineCommands?(registry: CommandRegistry): void;
}

/** Makes the descriptor of a kind; the type parameter checks its methods against the kind's feature type. */
export function defineStep<F extends Feature>(descriptor: StepDescriptor<F>): StepDescriptor {
  return descriptor;
}

/**
 * What stands in for a step whose kind no folder registers (a document of a newer program, or a kind that was removed): shown plainly, with
 * a warning icon and its own name, touching no body. It never throws; the engine and the document check say what is wrong with such a step.
 */
export const unknownStep: StepDescriptor = {
  type: "unknown" as Feature["type"],
  is: (_feature: Feature): _feature is Feature => false,
  glyph: "warning",
  label: (feature) => {
    const { name, type } = feature as { name?: unknown; type?: unknown };
    return typeof name === "string" ? name : typeof type === "string" ? type : "";
  },
  makesBody: () => false,
  affectedBodies: () => [],
  needs: () => [],
  changesBodies: () => [],
};

const found = import.meta.glob<{ default?: unknown }>("./*/index.ts", { eager: true });

function isDescriptor(value: unknown): value is StepDescriptor {
  const d = value as Partial<StepDescriptor> | null | undefined;
  return typeof d === "object" && d !== null && typeof d.type === "string" && typeof d.is === "function" && typeof d.glyph === "string";
}

/**
 * The register for a list of modules, sorted by type so it does not depend on the order the files were found in. A type used twice is a
 * mistake in the code, not something to pick from: it throws, naming the type. A module without a descriptor throws, naming the file.
 */
export function buildStepRegister(modules: readonly { file: string; descriptor: unknown }[]): ReadonlyMap<string, StepDescriptor> {
  const byType = new Map<string, StepDescriptor>();
  const list = modules.map(({ file, descriptor }) => {
    if (!isDescriptor(descriptor)) throw new Error(`${file} does not default-export a step descriptor (made with defineStep).`);
    return descriptor;
  });
  for (const d of list.sort((x, y) => (x.type < y.type ? -1 : x.type > y.type ? 1 : 0))) {
    if (byType.has(d.type)) throw new Error(`The step kind "${d.type}" is registered twice.`);
    byType.set(d.type, d);
  }
  return byType;
}

// Collected on first use, not when this file loads: the modules of the folders import code that imports this file again, and a list built
// at load time would read their exports before they exist.
let register: ReadonlyMap<string, StepDescriptor> | undefined;

function stepRegister(): ReadonlyMap<string, StepDescriptor> {
  register ??= buildStepRegister(Object.entries(found).map(([file, module]) => ({ file, descriptor: module.default })));
  return register;
}

/** Every registered kind, sorted by type. */
export function allSteps(): readonly StepDescriptor[] {
  return [...stepRegister().values()];
}

/** The descriptor of a kind, or undefined for a type that no folder registers. */
export function descriptorOf(type: string): StepDescriptor | undefined {
  return stepRegister().get(type);
}

/** The descriptor of a kind; throws a clear error for a type that no folder registers (for code that cannot go on without it). */
export function requireStep(type: string): StepDescriptor {
  const d = descriptorOf(type);
  if (!d) throw new Error(`No step kind "${type}" is registered (known: ${[...stepRegister().keys()].join(", ") || "none"}).`);
  return d;
}

/** The descriptor of a feature's kind; unknownStep for a kind that no folder registers (never throws). */
export function stepFor(feature: Pick<Feature, "type">): StepDescriptor {
  return descriptorOf(feature.type) ?? unknownStep;
}

/** The icon of a step of the document: the kind's symbol for the way the step was made, else the kind's icon. */
export function glyphOfStep(feature: Feature): GlyphName {
  const kind = stepFor(feature);
  return kind.glyphOf?.(feature) ?? kind.glyph;
}

/** The ids of the steps (in the order of the timeline) of a document that touch a body: they work on it without making it. */
export function stepsAffectingBody(doc: Pick<HalfCubeDocument, "timeline">, bodyId: string, exceptStep: string): string[] {
  return doc.timeline.filter((f) => f.id !== exceptStep && stepFor(f).affectedBodies(f).includes(bodyId)).map((f) => f.id);
}
