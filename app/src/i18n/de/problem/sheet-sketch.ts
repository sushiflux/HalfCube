// German texts for what a sketch on a sheet of a drawing cannot hold (model/problem-variants.ts picks them) and which views cannot carry one.
// Put into model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/sheet-sketch.ts is typed against it).
const texts = {
  sheet_sketch_elements: "Die Skizze hätte dann {sheetElements} Punkte und Linien. Auf einem Blatt sind es höchstens {allowed}. Lösche etwas, oder beginne eine zweite Skizze.",
  sheet_sketch_constraints: "Die Skizze hätte dann {sheetConstraints} Abhängigkeiten und Maße. Auf einem Blatt sind es höchstens {allowed}. Lösche etwas, oder beginne eine zweite Skizze.",
  sheet_sketch_sheet_full: "Auf diesem Blatt hängt schon zu viel am Teil: Es gehen höchstens {allowed} Bezüge, Maße und andere Skizzen zählen mit. Lösche etwas, oder nimm ein zweites Blatt.",
  sheet_sketch_drawing_full: "In dieser Zeichnung hängt schon zu viel am Teil: Es gehen höchstens {allowed} Bezüge auf allen Blättern zusammen. Lösche etwas, oder beginne eine zweite Zeichnung.",
  sheet_sketch_formula: "In einer Skizze auf dem Blatt gehen nur einfache Zahlen, keine Formeln. Gib das Ergebnis ein.",
  sheet_sketch_extent: "Die Skizze würde {extent} weit reichen. Auf einem Blatt geht es höchstens bis {allowed}.",
  sheet_sketch_other: "Das geht in einer Skizze auf dem Blatt nicht. Hier gibt es Linien, Kreise und Bögen mit ihren üblichen Abhängigkeiten und Maßen.",
  sheet_sketch_on_pictorial: "An einem Schrägbild kann keine Skizze hängen, weil die Längen dort verkürzt sind. Nimm eine gerade Ansicht, zum Beispiel die Draufsicht.",
  sheet_sketch_on_exploded: "An einer Explosionsansicht kann keine Skizze hängen. Nimm eine gerade Ansicht, zum Beispiel die Draufsicht.",
  sheet_sketch_on_shortened: "An einer gekürzten Ansicht kann keine Skizze hängen, weil ein Stück des Teils fehlt. Zeige die Ansicht erst wieder ganz.",
  sheet_sketch_on_bent: "An einem abgeknickten Schnitt kann keine Skizze hängen. Nimm einen geraden Schnitt oder eine andere Ansicht.",
  sheet_sketch_edges_left_out: "Diese Ansicht hat {count} Kanten und Ecken, zu viele zum Auswählen. Die Skizze kann nur an denen hängen, die sie schon benutzt.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    "sheet-sketch": typeof texts;
  }
}

export default texts;
