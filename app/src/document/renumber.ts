// Renumbering a whole document so that it can stand in another one: every id gets a mark (id-number.ts), and everything that names an id follows,
// also inside the topological names of faces, edges and corners, the keys of regions and the references of sketches to projected edges. The names of
// the parameters and the numbers of the dimensions change with the formulas that use them. A pure function; it knows nothing of the document the result
// goes to (files/insert-project.ts decides the mark and the names).
//
// Why a mark and not a higher number: the engine puts names in order, as texts and by prefix and number, and that order decides how the edge
// between two faces is called and in which direction it runs. The same letters after the kind letter of every id keep both orders exactly, so a renumbered
// document is built to the same geometry with the same names (but for the ids in them). Adding a number would not: f9 and f10 change places as f109 and f110.
//
// The walk follows the schema of the document, never the text: each text field has a role here (ROLES). A field the table does not know throws, and a
// test goes through the whole schema, so a new field of a step cannot be forgotten.
import { DOCUMENT_SCHEMA } from "./generated/document-schema.ts";
import { renameInText } from "./expression-bindings.ts";
import { markedId } from "./id-number.ts";
import { ROOT_COMPONENT } from "./components.ts";
import { nameKey } from "./expressions.ts";
import { parameterName } from "./parameter-names.ts";
import type { HalfCubeDocument } from "./types.ts";
import { alternativeOf, type Schema } from "./validate.ts";

/**
 * What a text field holds.
 * - id: the id of a thing of the document (or a fixed or projected reference of a sketch, which starts with @);
 * - component: the id of a component, where root stands for the top one;
 * - look: the id of a material or an appearance;
 * - name: a topological name or a region key, with ids inside;
 * - formula: the text of a formula;
 * - text: anything that names nothing in the document.
 */
export type FieldRole = "id" | "component" | "look" | "name" | "formula" | "text";

const fields = (role: FieldRole, names: string): [string, FieldRole][] => names.split(" ").map((name) => [name, role]);

/** The role of a field by its name, wherever it stands. */
const ROLES: ReadonlyMap<string, FieldRole> = new Map([
  ...fields("id", "id createdBy step steps body bodies objects target tools moreTargets sketch curve curves point rollbackBefore"),
  // The occurrences on the way to the part a side of a joint lies on, and the joint another one follows.
  ...fields("id", "path joint"),
  // What a move of an animation is about.
  ...fields("id", "part view"),
  // A lamp in a light group.
  ...fields("id", "lamp"),
  // The view of a sheet another one is placed beside.
  ...fields("id", "from"),
  // The row of the table of changes a mark on a sheet belongs to; in the title block the word is a text (fieldRole).
  ...fields("id", "revision"),
  // The elements of a sketch.
  ...fields("id", "p1 p2 center start end majorEnd minorEnd apex poles anchor direction refs members shapes sources copies"),
  ...fields("component", "component parent in"),
  ...fields("look", "material appearance"),
  ...fields("name", "face edge vertex region regions"),
  ...fields("formula", "expression count1Expression count2Expression sidesExpression"),
  // The link of a part to its file: "document" is the id of the project in that file, not of this one.
  ...fields("text", "document digest file folder"),
  ...fields("text", "documentId libraryId baseColor color colors checksum comment text standard norm size fit"),
  // What the user wrote on a drawing.
  ...fields("text", "before after notes letter datums code partner made"),
]);

/** The role of the text field `field` of the type `def`; undefined: the table does not know it. */
export function fieldRole(def: string, field: string): FieldRole | undefined {
  // What the user calls a thing; only things have one. A field "name" of anything else could be the name of a face.
  if (def === "DrawingTitle" || (def === "DrawingRevision" && field !== "id")) return "text"; // "material" and "edges" are words of the title block here
  if (field === "name") return NAMED.has(def) || /(Feature|Analysis)$/.test(def) ? "text" : undefined;
  return ROLES.get(field);
}
const NAMED: ReadonlySet<string> = new Set(["PhysicalMaterial", "Appearance", "SelectionSet", "TimelineGroup", "Body", "Component", "Occurrence", "Joint", "Animation", "Parameter", "NamedView", "SpotLamp", "BulbLamp", "PanelLamp", "StripLamp", "LightGroup", "Surroundings", "Drawing", "DrawingSheet", "DrawingPart"]);

const DEFS = (DOCUMENT_SCHEMA as unknown as { $defs: Record<string, Schema> }).$defs;

/** Every text field of the schema that is no choice of fixed words, as type and field, for the test that each has a role. */
export function textFieldsOfSchema(): { def: string; field: string }[] {
  const out: { def: string; field: string }[] = [];
  const visit = (s: Schema, def: string, field: string): void => {
    if (s.$ref) return;
    if (s.type === "string" && !s.enum && s.const === undefined) out.push({ def, field });
    if (s.items) visit(s.items, def, field);
    if (typeof s.additionalProperties === "object") visit(s.additionalProperties, def, field);
    for (const alternative of s.oneOf ?? []) visit(alternative, def, field);
    for (const [name, sub] of Object.entries(s.properties ?? {})) visit(sub, def, name);
  };
  for (const [name, def] of Object.entries(DEFS)) visit(def, name, "");
  return out;
}

export interface Renumbering {
  /** The mark every id gets (markOf). */
  mark: string;
  /** The id the top component gets. */
  top: string;
  /** Materials and appearances that are called otherwise: the id in the document, the id it gets instead of a marked one. */
  looks?: ReadonlyMap<string, string>;
  /** The new number of a dimension (Dimension.number, shown as d<number>). */
  dimension?: (number: number) => number;
  /** The new names of parameters, by their names in the document. */
  parameters?: ReadonlyMap<string, string>;
}

/** The characters that part the ids and the words of a name (engine/src/naming, and the keys of regions). */
const NAME_PARTS = /[^:.~[\]*#+,|@/]+/g;
/** The letters of ids a name can hold: steps, bodies and the elements of sketches (document/types.ts, IdKind). An id that names nothing any more has this shape. */
const NAME_ID = /^[bcdeflmnoprtu](?:[a-y]+z)*\d+$/;
/** What a pipe calls the sides and corners of its section: these look like ids and are none (engine/src/features/pipe_ops.hpp). */
const PIPE_PART = /^[iopr]\d+$/;
const PIPE_ROLE: ReadonlySet<string> = new Set(["side", "start", "end", "lateral", "seam"]);

/** Changes one text of the document; `def` and `field` say where it stands (fieldRole). */
type TextChange = (text: string, def: string, field: string) => string;

/** A copy of the document with every text that is no choice of fixed words changed. It follows the schema; `finished` sees every object of a named type. */
function changeTexts(doc: HalfCubeDocument, change: TextChange, finished: (def: string, out: Record<string, unknown>, from: object) => void = () => undefined): HalfCubeDocument {
  const walk = (value: unknown, schema: Schema, inDef: string, field: string): unknown => {
    let s = schema;
    let def = inDef;
    while (s.$ref) {
      def = s.$ref.replace("#/$defs/", "");
      s = DEFS[def]!;
    }
    if (s.oneOf) {
      const alternative = alternativeOf(value, s.oneOf);
      if (!alternative) throw new Error(`The renumbering met a value at "${field}" of ${def} that the schema does not allow.`);
      return walk(value, alternative, def, field);
    }
    if (typeof value === "string") return s.enum || s.const !== undefined ? value : change(value, def, field);
    if (Array.isArray(value)) return s.items ? value.map((v) => walk(v, s.items!, def, field)) : value;
    if (value === null || typeof value !== "object") return value;
    const rest = typeof s.additionalProperties === "object" ? s.additionalProperties : undefined;
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      const sub = s.properties?.[key] ?? rest;
      if (sub === undefined) throw new Error(`The renumbering met the field "${key}" of ${def}, which the schema does not have.`);
      if (child !== undefined) out[key] = walk(child, sub, def, key);
    }
    finished(def, out, value);
    return out;
  };
  return walk(doc, { $ref: "#/$defs/HalfCubeDocument" }, "", "") as HalfCubeDocument;
}

/**
 * The document with single ids called otherwise, wherever they are named, also inside the names of faces and edges. `to` gives the new id, or undefined for one that
 * stays. For references that have to let go of what they point at; counters, names and formulas stay.
 */
export function replaceIds(doc: HalfCubeDocument, to: (id: string) => string | undefined): HalfCubeDocument {
  const named = (text: string): string => text.replace(NAME_PARTS, (part) => to(part) ?? part);
  return changeTexts(doc, (text, def, field) => {
    const role = fieldRole(def, field);
    if (role === "id" || role === "component" || role === "look") return text.startsWith("@") ? named(text) : (to(text) ?? text);
    return role === "name" ? named(text) : text;
  });
}

/** Every id the document defines, whatever it names. */
function idsOf(doc: HalfCubeDocument): Set<string> {
  const out = new Set<string>();
  const visit = (node: unknown): void => {
    if (node === null || typeof node !== "object") return;
    if (!Array.isArray(node) && typeof (node as { id?: unknown }).id === "string") out.add((node as { id: string }).id);
    for (const child of Object.values(node)) visit(child);
  };
  visit(doc);
  return out;
}

/** The document with every id, name and formula changed as `how` says. Counters and everything that names nothing stay. The input is not changed. */
export function renumberDocument(doc: HalfCubeDocument, how: Renumbering): HalfCubeDocument {
  const known = idsOf(doc);
  known.delete(ROOT_COMPONENT);
  const pipes = new Set(doc.timeline.filter((f) => f.type === "pipe").map((f) => f.id));
  const words = new Map<string, string>();
  for (const [from, to] of how.parameters ?? []) words.set(nameKey(from), to);
  const dimension = how.dimension ?? ((n: number) => n);
  const wordOf = (key: string): string | undefined => {
    const number = /^d(\d+)$/.exec(key);
    return number ? parameterName(dimension(Number(number[1]))) : words.get(key);
  };

  const name = (text: string): string => {
    let before = "";
    let beforeThat = "";
    return text.replace(NAME_PARTS, (part) => {
      const ofSection = PIPE_PART.test(part) && PIPE_ROLE.has(before) && (pipes.has(beforeThat) || (before === "seam" && PIPE_ROLE.has(beforeThat)));
      beforeThat = before;
      before = part;
      return !ofSection && (known.has(part) || NAME_ID.test(part)) ? markedId(part, how.mark) : part;
    });
  };
  const id = (text: string): string => {
    if (!text.startsWith("@")) return markedId(text, how.mark);
    // "@edge:<name>": the word after the @ says what it is; "@origin" has nothing behind it.
    const colon = text.indexOf(":");
    return colon < 0 ? text : `${text.slice(0, colon)}${name(text.slice(colon))}`;
  };

  const change: TextChange = (text, def, field) => {
    const role = fieldRole(def, field);
    switch (role) {
      case "id":
        return def === "Component" && text === ROOT_COMPONENT ? how.top : id(text);
      case "component":
        return text === ROOT_COMPONENT ? how.top : id(text);
      case "look":
        return how.looks?.get(text) ?? id(text);
      case "name":
        return name(text);
      case "formula":
        return renameInText(text, wordOf);
      case "text":
        return text;
      case undefined:
        throw new Error(`The renumbering does not know the field "${field}" of ${def}: say in document/renumber.ts what it holds.`);
    }
  };

  return changeTexts(doc, change, (def, out, from) => {
    if (def === "Dimension" && typeof out["number"] === "number") out["number"] = dimension(out["number"]);
    // The names of the parameters themselves.
    if (def === "Parameter") out["name"] = how.parameters?.get(String(out["name"])) ?? out["name"];
    if (def === "Appearance" || def === "PhysicalMaterial") out["id"] = how.looks?.get(String((from as { id: unknown }).id)) ?? out["id"];
  });
}
