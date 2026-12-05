// The command parameters of the split steps: a tool (a plane, a face, a body or curves of a sketch, written as the document stores it), a view
// direction, and faces of a body. The shape is checked here, and whether the step takes that kind of tool; whether the thing exists and what the tool
// cuts is the document check's and the engine's answer when the step is previewed.
import type { JsonSchema, Param, Parsed } from "../../commands/params.ts";
import type { GeomRef, SplitTool } from "../../document/types.ts";
import { geomRef, readGeomRef } from "../construction-common/params.ts";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** The kinds of tool a step takes. */
export type ToolKinds = readonly SplitTool["kind"][];

const KEYS: Readonly<Record<SplitTool["kind"], readonly string[]>> = {
  plane: ["kind", "plane"],
  face: ["kind", "face"],
  body: ["kind", "body"],
  curves: ["kind", "sketch", "curves", "project", "direction"],
};

/** Reads a tool; the issue names the path and what is wrong. */
export function readSplitTool(input: unknown, kinds: ToolKinds, path: string): Parsed<SplitTool> {
  const issue = (message: string): Parsed<SplitTool> => ({ ok: false, issues: [{ path, message: `"${path}" ${message}` }] });
  if (!isObject(input)) return issue(`must be an object with a kind (${kinds.join(", ")}), e.g. { "kind": "plane", "plane": { "kind": "originPlane", "plane": "yz" } }.`);
  const kind = input["kind"];
  if (typeof kind !== "string" || !(kinds as readonly string[]).includes(kind)) return issue(`has the kind ${JSON.stringify(kind)}; this step takes the kinds ${kinds.join(", ")}.`);
  const k = kind as SplitTool["kind"];
  for (const key of Object.keys(input)) if (!KEYS[k].includes(key)) return issue(`has no field "${key}" for the kind ${k}.`);
  switch (k) {
    case "plane": {
      const plane = readGeomRef(input["plane"], "plane", `${path}.plane`);
      return plane.ok ? { ok: true, value: { kind: "plane", plane: plane.value } } : plane;
    }
    case "face": {
      const face = input["face"];
      if (!isObject(face) || !nonEmpty(face["body"]) || !nonEmpty(face["face"]) || Object.keys(face).length !== 2) {
        return issue('needs the field "face" as { "body": <body id>, "face": <persistent face name> }.');
      }
      return { ok: true, value: { kind: "face", face: { body: face["body"], face: face["face"] } } };
    }
    case "body":
      return nonEmpty(input["body"]) ? { ok: true, value: { kind: "body", body: input["body"] } } : issue('needs the field "body" (the id of a body).');
    case "curves": {
      const sketch = input["sketch"];
      const curves = input["curves"];
      const project = input["project"] ?? "normal";
      if (!nonEmpty(sketch)) return issue('needs the field "sketch" (the id of a sketch step).');
      if (!Array.isArray(curves) || curves.length === 0 || !curves.every(nonEmpty)) return issue('needs the field "curves" as a non-empty list of curve ids of that sketch.');
      if (new Set(curves).size !== curves.length) return issue("names a curve twice.");
      if (project !== "normal" && project !== "along") return issue('needs "project" as "normal" (onto the faces, along their normals) or "along" (along a direction).');
      let direction: GeomRef | undefined;
      if (input["direction"] !== undefined) {
        const read = readGeomRef(input["direction"], "axis", `${path}.direction`);
        if (!read.ok) return read;
        direction = read.value;
      }
      if (project === "along" && !direction) return issue('projects "along" a direction and needs the field "direction" (an axis, a straight edge or a sketch line).');
      if (project === "normal" && direction) return issue('has a "direction", which only a projection "along" uses.');
      return { ok: true, value: { kind: "curves", sketch, curves: [...curves], project, ...(direction ? { direction } : {}) } };
    }
  }
}

/** A command parameter that takes a tool of one of `kinds`. */
export function splitTool(kinds: ToolKinds, opts: { description: string }): Param<SplitTool> {
  const schema: JsonSchema = { type: "object", required: ["kind"], properties: { kind: { type: "string", enum: [...kinds] } }, description: opts.description };
  return { schema, optional: false, parse: (input, _env, path) => readSplitTool(input, kinds, path) };
}

/** A view direction: a plane (its normal) or an axis, a straight edge or a sketch line (its direction). */
export function directionRef(opts: { description: string }): Param<GeomRef> {
  const asPlane = geomRef("plane", opts);
  return {
    schema: asPlane.schema,
    optional: false,
    parse(input, _env, path) {
      const plane = readGeomRef(input, "plane", path);
      if (plane.ok) return plane;
      const axis = readGeomRef(input, "axis", path);
      return axis.ok ? axis : { ok: false, issues: [{ path, message: `"${path}" must be a reference that is a plane (its normal) or an axis, a straight edge or a sketch line (its direction).` }] };
    },
  };
}
