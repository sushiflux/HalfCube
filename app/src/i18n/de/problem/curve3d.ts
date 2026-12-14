// German problem texts of the 3D curve step (protocol/parts/construction/curve3d.json): the curve that comes out empty, by reason
// (model/problem-variants.ts picks curve3d_empty_<reason>; without a reason the code's own sentence). English has to match this shape exactly
// (en/problem/curve3d.ts is typed against it). tests/unit/model/curve3d-reasons.test.ts holds the reasons to the protocol.
const texts = {
  curve3d_empty: "Aus den gewählten Quellen entsteht keine Kurve. Wähle andere Quellen.",
  curve3d_empty_surfaces_miss: "Die beiden gewählten Flächen schneiden sich nicht, also gibt es keine Schnittkurve. Wähle Flächen oder Körper, die sich durchdringen.",
  curve3d_empty_projection_misses:
    "Die Kurven treffen keine der gewählten Flächen, wenn man sie in die gewählte Richtung projiziert. Wähle andere Flächen oder die andere Richtung.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    curve3d: typeof texts;
  }
}

export default texts;
