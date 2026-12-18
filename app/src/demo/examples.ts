// The example parts of the demo. They are kept as readable documents with German names (examples/*.json) and become ordinary project files in German or
// English when one is opened. A chunk of its own, loaded with the first example.
import { currentVersion } from "../version.ts";
import type { HalfCubeDocument } from "../document/types.ts";
import { packPlain } from "../files/plain-pack.ts";
import bracket from "./examples/bracket.json" with { type: "json" };
import housing from "./examples/housing.json" with { type: "json" };
import shelf from "./examples/shelf.json" with { type: "json" };
import type { ExampleId } from "./files.ts";
import type { DemoLanguage } from "./texts.ts";

const DOCUMENTS: Readonly<Record<ExampleId, unknown>> = { bracket, housing, shelf };

/** Names that formulas use too: replaced as whole words in names and formulas. */
const PARAMETERS: Readonly<Record<string, string>> = {
  Laenge: "Length",
  Breite: "Width",
  Hoehe: "Height",
  Höhe: "Height",
  Wand: "Wall",
  Eckradius: "CornerRadius",
  DomRand: "PostInset",
  DomD: "PostD",
  Deckel: "Lid",
  Spalt: "Gap",
  Schlitz: "Slot",
  Rand: "Frame",
  Steg: "Divider",
  Fächer: "Compartments",
  Fachbreite: "CompartmentWidth",
};

/** Names and comments that are replaced as a whole. */
const TEXTS: Readonly<Record<string, string>> = {
  // bracket
  Winkel: "Bracket",
  Profil: "Profile",
  Extrusion1: "Extrude1",
  Bohrbild: "Hole pattern",
  Bohrung1: "Hole1",
  Bohrung2: "Hole2",
  Abrunden1: "Fillet1",
  Fase1: "Chamfer1",
  Stahl: "Steel",
  "Stahl verzinkt": "Galvanised steel",
  // housing
  Gehäuse: "Housing",
  Unterteil: "Base",
  Grundriss: "Outline",
  Ecken: "Corners",
  Schale: "Shell",
  Dom: "Post",
  Schraubendom: "Screw post",
  Dome: "Posts",
  Schraubenpunkte: "Screw points",
  "Kernlöcher M3": "Core holes M3",
  Schlitzreihe: "Row of slots",
  "Schlitze hinten": "Slots at the back",
  "Fase unten": "Chamfer at the bottom",
  Deckelecken: "Lid corners",
  Zentrierrand: "Locating rim",
  Randecken: "Rim corners",
  Deckelschrauben: "Lid screws",
  "Senkungen M3": "Countersinks M3",
  Lüftung: "Ventilation",
  Lüftungsloch: "Ventilation hole",
  Lochkranz: "Ring of holes",
  "Fase Deckel": "Lid chamfer",
  PETG: "PETG",
  Anthrazit: "Anthracite",
  Petrol: "Teal",
  "Außenlänge des Gehäuses": "Outer length of the housing",
  "Außenbreite des Gehäuses": "Outer width of the housing",
  "Höhe des Unterteils": "Height of the base",
  Wandstärke: "Wall thickness",
  "Außenradius der Ecken, folgt der Wandstärke": "Outer radius of the corners, follows the wall thickness",
  "Abstand der Schraubendome vom Außenrand": "Distance of the screw posts from the outer edge",
  "Durchmesser der Schraubendome": "Diameter of the screw posts",
  "Dicke des Deckels": "Thickness of the lid",
  "Abstand des Deckels über dem Unterteil (Explosionsdarstellung)": "Distance of the lid above the base (exploded view)",
  "Breite der Lüftungsschlitze": "Width of the ventilation slots",
  // shelf
  Regal: "Shelf",
  Ansicht: "Front view",
  Rahmen: "Body",
  "Breite des ganzen Regals: probiere 100, 200 und 300 mm": "Width of the whole shelf: try 100, 200 and 300 mm",
  "Höhe des ganzen Regals": "Height of the whole shelf",
  "Stärke des Rahmens um die Fächer": "Thickness of the frame around the compartments",
  "Dicke der Wand zwischen zwei Fächern": "Thickness of the wall between two compartments",
  "Anzahl der Fächer, folgt der Breite": "Number of compartments, follows the width",
  "Breite eines Fachs": "Width of one compartment",
};

const PARAMETER_WORD = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${Object.keys(PARAMETERS).join("|")})(?![\\p{L}\\p{N}_])`, "gu");
const inFormula = (text: string): string => text.replace(PARAMETER_WORD, (word) => PARAMETERS[word] ?? word);

function toEnglish(key: string, text: string): string {
  if (/expression/i.test(key)) return inFormula(text);
  if (key !== "name" && key !== "comment") return text;
  const whole = TEXTS[text] ?? PARAMETERS[text];
  if (whole === undefined) throw new Error(`app/src/demo/examples.ts: no English text for "${text}".`);
  return whole;
}

const translated = (value: unknown, key = ""): unknown => {
  if (typeof value === "string") return toEnglish(key, value);
  if (Array.isArray(value)) return value.map((v) => translated(v));
  if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, translated(v, k)]));
  return value;
};

export const exampleDocument = (id: ExampleId, language: DemoLanguage): HalfCubeDocument =>
  (language === "de" ? DOCUMENTS[id] : translated(DOCUMENTS[id])) as HalfCubeDocument;

/** The example as the bytes of a project file, so it takes the same way into the program as every file. */
export async function examplePacked(id: ExampleId, language: DemoLanguage): Promise<Uint8Array> {
  const bytes = await packPlain(exampleDocument(id, language), currentVersion().id);
  if (!bytes) throw new Error(`The example "${id}" is too large to be packed.`);
  return bytes;
}
