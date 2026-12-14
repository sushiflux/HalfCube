// The command parameter of a reference (a GeomRef of the document): an origin plane, axis or point, a construction step, a face, an edge or a
// corner of a body, a curve or a point of a sketch, written as the document stores it. The shape is checked here, and whether that kind of
// reference can ever serve the field (an origin axis is never a plane); whether the thing exists and fits is the document check's and the
// engine's answer when the step is previewed.
import type { JsonSchema, Param, Parsed } from "../../commands/params.ts";
import { geomRefFits } from "../../document/kinds/geom-ref.ts";
import type { GeomWant } from "../../document/kinds/types.ts";
import type { GeomRef } from "../../document/types.ts";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** The fields each kind has besides `kind`, with what they hold: a string, one of a few strings, or a { body, <part> } object. */
const SHAPES: Readonly<Record<GeomRef["kind"], Readonly<Record<string, readonly string[] | "string" | { part: string }>>>> = {
  originPlane: { plane: ["xy", "xz", "yz"] },
  originAxis: { axis: ["x", "y", "z"] },
  originPoint: {},
  construction: { step: "string" },
  bodyFace: { face: { part: "face" } },
  bodyEdge: { edge: { part: "edge" } },
  bodyVertex: { vertex: { part: "vertex" } },
  sketchCurve: { sketch: "string", curve: "string" },
  sketchPoint: { sketch: "string", point: "string" },
  coordinateSystem: { step: "string", part: ["xy", "xz", "yz", "x", "y", "z", "origin"] },
  curve3d: { step: "string" },
};

const WANT_WORD: Readonly<Record<GeomWant, string>> = { plane: "a plane", axis: "an axis", point: "a point", curve: "a curve" };

/** Reads a reference; the issue names the path and what is wrong. */
export function readGeomRef(input: unknown, want: GeomWant, path: string): Parsed<GeomRef> {
  const issue = (message: string): Parsed<GeomRef> => ({ ok: false, issues: [{ path, message: `"${path}" ${message}` }] });
  if (!isObject(input)) return issue("must be an object with a kind, e.g. { \"kind\": \"originPlane\", \"plane\": \"xy\" }.");
  const kind = input["kind"];
  if (typeof kind !== "string" || !Object.hasOwn(SHAPES, kind)) return issue(`has the kind ${JSON.stringify(kind)}; known kinds: ${Object.keys(SHAPES).join(", ")}.`);
  const shape = SHAPES[kind as GeomRef["kind"]];
  for (const key of Object.keys(input)) if (key !== "kind" && !Object.hasOwn(shape, key)) return issue(`has no field "${key}" for the kind ${kind}.`);
  for (const [key, rule] of Object.entries(shape)) {
    const value = input[key];
    if (rule === "string") {
      if (!nonEmpty(value)) return issue(`needs the field "${key}" (a non-empty string) for the kind ${kind}.`);
    } else if (Array.isArray(rule)) {
      if (typeof value !== "string" || !rule.includes(value)) return issue(`needs the field "${key}" as one of ${rule.join(", ")} for the kind ${kind}.`);
    } else {
      const part = (rule as { part: string }).part;
      if (!isObject(value) || !nonEmpty(value["body"]) || !nonEmpty(value[part]) || Object.keys(value).length !== 2) {
        return issue(`needs the field "${key}" as { "body": <body id>, "${part}": <persistent name> } for the kind ${kind}.`);
      }
    }
  }
  const ref = input as unknown as GeomRef;
  if (!geomRefFits(ref, want)) return issue(`is a reference of the kind ${kind}, which is never ${WANT_WORD[want]}; this field needs ${WANT_WORD[want]}.`);
  return { ok: true, value: JSON.parse(JSON.stringify(ref)) as GeomRef };
}

/** A command parameter that takes a reference serving `want`. */
export function geomRef(want: GeomWant, opts: { description?: string } = {}): Param<GeomRef> {
  const schema: JsonSchema = {
    type: "object",
    required: ["kind"],
    properties: { kind: { type: "string", enum: Object.keys(SHAPES) } },
    description: opts.description ?? `A reference (GeomRef) used as ${WANT_WORD[want]}.`,
  };
  return { schema, optional: false, parse: (input, _env, path) => readGeomRef(input, want, path) };
}
