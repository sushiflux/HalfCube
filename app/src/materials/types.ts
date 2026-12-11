// The shape of the material library: the list of physical materials and of appearances the program ships, from which the user copies entries into
// a document. The document carries its own copy of the values (document/materials.ts), so it gives the same mass and look without the library.
// Every entry names where its value comes from.

/** Where a value of the library comes from. */
export interface LibrarySource {
  /** What was read (a data sheet, a standard, a handbook), as a title. */
  title: string;
  /** A public address of it. */
  url: string;
  /** The day it was read, YYYY-MM-DD. */
  accessed: string;
  /** What the reader should know (a secondary source, the test method, a conversion); may be empty. */
  note?: string;
}

/** A name in both interface languages. */
export interface LocalizedName {
  de: string;
  en: string;
}

/** The languages a name can be shown in. */
export type LibraryLanguage = keyof LocalizedName;

export interface LibraryMaterial {
  /** Unique, lowercase letters and digits ("pla", "al6061"). */
  key: string;
  name: LocalizedName;
  /** g/cm^3: above 0, at most MAX_MATERIAL_DENSITY. */
  density: number;
  /** Key of the library appearance a body of this material is drawn with when it has none of its own. */
  appearance?: string;
  source: LibrarySource;
}

export interface LibraryAppearance {
  key: string;
  name: LocalizedName;
  /** sRGB, #rrggbb. */
  baseColor: string;
  /** 0 to 1. */
  metalness: number;
  /** 0 to 1. */
  roughness: number;
  source: LibrarySource;
}

export interface MaterialLibrary {
  version: 1;
  materials: LibraryMaterial[];
  appearances: LibraryAppearance[];
}
