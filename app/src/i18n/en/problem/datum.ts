// English problem texts of the construction steps (typed against de/problem/datum.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"datum"> = {
  datum_degenerate_axis_tilted_out_of_plane: "The axis does not lie in the reference plane: it is turned {angle}° out of it. Choose an axis that lies in the plane, or another plane.",
  datum_degenerate_axis_beside_plane: "The axis does not lie in the reference plane: it runs {distance} beside it. Choose an axis that lies in the plane, or another plane.",
  datum_degenerate_planes_identical: "The two planes lie in the same place (distance {distance}), so nothing can be worked out from them. Choose two different planes.",
  datum_degenerate_planes_parallel: "The two planes are parallel (distance {distance}), so there is no line where they cross. Choose two planes that are at an angle to each other.",
  datum_degenerate_points_coincide: "Two of the three points lie in the same place (only {distance} apart). Choose three points in different places.",
  datum_degenerate_points_collinear:
    "The three points lie on one line: the farthest one is only {distance} off the line through the other two. Choose a point away from that line.",
  datum_degenerate_axis_points_coincide: "The two points lie in the same place (only {distance} apart), so the axis has no direction. Choose two different points.",
  datum_degenerate_curve_in_plane:
    "The curve lies in the plane. Every point of it would be a crossing and none would be the one meant. Choose a curve that leads out of the plane, or another plane.",
  datum_degenerate_line_parallel_to_plane: "The line is parallel to the plane (distance {distance}) and never crosses it. Choose a line that is at an angle to the plane.",
  datum_degenerate_curve_misses_plane:
    "The curve does not meet the plane: it only comes as close as {distance}. Only lines and circles are extended beyond their ends. Choose another curve or plane.",
  datum_degenerate_curve_misses_plane_unmeasured:
    "The curve does not meet the plane. Only lines and circles are extended beyond their ends. Choose another curve or plane.",
  datum_degenerate_crossing_number_too_large: "You chose crossing no. {crossing}, but there are only {count}. Choose a number from 1 to {count}.",
  datum_degenerate_point_at_curve_centre:
    "The point lies at the centre of a circle or an arc, where every point of the curve is equally near, so there is no single perpendicular. Choose a point away from the centre.",
  datum_degenerate_point_no_foot_on_face:
    "The point has no single perpendicular onto the face. It lies on the axis of a round face, at the centre of a sphere, at the tip of a cone or beyond the edge of a free-form face. Choose another point.",
  datum_degenerate_path_no_length: "The path has no length, so it has no position. Choose a path that has a length.",
  datum_degenerate_fraction_off_path: "The position {fraction} is not on the path. A share runs from 0 (the start) to 1 (the end). Enter a value in between.",
  datum_degenerate_distance_off_path: "The position {distance} from the start is not on the path, which is {length} long. Enter a value from 0 to {length}.",
  datum_degenerate_position_not_found: "No point on the path could be worked out at the chosen position. Change the position a little or choose another path.",
  datum_degenerate_plane_perpendicular_to_axis:
    "The axis of the face stands at a right angle to the reference plane, so there is no direction to count the angle from. Choose a reference plane that is at a slant to the axis or parallel to it.",
  datum_degenerate_three_planes_two_parallel:
    "Two of the three planes are parallel or lie on top of each other, so the three never meet in one point. Choose three planes that are all at an angle to each other.",
  datum_degenerate_three_planes_parallel_to_line:
    "The three planes all run parallel to one line, like the sides of a prism, so they never meet in a single point. Choose three planes that cross in one point.",
  datum_degenerate_curves_identical: "The two curves lie on top of each other. Every point of them would be a crossing and none would be the one meant. Choose two different curves.",
  datum_degenerate_curves_parallel: "The two lines are parallel (distance {distance}) and never cross. Choose two lines that are at an angle to each other.",
  datum_degenerate_curves_skew: "The two lines are skew: they only come as close as {distance} and never cross. Choose two lines that lie in one plane.",
  datum_degenerate_curves_miss:
    "The two curves do not meet: they only come as close as {distance}. Only lines and circles are extended beyond their ends. Choose other curves.",
  datum_degenerate_lines_skew:
    "The two lines are skew (distance {distance} at the closest), so no plane contains both. Choose two lines that cross or are parallel.",
  datum_degenerate_lines_identical: "The two lines lie on top of each other (distance {distance}), so it is open how the plane is to be turned. Choose two different lines.",
  datum_degenerate_axes_nearly_parallel:
    "The two axes are parallel or nearly parallel ({angle}° between them, at least {minimum}° are needed). Choose an axis that differs more.",
};

export default texts;
