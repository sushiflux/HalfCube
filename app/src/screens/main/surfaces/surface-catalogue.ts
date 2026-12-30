// The surfaces a user chooses from, as tiles in sections: what the project uses, then the shipped surfaces and the plain looks of the library, sorted by kind. The
// search and the filter narrow them. Pure and testable; the tiles are drawn by SurfaceTiles.tsx.
import { appearancesOf, appearanceUsage, findAppearance, materialsOf } from "../../../document/materials.ts";
import type { Appearance, HalfCubeDocument } from "../../../document/types.ts";
import { libraryName } from "../../../i18n/core.ts";
import type { Language } from "../../../i18n/registry.ts";
import { ballOf, glassInUse, lookOf, type BallLook } from "../../../materials/appearance.ts";
import { isPlainGlow } from "../../../materials/glow.ts";
import { ownAppearancesOf } from "../../../materials/own-look.ts";
import { SHIPPED_SURFACE_PREFIX, shippedSurface, shippedSurfaces, shippedText } from "../../../materials/shipped-surfaces.ts";
import type { MaterialLibrary } from "../../../materials/types.ts";
import { documentValue, libraryValue, NO_APPEARANCE } from "../appearance-model.ts";

const SURFACE_VALUE = "surface:";
/** The value of a shipped surface in the list, beside "none", "doc:<id>" and "lib:<key>" (appearance-model.ts). */
export const surfaceValue = (key: string): string => `${SURFACE_VALUE}${key}`;
export const surfaceKeyOf = (value: string): string | null => (value.startsWith(SURFACE_VALUE) ? value.slice(SURFACE_VALUE.length) : null);

/** What the ball of a tile is: a picture of the program, the user's own picture laid on a ball, or a ball of plain values (null: the empty ring). */
export type TileBall = { from: "file"; file: string } | { from: "picture"; checksum: string; look: BallLook } | { from: "look"; look: BallLook | null };

export interface SurfaceTileEntry {
  readonly value: string;
  readonly name: string;
  readonly ball: TileBall;
  /** The id of a surface of the project that nothing uses. */
  readonly unused?: string;
}

export interface SurfaceSection {
  /** "project" or the key of a kind. */
  readonly id: string;
  /** Null: the section of the project, whose name is a text of the interface. */
  readonly name: string | null;
  readonly tiles: readonly SurfaceTileEntry[];
}

/** The kind a plain look of the library is listed under. */
const PLAIN_KIND: Readonly<Record<string, string>> = { aluminium: "metal", stainless: "metal", steel: "metal", copper: "metal", brass: "metal", titanium: "metal", zinc: "metal", beech: "wood" };
export const kindOfPlain = (key: string): string => PLAIN_KIND[key] ?? "other";

export const surfaceKinds = (language: Language): { value: string; label: string }[] => shippedSurfaces().groups.map((g) => ({ value: g.key, label: shippedText(g.name, language) }));

const shippedKeyOf = (a: Pick<Appearance, "libraryId">): string | null => (a.libraryId?.startsWith(SHIPPED_SURFACE_PREFIX) ? a.libraryId.slice(SHIPPED_SURFACE_PREFIX.length) : null);

function ballOfAppearance(a: Appearance, glass: ReturnType<typeof glassInUse>): TileBall {
  const shippedKey = shippedKeyOf(a), shipped = shippedKey === null ? undefined : shippedSurface(shippedKey);
  if (shipped) return { from: "file", file: shipped.ball };
  const look = ballOf(lookOf(a), glass.get(a.id));
  return a.texture?.color ? { from: "picture", checksum: a.texture.color.checksum, look } : { from: "look", look };
}

const usedNowhere = (doc: Pick<HalfCubeDocument, "materials" | "components">, own: ReadonlySet<string>, { id }: Appearance): boolean =>
  own.has(id) && appearanceUsage(doc, id) === 0 && !materialsOf(doc).some((m) => m.appearance === id);

export interface CatalogueQuery {
  readonly query: string;
  /** Key of a kind; "": all. */
  readonly kind: string;
  readonly language: Language;
  /** The name of the tile that takes the own surface away. */
  readonly noneName: string;
}

/** The sections with something in them. The one of the project is always there without a search or a filter: "Own picture…" stands in it. */
export function surfaceSections(doc: Pick<HalfCubeDocument, "materials" | "appearances" | "components">, library: MaterialLibrary, { query, kind, language, noneName }: CatalogueQuery): SurfaceSection[] {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const fits = (...texts: string[]): boolean => {
    const all = texts.join(" ").toLocaleLowerCase();
    return words.every((w) => all.includes(w));
  };
  const sections: SurfaceSection[] = [];
  if (kind === "") {
    const glass = glassInUse(doc), own = new Set(ownAppearancesOf(doc).map((a) => a.id));
    const tiles = [
      ...(fits(noneName) ? [{ value: NO_APPEARANCE, name: noneName, ball: { from: "look", look: null } as const }] : []),
      ...appearancesOf(doc).filter((a) => !isPlainGlow(a) && fits(a.name)).map((a) => ({ value: documentValue(a.id), name: a.name, ball: ballOfAppearance(a, glass), ...(usedNowhere(doc, own, a) ? { unused: a.id } : {}) })),
    ];
    if (tiles.length > 0 || words.length === 0) sections.push({ id: "project", name: null, tiles });
  }
  const list = shippedSurfaces();
  for (const group of list.groups) {
    if (kind !== "" && kind !== group.key) continue;
    const name = shippedText(group.name, language);
    const tiles: SurfaceTileEntry[] = [
      ...list.surfaces
        .filter((s) => s.group === group.key && fits(shippedText(s.name, language), shippedText(s.search, language), name))
        .map((s) => ({ value: surfaceValue(s.key), name: shippedText(s.name, language), ball: { from: "file", file: s.ball } as const })),
      ...library.appearances
        .filter((a) => kindOfPlain(a.key) === group.key)
        .map((a) => ({ a, own: libraryName("appearances", a, language) }))
        .filter(({ own }) => fits(own, name))
        .map(({ a, own }) => ({ value: libraryValue(a.key), name: own, ball: { from: "look", look: ballOf(lookOf(a)) } as const })),
    ];
    if (tiles.length > 0) sections.push({ id: group.key, name, tiles });
  }
  return sections;
}

/** The values that stand for the same surface as `value`: a copy in the project is marked in its kind too. */
export function marksOf(doc: Pick<HalfCubeDocument, "appearances">, value: string): ReadonlySet<string> {
  const marks = new Set(value === "" ? [] : [value]);
  const a = value.startsWith("doc:") ? findAppearance(doc, value.slice(4)) : undefined;
  // What only carries a light is no surface of its own and has no tile: such a part has none.
  if (a && isPlainGlow(a)) return new Set([NO_APPEARANCE]);
  if (a?.libraryId !== undefined && a.source === "library") {
    const key = shippedKeyOf(a);
    marks.add(key === null ? libraryValue(a.libraryId) : surfaceValue(key));
  }
  return marks;
}
