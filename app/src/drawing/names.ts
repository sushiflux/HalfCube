// The name a cut-out has on a drawing: that of the step that cut it, or of its sketch, when the user gave it one. Names the program hands out itself ("Extrusion3",
// "Skizze2") say nothing to whoever makes the part and are never written. Pure functions.
import type { Feature } from "../document/types.ts";

/** An opening as the engine names it: the face it lies in and the edges around it. */
export interface NamedOpening {
  readonly face: string;
  readonly edges: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The keys of the catalogue under `steps.<kind>` that hold the pattern of a new step's name. */
const NAME_KEY = /^(stepName|defaultName|name[A-Z]\w*)$/;

/**
 * The patterns of the automatic names of steps ("Extrusion{n}") in the given catalogues. A document may have been worked on in any language, so the catalogues of
 * all of them belong here.
 */
export function stepNamePatterns(catalogues: readonly unknown[]): string[] {
  const found = new Set<string>();
  const take = (value: unknown) => {
    // A pattern of a bare number would call every number automatic.
    if (typeof value === "string" && value.includes("{n}") && value.replace("{n}", "").trim() !== "") found.add(value);
  };
  for (const catalogue of catalogues) {
    if (!isRecord(catalogue)) continue;
    const model = catalogue["model"];
    const names = isRecord(model) ? model["names"] : undefined;
    if (isRecord(names)) {
      take(names["sketch"]);
      take(names["extrude"]);
    }
    const steps = catalogue["steps"];
    if (!isRecord(steps)) continue;
    for (const kind of Object.values(steps)) {
      if (!isRecord(kind)) continue;
      for (const [key, value] of Object.entries(kind)) if (NAME_KEY.test(key)) take(value);
    }
  }
  return [...found];
}

const literal = (text: string): string => text.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a name is one the program gives: the pattern with any number, also with the further number a copy gets, or the id of the step. */
export function automaticName(patterns: readonly string[]): (name: string, id: string) => boolean {
  const forms = patterns.map((pattern) => {
    const [before = "", after = ""] = pattern.split("{n}");
    // The numbers are asked for once where nothing stands between them: twice in a row, a long row of digits would be split in every possible way.
    const end = literal(after);
    return new RegExp(`^${literal(before)}[\\s\\d]*${end && `${end}[\\s\\d]*`}$`, "iu");
  });
  return (name, id) => {
    const given = name.trim();
    return given === "" || given === id || /^f\d+$/i.test(given) || forms.some((form) => form.test(given));
  };
}

const cuts = (f: Feature): boolean => f.type === "hole" || ("operation" in f && f.operation === "cut");

/** The ids of the sketches a step takes its profiles from. */
function sketchesOf(f: Feature): string[] {
  const refs: unknown[] = [];
  if ("profile" in f) refs.push(f.profile);
  if ("profiles" in f && Array.isArray(f.profiles)) refs.push(...(f.profiles as unknown[]));
  return [...new Set(refs.flatMap((r) => (isRecord(r) && typeof r["sketch"] === "string" ? [r["sketch"]] : [])))];
}

/** The ids that stand in the names of faces and edges ("f4:start:l210", "f5:edge:f2:end|f5:fillet:f4:lateral:p201"). */
const parts = (names: readonly string[]): Set<string> => new Set(names.flatMap((n) => n.split(/[:|]/)));

/**
 * The name to write at an opening, or undefined. It is found only where exactly one step that cuts made its edges: an opening that is part of the outline the body was
 * made from, or one that several cuts share, stays without a name.
 */
export function openingNamer(timeline: readonly Feature[], catalogues: readonly unknown[]): (opening: NamedOpening) => string | undefined {
  const automatic = automaticName(stepNamePatterns(catalogues));
  const steps = new Map(timeline.map((f) => [f.id, f]));
  const given = (f: Feature | undefined): string | undefined => (f && !automatic(f.name, f.id) ? f.name.trim() : undefined);
  return ({ face, edges }) => {
    // The steps that made the face the opening lies in are not those that cut it.
    const beneath = parts([face]);
    const makers = [...parts(edges)].flatMap((id) => {
      const step = steps.get(id);
      return step && !beneath.has(id) && cuts(step) ? [step] : [];
    });
    const [maker] = makers;
    if (!maker || makers.length > 1) return undefined;
    // The sketch of holes holds their points, often of many: its name is not the name of a hole.
    const sketches = maker.type === "hole" ? [] : sketchesOf(maker);
    return given(maker) ?? (sketches.length === 1 ? given(steps.get(sketches[0]!)) : undefined);
  };
}
