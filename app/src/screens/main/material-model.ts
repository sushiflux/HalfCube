// What the dialog "Physisches Material" works on and says: which bodies and components the selection stands for, the list of materials it offers
// (the document's own or the library's, narrowed by the search), what the chosen material makes of the mass, and the words of the numbers. Pure and testable;
// the dialog itself is MaterialDialog.tsx.
import { allBodies, bodyIdsOfComponent } from "../../document/body-transparency.ts";
import { findMaterial, materialsOf } from "../../document/materials.ts";
import type { MaterialTargets } from "../../document/materials.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { MaterialChoice } from "../../materials/assign.ts";
import { libraryMaterial } from "../../materials/library.ts";
import { massInGrams } from "../../materials/physical.ts";
import type { MaterialLibrary } from "../../materials/types.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { bodiesOfRef } from "./transparency-model.ts";
import type { Language } from "../../i18n/registry.ts";
import { libraryName } from "../../i18n/core.ts";

/** Which list the dialog shows. */
export type MaterialSection = "document" | "library";

/** The value of the entry "no material" in the list. */
export const NO_MATERIAL = "none";

// ------------------------------------------------------------------------------------------------ the targets

/** What the dialog works on: single bodies and whole components (a component's value goes to every body of it, in every occurrence). */
export interface MaterialTargetSet {
  readonly targets: MaterialTargets & { readonly bodies: readonly string[]; readonly components: readonly string[] };
  /** Every body the targets stand for, each once, in the order of the document. */
  readonly bodyIds: readonly string[];
  /** The names of what is chosen, bodies first, then components. */
  readonly names: readonly string[];
}

/** What a row of the browser tree stands for (the part of a TreeRow this model reads). */
export interface TreeTarget {
  readonly kind: string;
  readonly bodyId?: string | undefined;
  readonly componentId?: string | undefined;
}

/**
 * The bodies and components the dialog is for: what is selected in the view (a body, a face, an edge or a corner of a body count as the body; a
 * component as itself); with nothing selected there, the row selected in the browser tree when it is a body or a component.
 */
export function targetsOf(doc: Pick<HalfCubeDocument, "components">, selection: readonly EntityRef[], tree: TreeTarget | null): MaterialTargetSet {
  const bodies: string[] = [];
  const components: string[] = [];
  const addBody = (id: string): void => {
    if (!bodies.includes(id)) bodies.push(id);
  };
  const addComponent = (id: string): void => {
    if (!components.includes(id)) components.push(id);
  };
  for (const ref of selection) {
    if (ref.kind === "component") {
      if (doc.components.some((c) => c.id === ref.componentId)) addComponent(ref.componentId);
    } else for (const id of bodiesOfRef(doc, ref)) addBody(id);
  }
  if (bodies.length === 0 && components.length === 0 && tree) {
    if (tree.kind === "body" && tree.bodyId && allBodies(doc).some((b) => b.id === tree.bodyId)) addBody(tree.bodyId);
    if (tree.kind === "component" && tree.componentId && doc.components.some((c) => c.id === tree.componentId)) addComponent(tree.componentId);
  }
  // A body of a chosen component is not listed twice.
  const inComponents = new Set(components.flatMap((id) => bodyIdsOfComponent(doc, id)));
  const own = bodies.filter((id) => !inComponents.has(id));
  const wanted = new Set([...own, ...inComponents]);
  const bodyIds = allBodies(doc)
    .map((b) => b.id)
    .filter((id) => wanted.has(id));
  const names = [
    ...own.map((id) => allBodies(doc).find((b) => b.id === id)?.name ?? id),
    ...components.map((id) => doc.components.find((c) => c.id === id)?.name ?? id),
  ];
  return { targets: { bodies: own, components }, bodyIds, names };
}

// ------------------------------------------------------------------------------------------------ what they are made of now

/** The material the bodies have now: one for all, several different ones, or none at all. A body without material counts as "none". */
export type CurrentMaterial = { kind: "none" } | { kind: "single"; id: string } | { kind: "mixed" };

export function currentMaterial(doc: Pick<HalfCubeDocument, "components">, bodyIds: readonly string[]): CurrentMaterial {
  const wanted = new Set(bodyIds);
  const values = allBodies(doc)
    .filter((b) => wanted.has(b.id))
    .map((b) => b.material ?? null);
  const distinct = [...new Set(values)];
  if (distinct.length === 0 || (distinct.length === 1 && distinct[0] === null)) return { kind: "none" };
  if (distinct.length === 1) return { kind: "single", id: distinct[0]! };
  return { kind: "mixed" };
}

// ------------------------------------------------------------------------------------------------ the list

/** The value an entry of the list has: "none", "doc:<id>" for a material of the document, "lib:<key>" for one of the library. */
export const documentValue = (id: string): string => `doc:${id}`;
export const libraryValue = (key: string): string => `lib:${key}`;

/** What a value of the list stands for; null for a value that is none of the three forms. */
export function choiceOf(value: string): MaterialChoice | null {
  if (value === NO_MATERIAL) return { from: "none" };
  if (value.startsWith("doc:") && value.length > 4) return { from: "document", id: value.slice(4) };
  if (value.startsWith("lib:") && value.length > 4) return { from: "library", key: value.slice(4) };
  return null;
}

/** One entry of the list as the dialog draws it. */
export interface MaterialOption {
  readonly value: string;
  /** The name, with the density behind it ("PLA · 1,24 g/cm³"). */
  readonly label: string;
}

/** The density as the list writes it: "1,24 g/cm³". */
export function densityText(density: number, decimalComma: boolean): string {
  const text = String(Number(density.toPrecision(6)));
  return `${decimalComma ? text.replace(".", ",") : text} g/cm³`;
}

/** True when the text names the entry: every word of the search is part of the name (any case), or of the other language's name for the library. */
export function matchesSearch(query: string, ...names: readonly string[]): boolean {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== "");
  const hay = names.join("\n").toLowerCase();
  return words.every((w) => hay.includes(w));
}

/** The entry for a value of the list; undefined for a value the document or the library does not know. */
export function optionOf(
  doc: Pick<HalfCubeDocument, "materials">,
  library: MaterialLibrary,
  value: string,
  lang: Language,
  decimalComma: boolean,
  noneLabel: string,
): MaterialOption | undefined {
  const choice = choiceOf(value);
  if (!choice) return undefined;
  if (choice.from === "none") return { value, label: noneLabel };
  if (choice.from === "document") {
    const m = findMaterial(doc, choice.id);
    return m ? { value, label: `${m.name} · ${densityText(m.density, decimalComma)}` } : undefined;
  }
  const e = libraryMaterial(library, choice.key);
  return e ? { value, label: `${libraryName("materials", e, lang)} · ${densityText(e.density, decimalComma)}` } : undefined;
}

/**
 * The entries of one list, narrowed by the search. `keep` is the entry that is chosen: it is in the list whatever the search says and whichever list
 * is shown (first, when it is not one of the matches), so the field never loses what the user picked. The document's list starts with "no material".
 */
export function materialOptions(
  doc: Pick<HalfCubeDocument, "materials">,
  library: MaterialLibrary,
  section: MaterialSection,
  query: string,
  lang: Language,
  decimalComma: boolean,
  noneLabel: string,
  keep: string,
): MaterialOption[] {
  const out: MaterialOption[] = [];
  const add = (value: string, ...names: string[]): void => {
    if (!matchesSearch(query, ...names) && value !== keep) return;
    const option = optionOf(doc, library, value, lang, decimalComma, noneLabel);
    if (option) out.push(option);
  };
  if (section === "document") {
    add(NO_MATERIAL, noneLabel);
    for (const m of materialsOf(doc)) add(documentValue(m.id), m.name);
  } else {
    for (const e of library.materials) add(libraryValue(e.key), e.name.de, e.name.en, libraryName("materials", e, lang), e.key);
  }
  if (keep !== "" && !out.some((o) => o.value === keep)) {
    const option = optionOf(doc, library, keep, lang, decimalComma, noneLabel);
    if (option) out.unshift(option);
  }
  return out;
}

/** The density of the entry in g/cm^3; undefined for "no material" and for a value the document or the library does not know. */
export function densityOfChoice(doc: Pick<HalfCubeDocument, "materials">, library: MaterialLibrary, value: string): number | undefined {
  const choice = choiceOf(value);
  if (!choice || choice.from === "none") return undefined;
  if (choice.from === "document") return findMaterial(doc, choice.id)?.density;
  return libraryMaterial(library, choice.key)?.density;
}

// ------------------------------------------------------------------------------------------------ the mass

/**
 * What the bodies would weigh made of a material with this density: the sum of their volumes (mm^3) times the density, in grams. null without a
 * density (no material) or when any body has no volume (a mesh that is not closed, a body the model has not built): a sum with a hole in it is no number.
 */
export function massOfBodies(volumes: readonly (number | undefined)[], density: number | undefined): number | null {
  if (volumes.length === 0 || density === undefined) return null;
  let grams = 0;
  for (const v of volumes) {
    const g = v === undefined ? null : massInGrams(v, density);
    if (g === null) return null;
    grams += g;
  }
  return grams;
}
