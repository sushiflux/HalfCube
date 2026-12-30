// The mass of what a sheet shows, for its title block: the volume of every shown body times the density of its material. It is never a part of the whole: while one
// body cannot be weighed there is no mass, and the bodies that stand in the way are named. Pure functions.
import type { HalfCubeDocument } from "../document/types.ts";
import { massText, summarizeMass, type MassFormat } from "../materials/physical.ts";
import type { ShownBody } from "./types.ts";

export interface SheetMass {
  /** Null: not every shown body can be weighed, or none is shown. */
  readonly grams: number | null;
  /** Names of shown bodies without a material, each once. */
  readonly withoutMaterial: readonly string[];
  /** Names of shown bodies without a volume: not built, or a mesh whose surface is not closed. */
  readonly withoutVolume: readonly string[];
}

/**
 * `shown`: the bodies the sheet shows, one entry for every place a body is shown in, so a part that occurs twice counts twice. `volumeOf`: the volume of a built body
 * in mm^3; undefined when it is not there.
 */
export function sheetMass(doc: Pick<HalfCubeDocument, "materials" | "components">, shown: readonly Pick<ShownBody, "body" | "name">[], volumeOf: (body: string) => number | undefined): SheetMass {
  const summary = summarizeMass(doc, shown.map((s) => ({ bodyId: s.body, volume: volumeOf(s.body) ?? 0 })));
  const names = (ids: readonly string[]): string[] => [...new Set(ids.map((id) => shown.find((s) => s.body === id)!.name))];
  return { grams: summary.grams, withoutMaterial: names(summary.withoutMaterial), withoutVolume: names(summary.withoutVolume) };
}

/** What the field of the title block says: the mass with its unit, or nothing at all. */
export const massFieldText = (mass: SheetMass, format: MassFormat): string => (mass.grams === null ? "" : massText(mass.grams, format));
