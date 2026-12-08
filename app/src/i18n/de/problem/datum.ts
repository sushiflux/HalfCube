// German problem texts of the construction steps (plane, axis, point, coordinate system). Put into model.problem of the catalogue (core.ts). English has to
// match this shape exactly (en/problem/datum.ts is typed against it).
//
// The engine reports every refusal "the references give no plane, axis or point" with the one code datum_degenerate and names the cause in the problem's
// `reason` (protocol Problem.reason); model/problem-variants.ts picks datum_degenerate_<reason>. A refusal without a reason says the code's own general
// sentence (model.problem.datum_degenerate). The numbers come from the problem's values: distance and length are lengths in the unit of the document, angle
// and minimum are degrees, fraction is a share of a path, crossing and count are whole numbers (model/texts.ts). Every text says what happened and what to choose
// instead. tests/unit/model/datum-reasons.test.ts holds this file to the reasons of the protocol.
const texts = {
  datum_degenerate_axis_tilted_out_of_plane:
    "Die Achse liegt nicht in der Bezugsebene: Sie ist um {angle}° aus ihr herausgedreht. Wähle eine Achse, die in der Ebene liegt, oder eine andere Ebene.",
  datum_degenerate_axis_beside_plane: "Die Achse liegt nicht in der Bezugsebene: Sie verläuft {distance} neben ihr. Wähle eine Achse, die in der Ebene liegt, oder eine andere Ebene.",
  datum_degenerate_planes_identical: "Die beiden Ebenen liegen an derselben Stelle (Abstand {distance}). Daraus lässt sich nichts bestimmen. Wähle zwei verschiedene Ebenen.",
  datum_degenerate_planes_parallel:
    "Die beiden Ebenen sind parallel (Abstand {distance}), also gibt es keine Gerade, in der sie sich schneiden. Wähle zwei Ebenen, die schräg zueinander stehen.",
  datum_degenerate_points_coincide: "Zwei der drei Punkte liegen an derselben Stelle (nur {distance} auseinander). Wähle drei Punkte an verschiedenen Stellen.",
  datum_degenerate_points_collinear:
    "Die drei Punkte liegen auf einer Linie: Der am weitesten entfernte liegt nur {distance} neben der Linie durch die beiden anderen. Wähle einen Punkt abseits dieser Linie.",
  datum_degenerate_axis_points_coincide:
    "Die beiden Punkte liegen an derselben Stelle (nur {distance} auseinander), daher gibt es keine Richtung für die Achse. Wähle zwei verschiedene Punkte.",
  datum_degenerate_curve_in_plane:
    "Die Kurve liegt in der Ebene. Jeder ihrer Punkte wäre ein Schnittpunkt und keiner der gemeinte. Wähle eine Kurve, die aus der Ebene herausführt, oder eine andere Ebene.",
  datum_degenerate_line_parallel_to_plane: "Die Linie ist parallel zur Ebene (Abstand {distance}) und schneidet sie nie. Wähle eine Linie, die schräg zur Ebene steht.",
  datum_degenerate_curve_misses_plane:
    "Die Kurve trifft die Ebene nicht: Sie kommt ihr nur bis auf {distance} nahe. Nur Linien und Kreise werden über ihre Enden hinaus verlängert. Wähle eine andere Kurve oder Ebene.",
  datum_degenerate_curve_misses_plane_unmeasured:
    "Die Kurve trifft die Ebene nicht. Nur Linien und Kreise werden über ihre Enden hinaus verlängert. Wähle eine andere Kurve oder Ebene.",
  datum_degenerate_crossing_number_too_large: "Du hast Schnittpunkt Nr. {crossing} gewählt, aber es gibt nur {count}. Wähle eine Nummer von 1 bis {count}.",
  datum_degenerate_point_at_curve_centre:
    "Der Punkt liegt in der Mitte eines Kreises oder Bogens, wo jeder Punkt der Kurve gleich nah ist. Dort gibt es kein eindeutiges Lot. Wähle einen Punkt außerhalb der Mitte.",
  datum_degenerate_point_no_foot_on_face:
    "Der Punkt hat kein eindeutiges Lot auf die Fläche. Er liegt auf der Achse einer runden Fläche, in der Mitte einer Kugel, an der Spitze eines Kegels oder hinter dem Rand einer frei geformten Fläche. Wähle einen anderen Punkt.",
  datum_degenerate_path_no_length: "Der Pfad hat keine Länge, daher gibt es auf ihm keine Position. Wähle einen Pfad mit Länge.",
  datum_degenerate_fraction_off_path: "Die Position {fraction} liegt nicht auf dem Pfad. Ein Anteil reicht von 0 (Anfang) bis 1 (Ende). Gib einen Wert dazwischen ein.",
  datum_degenerate_distance_off_path: "Die Position {distance} vom Anfang liegt nicht auf dem Pfad, der {length} lang ist. Gib einen Wert von 0 bis {length} ein.",
  datum_degenerate_position_not_found: "An der gewählten Position ließ sich kein Punkt auf dem Pfad bestimmen. Ändere die Position ein wenig oder wähle einen anderen Pfad.",
  datum_degenerate_plane_perpendicular_to_axis:
    "Die Achse der Fläche steht senkrecht auf der Bezugsebene, daher gibt es keine Richtung, von der aus der Winkel gezählt wird. Wähle eine Bezugsebene, die schräg zur Achse oder parallel zu ihr liegt.",
  datum_degenerate_three_planes_two_parallel:
    "Zwei der drei Ebenen sind parallel oder liegen aufeinander, daher treffen sich die drei nicht in einem Punkt. Wähle drei Ebenen, die alle schräg zueinander stehen.",
  datum_degenerate_three_planes_parallel_to_line:
    "Die drei Ebenen laufen alle parallel zu einer Linie, wie die Seiten eines Prismas, daher treffen sie sich nicht in einem einzelnen Punkt. Wähle drei Ebenen, die sich in einem Punkt schneiden.",
  datum_degenerate_curves_identical: "Die beiden Kurven liegen aufeinander. Jeder ihrer Punkte wäre ein Schnittpunkt und keiner der gemeinte. Wähle zwei verschiedene Kurven.",
  datum_degenerate_curves_parallel: "Die beiden Linien sind parallel (Abstand {distance}) und schneiden sich nie. Wähle zwei Linien, die schräg zueinander stehen.",
  datum_degenerate_curves_skew:
    "Die beiden Linien sind windschief: Sie kommen sich nur bis auf {distance} nahe und schneiden sich nie. Wähle zwei Linien, die in einer Ebene liegen.",
  datum_degenerate_curves_miss:
    "Die beiden Kurven treffen sich nicht: Sie kommen sich nur bis auf {distance} nahe. Nur Linien und Kreise werden über ihre Enden hinaus verlängert. Wähle andere Kurven.",
  datum_degenerate_lines_skew:
    "Die beiden Linien sind windschief (Abstand {distance} an der engsten Stelle), daher gibt es keine Ebene, die beide enthält. Wähle zwei Linien, die sich schneiden oder parallel sind.",
  datum_degenerate_lines_identical:
    "Die beiden Linien liegen aufeinander (Abstand {distance}), daher bleibt offen, wie die Ebene gedreht sein soll. Wähle zwei verschiedene Linien.",
  datum_degenerate_axes_nearly_parallel:
    "Die beiden Achsen sind parallel oder fast parallel ({angle}° dazwischen, mindestens {minimum}° sind nötig). Wähle eine Achse, die deutlicher abweicht.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    datum: typeof texts;
  }
}

export default texts;
