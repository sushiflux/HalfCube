// German texts of the analysis kind "centerOfMass"; put into main.analysis of the catalogue (core.ts): its name and sentence in the menu (kind, kindHint), the
// sentence under its properties (hint) and, under mass, the words of its marks, its values and its properties. English has to match this shape exactly
// (en/main/analysis-centerOfMass.ts is typed against it). With a material on every body the point is the centre of mass (the mass is shown and the inertia is
// in mass units); as long as one body has none, every body weighs the same, so the point is the centre of the volume and the texts say so and name the bodies.
const texts = {
  analysis: {
    kind: { centerOfMass: "Schwerpunkt" },
    kindHint: { centerOfMass: "Zeigt den Schwerpunkt der Körper, einzeln und zusammen: mit Material den Massenschwerpunkt, sonst den Volumenschwerpunkt" },
    hint: { centerOfMass: "Haben alle Körper ein Material, ist es der Massenschwerpunkt mit der Dichte jedes Materials. Sonst wird mit gleicher Dichte für alle gerechnet: der Volumenschwerpunkt. Verborgene Körper zählen nicht mit." },
    mass: {
      // The text beside a mark in the 3D view.
      cardBody: "Volumenschwerpunkt · {name}",
      cardTotal: "Volumenschwerpunkt gesamt · {count} Körper",
      cardBodyMass: "Massenschwerpunkt · {name}",
      cardTotalMass: "Massenschwerpunkt gesamt · {count} Körper",
      massLine: "Masse {mass} {unit}",
      coordinates: "X {x} · Y {y} · Z {z} {unit}",
      volumeLine: "Volumen {volume} {unit}",
      // The settings.
      showValues: "Werte in der Ansicht",
      showEach: "Auch jeden Körper einzeln",
      showInertia: "Trägheit und Hauptachsen",
      // The values under the settings, and what the copy button puts on the clipboard.
      valuesHeading: "Werte",
      copy: "Werte kopieren",
      noValues: "Zu diesem Ziel gibt es noch keine Werte.",
      totalHeading: "Gesamt · {count} Körper",
      volume: "Volumen",
      reportTitle: "Volumenschwerpunkt (gleiche Dichte für alle Körper): {name}",
      reportTitleMass: "Massenschwerpunkt (mit dem Material jedes Körpers): {name}",
      // Why the point is the centre of the volume: the bodies without a material (the names, as many as fit) or none of them has one.
      volumeBecause: "Volumenschwerpunkt, weil ohne Material: {names}",
      volumeBecauseNone: "Volumenschwerpunkt, weil kein Körper ein Material hat",
      inertiaHeading: "Trägheit um den Volumenschwerpunkt, Dichte 1",
      inertiaHeadingMass: "Trägheit um den Massenschwerpunkt in {unit}",
      principalHeading: "Hauptträgheitsmomente",
      axis: "Achse {x} · {y} · {z}",
      // The same word before the three numbers in the copied table.
      axisWord: "Achse",
      symmetryTwo: "Zwei Momente sind gleich: Jede Achse in ihrer Ebene ist eine Hauptachse.",
      symmetryAll: "Alle drei Momente sind gleich: Jede Achse ist eine Hauptachse.",
      skippedHeading: "Ohne Massedaten, nicht mitgerechnet",
      reasonMesh: "Netzkörper ohne geschlossene Oberfläche",
      reasonNoData: "Die Engine liefert für diesen Körper keine Massedaten",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "analysis-centerOfMass": typeof texts;
  }
}

export default texts;
