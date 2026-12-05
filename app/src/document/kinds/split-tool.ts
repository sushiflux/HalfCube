// The tool of a split (split body, split face): a plane, a face of a body, a whole body, or curves of an earlier sketch. What it refers to, and what
// is wrong with it beyond that. The twin of engine/src/features/modify_body.cpp (checkSplitTool, addSplitToolNeeds). Pure functions, run in Node.
import type { SplitTool } from "../types.ts";
import { bodyRef, faceRef, geomRef } from "./refs.ts";
import type { StepCheck, StepRef } from "./types.ts";

/** Which tools a step takes: split body takes planes, faces and bodies; split face takes planes, faces and curves. */
export interface SplitToolsAllowed {
  readonly body: boolean;
  readonly curves: boolean;
}

export const SPLIT_BODY_TOOLS: SplitToolsAllowed = { body: true, curves: false };
export const SPLIT_FACE_TOOLS: SplitToolsAllowed = { body: false, curves: true };

/** Everything a split tool refers to; `path` is the tool's field in the step ("tool", "tools[1]"). */
export function splitToolRefs(path: string, tool: SplitTool): StepRef[] {
  switch (tool.kind) {
    case "plane":
      return [geomRef(`${path}.plane`, tool.plane, "plane")];
    case "face":
      return [faceRef(`${path}.face`, tool.face)];
    case "body":
      return [bodyRef(`${path}.body`, tool.body)];
    case "curves":
      return [
        { ref: "count", path: `${path}.curves`, count: tool.curves.length, atLeast: 1, what: "curves" },
        ...tool.curves.map((curve, i) => geomRef(`${path}.curves[${i}]`, { kind: "sketchCurve", sketch: tool.sketch, curve }, "curve")),
        ...(tool.direction ? [geomRef(`${path}.direction`, tool.direction, "axis")] : []),
      ];
  }
}

/**
 * What is wrong with a split tool beyond its references: a kind the step does not take, a body that splits itself (`notBody`), curves projected
 * along a direction without one, or a direction without the projection that uses it.
 */
export function splitToolProblems(path: string, tool: SplitTool, allowed: SplitToolsAllowed, check: StepCheck, step: string, notBody?: string): string[] {
  const out: string[] = [];
  const at = `${check.path}.${path} (${step})`;
  if (tool.kind === "body") {
    if (!allowed.body) out.push(`${at} is a body; this step splits with a plane, a face or curves only.`);
    if (tool.body === notBody) out.push(`${at} is the body "${notBody}" that is split; a body cannot split itself.`);
  } else if (tool.kind === "curves") {
    if (!allowed.curves) out.push(`${at} are curves; this step splits with a plane, a face or a body only.`);
    const along = tool.project === "along";
    if (along !== (tool.direction !== undefined)) {
      out.push(`${check.path}.${path}.direction (${step}) ${along ? "is missing; curves projected along a direction need it." : "is only allowed with project along."}`);
    }
  }
  return out;
}
