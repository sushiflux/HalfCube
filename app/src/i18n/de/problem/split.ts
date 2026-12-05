// German problem texts of the step kind split. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly (en/problem/split.ts is typed against it).
const texts = {
  split_misses: "Das Werkzeug schneidet nichts ({refs}). Wähle ein Werkzeug, das den Körper oder die Flächen durchquert.",
  split_pieces_changed: "Die Teilung ergibt jetzt eine andere Zahl von Körpern als zuvor. Öffne den Schritt zum Bearbeiten und bestätige ihn mit OK.",
  silhouette_none: "Auf den gewählten Flächen gibt es aus dieser Richtung keine Umrisslinie ({refs}). Wähle eine andere Richtung oder andere Flächen.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    split: typeof texts;
  }
}

export default texts;
