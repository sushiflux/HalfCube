// Checks a document against its JSON Schema (generated from the protocol source) and writes it with a fixed key
// order (the order of the type description), so the same document always gives the same text: stable files
// and an engine cache key that does not depend on how an object was built.
import { analysisProblems } from "./analysis-rules.ts";
import { animationProblems } from "./animations.ts";
import { bundleProblems } from "./constraint-rules.ts";
import { MAX_PARAMETER_COMMENT_CHARS } from "../engine/generated/protocol.ts";
import { DOCUMENT_SCHEMA } from "./generated/document-schema.ts";
import type { HalfCubeDocument } from "./types.ts";
import { componentsTransparencyProblems } from "./body-transparency.ts";
import { componentProblems } from "./components.ts";
import { explodeOffsetProblems } from "./explode-offsets.ts";
import { expressionProblems } from "./expression-bindings.ts";
import { idProblems } from "./id-rules.ts";
import { jointProblems } from "./joint-rules.ts";
import { linkProblems } from "./links.ts";
import { occurrenceProblems } from "./occurrence-rules.ts";
import { materialsProblems } from "./materials.ts";
import { stepProblems } from "./step-problems.ts";
import { modelLimitProblems } from "./model-limits.ts";
import { originHiddenProblems } from "./origin-hidden.ts";
import { startViewProblems } from "./start-view.ts";
import { stepGroupProblems } from "./step-groups.ts";
import { rollbackProblems } from "./timeline-rules.ts";
import { selectionSetProblems } from "./selection-sets.ts";
import { lightProblems } from "./lights.ts";
import { drawingProblems } from "./drawings.ts";
import { surroundingsProblems } from "./surroundings.ts";
import { halfTexts, jsonText } from "./text.ts";
import { viewProblems } from "./views.ts";

export interface Schema {
  $ref?: string;
  oneOf?: readonly Schema[];
  const?: unknown;
  enum?: readonly unknown[];
  type?: string;
  minimum?: number;
  maximum?: number;
  items?: Schema;
  required?: readonly string[];
  properties?: Readonly<Record<string, Schema>>;
  additionalProperties?: boolean | Schema;
}

const DEFS = (DOCUMENT_SCHEMA as unknown as { $defs: Record<string, Schema> }).$defs;
const ROOT: Schema = { $ref: "#/$defs/HalfCubeDocument" };

function resolve(schema: Schema): Schema {
  let s = schema;
  while (s.$ref) {
    const def = DEFS[s.$ref.replace("#/$defs/", "")];
    if (!def) throw new Error(`The document schema has no definition ${s.$ref}.`);
    s = def;
  }
  return s;
}

/**
 * At most this many violations are listed; the walk ends there. Nobody reads more, and a damaged or hostile file with a million wrong values would
 * otherwise hold the window for a minute while a sentence is made for each of them.
 */
export const MAX_DOCUMENT_PROBLEMS = 200;

function typeOf(value: unknown): string {
  return Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
}

/** The tags of an alternative of a oneOf: its fields that must have one fixed value ("type", "kind"). */
const TAGS = new WeakMap<Schema, readonly (readonly [string, unknown])[]>();

function tagsOf(alternative: Schema): readonly (readonly [string, unknown])[] {
  let tags = TAGS.get(alternative);
  if (!tags) {
    tags = Object.entries(resolve(alternative).properties ?? {}).flatMap(([key, p]) => (p.const !== undefined ? [[key, p.const] as const] : []));
    TAGS.set(alternative, tags);
  }
  return tags;
}

/**
 * The alternatives of a oneOf the value can match at all: one whose tag the value carries with another value is out without a closer look. A step is
 * one of some forty kinds, and checking it against each of them made up most of the time a large document takes.
 */
function possible(value: unknown, oneOf: readonly Schema[]): readonly Schema[] {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return oneOf;
  const obj = value as Record<string, unknown>;
  return oneOf.filter((alt) => tagsOf(alt).every(([key, tag]) => obj[key] === undefined || obj[key] === tag));
}

function check(value: unknown, schema: Schema, path: string, out: string[]): void {
  if (out.length >= MAX_DOCUMENT_PROBLEMS) return;
  const s = resolve(schema);
  if (s.oneOf) {
    const matching = possible(value, s.oneOf).filter((alt) => {
      const e: string[] = [];
      check(value, alt, path, e);
      return e.length === 0;
    });
    if (matching.length === 1) return;
    if (matching.length === 0) {
      // Report the errors of the variant the value means: the one whose tag (a const field) it carries.
      // Out of the possible ones only: a flag that is always true (even: true) is a const field too, and every variant may have it.
      const tagged = possible(value, s.oneOf).filter((alt) => {
        const r = resolve(alt);
        const obj = value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
        return Object.entries(r.properties ?? {}).some(([k, p]) => p.const !== undefined && obj[k] === p.const);
      });
      const meant = tagged.length === 1 ? tagged[0] : s.oneOf.length === 1 ? s.oneOf[0] : undefined;
      if (meant) {
        check(value, meant, path, out);
        return;
      }
    }
    out.push(`${path} matches ${matching.length} of the ${s.oneOf.length} allowed forms.`);
    return;
  }
  if (s.type) {
    const actual = typeOf(value);
    const ok =
      // NaN and the infinities are no numbers of a document: JSON has none, a file would hold null instead.
      (s.type === actual && actual !== "number") ||
      (s.type === "integer" && Number.isInteger(value)) ||
      (s.type === "number" && actual === "number" && Number.isFinite(value));
    if (!ok) {
      out.push(`${path} must be ${s.type === "integer" ? "an integer" : `of type ${s.type}`}, got ${JSON.stringify(value) ?? actual}.`);
      return;
    }
  }
  if (s.const !== undefined && value !== s.const) out.push(`${path} must be ${JSON.stringify(s.const)}, got ${JSON.stringify(value)}.`);
  if (s.enum && !s.enum.includes(value)) out.push(`${path} must be one of ${s.enum.map((e) => JSON.stringify(e)).join(", ")}, got ${JSON.stringify(value)}.`);
  if (typeof value === "number") {
    if (s.minimum !== undefined && value < s.minimum) out.push(`${path} must be at least ${s.minimum}, got ${value}.`);
    if (s.maximum !== undefined && value > s.maximum) out.push(`${path} must be at most ${s.maximum}, got ${value}.`);
  }
  if (Array.isArray(value) && s.items) {
    for (let i = 0; i < value.length && out.length < MAX_DOCUMENT_PROBLEMS; i++) check(value[i], s.items, `${path}[${i}]`, out);
  }
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    for (const r of s.required ?? []) if (!(r in obj) || obj[r] === undefined) out.push(`${path}.${r} is missing.`);
    for (const [k, v] of Object.entries(obj)) {
      if (v === undefined) continue;
      // Own properties only: keys from a file such as "constructor" or "__proto__" must not find Object.prototype's members.
      const known = s.properties && Object.hasOwn(s.properties, k) ? s.properties[k] : undefined;
      if (known) check(v, known, `${path}.${k}`, out);
      else if (s.additionalProperties === false) out.push(`${path}.${k} is not a field of this object.`);
    }
  }
}

export { MAX_PARAMETER_COMMENT_CHARS };

/** How many characters a note of a parameter has: Unicode code points, the way the engine counts them (an emoji is one, not two). */
export function parameterCommentLength(text: string): number {
  return Array.from(text).length;
}

/** The notes of the parameters that are longer than MAX_PARAMETER_COMMENT_CHARS (the schema cannot count code points). Tolerant: any input. */
function parameterCommentProblems(doc: unknown): string[] {
  const parameters = (doc as { parameters?: unknown } | null)?.parameters;
  if (!Array.isArray(parameters)) return [];
  const out: string[] = [];
  parameters.forEach((p: unknown, i) => {
    const comment = (p as { comment?: unknown } | null)?.comment;
    if (typeof comment !== "string") return;
    const chars = parameterCommentLength(comment);
    if (chars > MAX_PARAMETER_COMMENT_CHARS) out.push(`document.parameters[${i}].comment has ${chars} characters; a comment has at most ${MAX_PARAMETER_COMMENT_CHARS}.`);
  });
  return out;
}

/**
 * The violations of the document with their paths ("document.timeline[1].distance.value ..."), at most MAX_DOCUMENT_PROBLEMS; empty = valid. The schema first;
 * the rules it cannot say (one view per key, a camera that can be set, components that make a tree, occurrences and the spaces they make, joints and the parts they join, linked parts that are not mixed with the rest, the times and texts of animations, a sketch face on a body made before it, one input per extrusion, a polygon that is a closed chain, analysis entries that point at things that exist) only for a
 * document that matches it.
 */
export function documentProblems(doc: unknown): string[] {
  const out: string[] = [];
  // One by one, and only as many as are reported: a list of a hundred thousand entries (a crafted file) is too long to be spread into one call.
  const add = (problems: readonly string[]): void => {
    for (let i = 0; i < problems.length && out.length < MAX_DOCUMENT_PROBLEMS; i++) out.push(problems[i]!);
  };
  check(doc, ROOT, "document", out);
  // The model limits the schema cannot say (length quantities, list counts); the walk is tolerant, so it runs on any input.
  add(modelLimitProblems(doc));
  add(parameterCommentProblems(doc));
  if (out.length === 0) {
    add(halfTexts(doc, "document", MAX_DOCUMENT_PROBLEMS).map((path) => `${path} contains half of a character (a lone surrogate); such a text cannot be saved.`));
    add(viewProblems((doc as HalfCubeDocument).views ?? []));
    add(selectionSetProblems((doc as HalfCubeDocument).selectionSets ?? []));
    add(lightProblems(doc as HalfCubeDocument));
    add(surroundingsProblems(doc as HalfCubeDocument));
    add(drawingProblems(doc as HalfCubeDocument));
    add(originHiddenProblems((doc as HalfCubeDocument).originHidden));
    add(startViewProblems((doc as HalfCubeDocument).startView));
    add(componentsTransparencyProblems((doc as HalfCubeDocument).components));
    add(idProblems(doc as HalfCubeDocument));
    add(componentProblems(doc as HalfCubeDocument));
    add(materialsProblems(doc as HalfCubeDocument));
    add(explodeOffsetProblems(doc as HalfCubeDocument));
    add(animationProblems(doc as HalfCubeDocument));
    add(stepProblems(doc as HalfCubeDocument));
    add(bundleProblems(doc as HalfCubeDocument));
    add(rollbackProblems(doc as HalfCubeDocument));
    add(stepGroupProblems(doc as HalfCubeDocument));
    add(analysisProblems(doc as HalfCubeDocument));
    add(expressionProblems(doc as HalfCubeDocument));
  }
  // Last, for a document that is right otherwise: they ask what the steps need of each other.
  if (out.length === 0) add(occurrenceProblems(doc as HalfCubeDocument));
  // The joints after the occurrences: their paths walk through the spaces those make.
  if (out.length === 0) add(jointProblems(doc as HalfCubeDocument));
  // The links after both: what belongs to a linked part lies in it.
  if (out.length === 0) add(linkProblems(doc as HalfCubeDocument));
  return out.slice(0, MAX_DOCUMENT_PROBLEMS);
}

/**
 * Schema violations of one analysis entry alone (types, enums, numeric limits, the target kinds its kind allows), with paths below
 * `path`. For an edit that must answer a refusal instead of letting the store throw; the rules between entries and the document
 * are analysisIssues' job.
 */
export function analysisSchemaProblems(analysis: unknown, path: string): string[] {
  const out: string[] = [];
  check(analysis, { $ref: "#/$defs/Analysis" }, path, out);
  return out;
}

/** The same for one animation: types, enums and the ranges of its numbers. */
export function animationSchemaProblems(animation: unknown, path: string): string[] {
  const out: string[] = [];
  check(animation, { $ref: "#/$defs/Animation" }, path, out);
  return out;
}

/** Throws with all violations when the document does not match the schema. */
export function assertValidDocument(doc: unknown): asserts doc is HalfCubeDocument {
  const problems = documentProblems(doc);
  if (problems.length) {
    throw new Error(`The document is not valid (${problems.length} problem${problems.length === 1 ? "" : "s"}): ${problems.join(" ")}`);
  }
}

/** The alternative of a oneOf a value is, or undefined when it is none. One left by its tag needs no check: every field stays whatever it holds. */
export function alternativeOf(value: unknown, oneOf: readonly Schema[]): Schema | undefined {
  const left = possible(value, oneOf);
  if (left.length === 1) return left[0];
  return left.find((a) => {
    const e: string[] = [];
    check(value, a, "", e);
    return e.length === 0;
  });
}

function canonical(value: unknown, schema: Schema): unknown {
  const s = resolve(schema);
  if (s.oneOf) {
    const alt = alternativeOf(value, s.oneOf);
    return alt ? canonical(value, alt) : value;
  }
  if (Array.isArray(value)) return s.items ? value.map((v) => canonical(v, s.items!)) : value;
  if (value !== null && typeof value === "object" && s.properties) {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, sub] of Object.entries(s.properties)) if (obj[k] !== undefined) out[k] = canonical(obj[k], sub);
    for (const [k, v] of Object.entries(obj)) if (!(k in out) && v !== undefined) out[k] = v;
    return out;
  }
  return value;
}

/** The document with its keys in the order of the type description (a new object; the input is not changed). */
export function canonicalDocument(doc: HalfCubeDocument): HalfCubeDocument {
  return canonical(doc, ROOT) as HalfCubeDocument;
}

/**
 * JSON text of the document with the fixed key order (history.json, autosave), without line breaks or indentation: those took more than half of the
 * text of a large document and count towards the largest history a project file holds. Files written with them read the same. Whatever a text of the document
 * holds, the result can be read again (jsonText).
 */
export function serializeDocument(doc: HalfCubeDocument): string {
  return jsonText(canonicalDocument(doc));
}
