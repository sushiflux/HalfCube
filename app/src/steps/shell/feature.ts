// The shell step as a document value: made from the dialog's values, and put into a document. Small immutable edits only (the generic ones are in
// model/doc-edit.ts); no engine, no React. A shell changes its body in place and makes none, so there is no body record.
import type { BodyFaceRef, Feature, HalfCubeDocument, Quantity, ShellFeature } from "../../document/types.ts";
import { appendFeature, findFeature, replaceFeature, ROOT_COMPONENT } from "../../model/doc-edit.ts";
import { isShellFeature, type ShellSide } from "./spec.ts";

/** Everything a shell step is made from. */
export interface ShellValues {
  id: string;
  name: string;
  /** The body that is hollowed out. */
  body: string;
  /** The faces of the body that are removed; none: a closed hollow body. */
  openFaces: readonly BodyFaceRef[];
  thickness: Quantity;
  side: ShellSide;
}

/** The step for these values; `rest` carries what the step has besides them when it is an edit (its component, `suppressed`). */
export function shellFeature(v: ShellValues, rest: Partial<Feature> = {}): ShellFeature {
  return {
    component: ROOT_COMPONENT,
    ...rest,
    id: v.id,
    type: "shell",
    name: v.name,
    body: v.body,
    openFaces: v.openFaces.map((f) => ({ body: f.body, face: f.face })),
    thickness: v.thickness,
    side: v.side,
  };
}

export function shellStep(doc: HalfCubeDocument, id: string): ShellFeature | undefined {
  const f = findFeature(doc, id);
  return f && isShellFeature(f) ? f : undefined;
}

/** The document with this step: replaced in place when the timeline has it, appended otherwise. */
export function withShell(doc: HalfCubeDocument, feature: ShellFeature): HalfCubeDocument {
  return shellStep(doc, feature.id) ? replaceFeature(doc, feature) : appendFeature(doc, feature);
}
