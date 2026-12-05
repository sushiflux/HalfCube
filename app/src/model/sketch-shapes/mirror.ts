// A mirror: copies of points and curves on the other side of a line of the sketch, each tied to its source by the symmetric constraint
// (curve, curve, line). The copies are ordinary elements laid at the exact mirror image, so the solver starts at its goal. Text is not
// mirrored. A source that is its own mirror image (a point or line on the mirror line, a line across it with its ends swapped, a circle
// centred on it, a symmetric arc, conic or spline, an ellipse whose axis lies along or across it) gets no copy and no dependency: a copy
// would lie exactly on it.
import { checkedSources, copySources, ON_AXIS_MM } from "../sketch-relations.ts";
import { Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface MirrorShapeInput {
  /** The points and curves to mirror. */
  sources: string[];
  /** The line of the sketch (also a centre line) the sources are mirrored at; it is not itself mirrored. */
  axis: string;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    mirror: MirrorShapeInput;
  }
}

const mirror: ShapeModule<"mirror"> = {
  id: "mirror",
  step: "mirror",
  build(draft, { sources, axis }) {
    const line = draft.sketch.lines.find((l) => l.id === axis);
    if (!line) throw new Invalid(`"${axis}" is no line of the sketch, so it cannot be the mirror line.`);
    const a = draft.position(line.p1);
    const b = draft.position(line.p2);
    const from: [number, number] = [a.x, a.y];
    const to: [number, number] = [b.x, b.y];
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < ON_AXIS_MM) throw new Invalid("The mirror line has no length: its two end points are in the same place.", "mirrorLineZero");
    if (sources.includes(axis)) throw new Invalid("The mirror line cannot be one of the elements that are mirrored.", "mirrorLineSource");
    const normal = checkedSources(draft.sketch, sources, "A mirror", { mirror: true });
    const copies = copySources(draft, normal, { kind: "mirror", a: from, b: to }, { mirror: true });
    let made = 0;
    normal.forEach((source, i) => {
      const copy = copies[i];
      if (copy === null || copy === undefined) return;
      draft.constraint("symmetric", [source, copy, axis]);
      made += 1;
    });
    if (made === 0) throw new Invalid("Everything chosen lies on the mirror line or is its own mirror image; there is nothing to copy to the other side.", "mirrorNothing");
  },
};

export default mirror;
