// Which appearances are glass or clear plastic. An appearance has no field for it: it follows from the values the document stores. Pure, tested in Node.
//
// Two ways lead to glass:
// - The appearance is (a copy of) a clear entry of the library. Such a body can be seen through by itself, whatever its own transparency is; the
//   transparency of the body makes it clearer still.
// - The surface is polished and not metallic. It is glass once the user makes the body see-through: polished matter that lets light through is glass or
//   clear plastic. A solid body with such a surface (a glossy plastic) stays what it is, and a matt surface made see-through keeps its plain look.
import type { Appearance } from "../document/types.ts";

/** What the clear matter is: it decides how a cut edge looks (glass dark and greenish, acrylic bright). */
export type GlassKind = "glass" | "acrylic";

/** The keys of the library appearances that are clear by themselves. */
export const CLEAR_LIBRARY: Readonly<Record<string, GlassKind>> = { glass: "glass", acrylic: "acrylic" };

/** A surface up to this roughness is polished. The library's plastics begin at 0.4, its glass has 0.15. */
export const POLISHED_ROUGHNESS = 0.2;
/** A surface above this metalness is a metal or painted with metal: nothing is seen through it. */
export const GLASS_METALNESS = 0.05;
/** Materials below this density (g/cm^3) are plastics (acrylic 1.19, polycarbonate 1.2, PVC 1.4), from it on glass (2.2 and more). */
export const GLASS_DENSITY = 1.8;

/** The opacity a clear library appearance has by itself (it is multiplied with the body's own). */
export const CLEAR_OPACITY = 0.12;

export interface GlassTraits {
  /** The surface is one of glass or clear plastic; it shows where the body can be seen through. */
  glass?: GlassKind;
  /** The library entry that makes it clear by itself; absent: only the transparency of the body does. */
  clear?: string;
}

/** The traits of an appearance (none for anything that is not glass). `density`: of the body's material, when it has one. */
export function glassTraits(a: Pick<Appearance, "metalness" | "roughness" | "libraryId">, density?: number): GlassTraits {
  if (a.metalness > GLASS_METALNESS) return {};
  const key = a.libraryId;
  const entry = key === undefined || !Object.hasOwn(CLEAR_LIBRARY, key) ? undefined : CLEAR_LIBRARY[key];
  if (key !== undefined && entry !== undefined) return { glass: entry, clear: key };
  if (a.roughness > POLISHED_ROUGHNESS) return {};
  return { glass: density !== undefined && density < GLASS_DENSITY ? "acrylic" : "glass" };
}
