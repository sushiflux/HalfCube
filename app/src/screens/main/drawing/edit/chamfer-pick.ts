// A picked line of a view as a chamfer that is seen from the side there: what a dimension of it is attached to and how large it is now. Pure functions.
import type { DrawingAnchor } from "../../../../document/types.ts";
import { chamferFaceAt, measureChamfer, type ChamferFace, type ChamferRefusal } from "../../../../drawing/chamfer.ts";
import { frameOf } from "../../../../drawing/frames.ts";
import { frameFor } from "../../../../drawing/scene.ts";
import type { ShownEntry } from "../../../../drawing/shown.ts";
import type { FlatPoint } from "../../../../drawing/curves.ts";
import type { AnchorAnswers, SheetInput, SheetScene } from "../../../../drawing/types.ts";
import { armOfEdge } from "./arm.ts";
import { refOf, type PaperEdge } from "./sheet-geometry.ts";

export interface PickedChamfer {
  readonly a: Extract<DrawingAnchor, { kind: "face" }>;
  /** The others of the same step that are as large, spoken for as well. */
  readonly more: readonly Extract<DrawingAnchor, { kind: "face" }>[];
  readonly answers: AnchorAnswers;
  readonly value: number;
  readonly angle: number;
}

export interface ChamferModel {
  readonly facesOf: (entry: ShownEntry) => ChamferFace[] | undefined;
  readonly alikeChamfers: (body: string, face: string) => readonly string[];
}

/** A chamfer is measured on the lines of its view; of its anchor only counts that the face is there. */
const THERE: AnchorAnswers["a"] = { state: "ok", shape: { kind: "plane", at: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } } };

const isSlanted = ({ start, end }: { readonly start: FlatPoint; readonly end: FlatPoint }): boolean => Math.min(Math.abs(end.x - start.x), Math.abs(end.y - start.y)) > 1e-3;

/** null: the line is no chamfer. A refusal: it is the face of a chamfer, but has no length and angle here. */
export function chamferAt(edge: PaperEdge, input: SheetInput, scene: SheetScene, model: ChamferModel): PickedChamfer | ChamferRefusal | null {
  // Of a section with a bend the part the line lies in, seen its own way.
  const whole = frameOf(input, scene, edge.view), arm = armOfEdge(input, scene, edge), frame = whole && frameFor(whole, arm === "second" ? { arm } : {}, input.answers);
  const shown = input.answers.bodies[edge.entry], faces = shown && model.facesOf(shown);
  if (!frame?.whole || frame.whole.trust === "none" || !faces) return null;
  const { lines } = frame.whole;
  const line = lines.find((l) => l.entry === edge.entry && l.name === edge.name && l.visible && (l.class === "outline") === edge.outline && (l.class === "cut") === (edge.cut === true));
  const name = line && chamferFaceAt(line, faces, frame.basis), face = faces.find((f) => f.name === name);
  if (!face || (face.surface !== "plane" && face.surface !== "cone")) return null;
  const made = /^[^:|]+:chamfer:/.test(face.name);
  // A side between two chamfers stands to them as they stand to it. Without a step that says which is which, the slanted line is the chamfer.
  if (!made && (line!.curve.kind !== "line" || !isSlanted(line!.curve))) return null;
  const size = measureChamfer(lines, edge.entry, face.name, faces, frame.basis);
  if (typeof size === "string") return made ? size : null;
  const at = refOf(shown), alike = model.alikeChamfers(shown.body, face.name);
  return {
    a: { kind: "face", at, face: face.refName ?? face.name },
    more: alike.map((other) => ({ kind: "face", at, face: other })),
    answers: { a: THERE, more: alike.map(() => THERE), faces, alike },
    value: size.length,
    angle: size.angle,
  };
}
