// German problem texts of reference_unsuitable by reason. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly
// (en/problem/reference.ts is typed against it).
//
// The engine reports a reference that was found but does not fit what the step needs with the one code reference_unsuitable and names the cause in the
// problem's `reason` (protocol Problem.reason); model/problem-variants.ts picks reference_unsuitable_<reason>. A refusal without a reason (a cause the
// engine does not name) says the general sentence of the code (model.problem.reference_unsuitable). The numbers come from the problem's values (angle: degrees,
// model/texts.ts). Every text says what is wrong and what to choose instead, and names no internal id. tests/unit/model/reference-reasons.test.ts holds this
// file to the reasons of the protocol.
const texts = {
  reference_unsuitable_revolve_axis_tilted:
    "Die Achse ist um {angle}° aus der Ebene der Flächen herausgedreht. Eine Drehachse liegt in dieser Ebene oder verläuft parallel zu ihr. Wähle eine andere Achse.",
  reference_unsuitable_chain_empty: "Es ist keine Kurve gewählt. Wähle mindestens eine Kurve oder Kante.",
  reference_unsuitable_chain_gap:
    "Im Pfad klafft eine Lücke: Ein Teil setzt nicht dort an, wo das Teil davor endet. Die Teile müssen der Reihe nach aneinanderstoßen. Wähle den Pfad neu.",
  reference_unsuitable_chain_branch:
    "Mehrere Teile des Pfads treffen sich in einem Punkt, der Pfad verzweigt sich dort. Ein Pfad ist eine einzige Kette ohne Verzweigung. Nimm die überzähligen Teile heraus.",
  reference_unsuitable_chain_curve_twice: "Eine Kurve oder Kante ist zweimal gewählt. Eine Kette nimmt jedes Teil nur einmal. Nimm das doppelte Teil heraus.",
  reference_unsuitable_chain_closed_with_others:
    "Eine geschlossene Kurve, etwa ein Kreis, ist für sich schon eine ganze Kette und lässt sich nicht mit anderen Kurven verbinden. Wähle sie allein oder nimm sie heraus.",
  reference_unsuitable_chain_closed:
    "Die gewählten Kurven schließen sich zu einem Ring. Dieser Schritt braucht offene Kurven mit einem Anfang und einem Ende. Wähle andere Kurven.",
  reference_unsuitable_chain_not_connected:
    "Die gewählten Kurven bilden keine zusammenhängende Kette: Mindestens eine trifft die anderen nicht an einem Ende. Wähle Kurven, die aneinanderstoßen.",
  reference_unsuitable_chain_join_failed: "Der Kern konnte die gewählten Kurven nicht zu einer Kette verbinden. Wähle den Pfad neu.",
  reference_unsuitable_curve_no_length: "Eine gewählte Kurve oder Kante hat keine Länge und taugt hier nicht. Wähle eine andere.",
  reference_unsuitable_curves_not_planar:
    "Die gewählten Kurven liegen nicht in einer Ebene. Eine Rippe oder ein Steg braucht Kurven in einer Ebene, bei Skizzenkurven in der Ebene der Skizze. Wähle Kurven in einer Ebene.",
  reference_unsuitable_curves_in_line:
    "Die gewählten Kurven liegen alle auf einer Geraden, damit bleibt die Ebene der Wand offen. Wähle zusätzlich eine Kurve abseits dieser Linie oder nimm die Kurven aus einer Skizze.",
  reference_unsuitable_curves_two_sketches: "Die gewählten Skizzenkurven stammen aus verschiedenen Skizzen. Nimm alle Skizzenkurven aus einer Skizze.",
  reference_unsuitable_projected_curve_gone:
    "Eine gewählte projizierte Kurve gibt es in der Skizze nicht mehr, etwa weil sich die Kante geändert hat, von der sie stammt. Wähle die Kurve neu.",
  reference_unsuitable_curve3d_pieces:
    "Die gewählte 3D-Kurve besteht aus mehreren Stücken, hier ist aber eine einzelne Kurve nötig. Wähle eine Kurve aus einem Stück.",
  reference_unsuitable_curve3d_separate:
    "Die gewählte 3D-Kurve besteht aus getrennten Teilen, ein Pfad ist aber eine zusammenhängende Kette. Wähle eine Kurve aus einem Zug oder ändere ihre Quellen.",
  reference_unsuitable_curve3d_points_coincide:
    "Punkt {first} und Punkt {second} liegen an derselben Stelle, also kann die Kurve nicht der Reihe nach durch sie laufen. Nimm einen der beiden heraus.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    reference: typeof texts;
  }
}

export default texts;
