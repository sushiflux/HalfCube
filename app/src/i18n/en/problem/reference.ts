// English problem texts of reference_unsuitable by reason (typed against de/problem/reference.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"reference"> = {
  reference_unsuitable_revolve_axis_tilted:
    "The axis is turned {angle}° out of the plane of the areas. An axis of revolution lies in that plane or runs parallel to it. Choose another axis.",
  reference_unsuitable_chain_empty: "No curve is chosen. Choose at least one curve or edge.",
  reference_unsuitable_chain_gap:
    "There is a gap in the path: a piece does not start where the piece before it ends. The pieces have to meet end to end, in order. Choose the path again.",
  reference_unsuitable_chain_branch:
    "Several pieces of the path meet at one point, so the path branches there. A path is one single chain without branches. Take out the extra pieces.",
  reference_unsuitable_chain_curve_twice: "A curve or edge is chosen twice. A chain takes every piece once. Take out the doubled piece.",
  reference_unsuitable_chain_closed_with_others:
    "A closed curve, such as a circle, is a whole chain on its own and cannot be joined to other curves. Choose it alone or take it out.",
  reference_unsuitable_chain_closed:
    "The chosen curves close into a ring. This step needs open curves with a start and an end. Choose other curves.",
  reference_unsuitable_chain_not_connected:
    "The chosen curves do not make one connected chain: at least one does not meet the others at an end. Choose curves that meet end to end.",
  reference_unsuitable_chain_join_failed: "The kernel could not join the chosen curves into one chain. Choose the path again.",
  reference_unsuitable_curve_no_length: "A chosen curve or edge has no length and does not work here. Choose another one.",
  reference_unsuitable_curves_not_planar:
    "The chosen curves do not lie in one plane. A rib or web needs curves in one plane, for sketch curves in the plane of the sketch. Choose curves in one plane.",
  reference_unsuitable_curves_in_line:
    "The chosen curves all lie on one straight line, which leaves the plane of the wall open. Add a curve off that line or take the curves from a sketch.",
  reference_unsuitable_curves_two_sketches: "The chosen sketch curves come from different sketches. Take all sketch curves from one sketch.",
  reference_unsuitable_projected_curve_gone:
    "A chosen projected curve no longer exists in the sketch, for example because the edge it came from has changed. Choose the curve again.",
  reference_unsuitable_curve3d_pieces: "The chosen 3D curve is made of several pieces, but one single curve is needed here. Choose a curve of one piece.",
  reference_unsuitable_curve3d_separate:
    "The chosen 3D curve is made of separate parts, but a path is one connected chain. Choose a curve in one run or change its sources.",
  reference_unsuitable_curve3d_points_coincide:
    "Point {first} and point {second} lie in the same place, so the curve cannot run through them in order. Take one of them out.",
};

export default texts;
