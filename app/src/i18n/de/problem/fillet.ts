// German problem texts of the step kind fillet. Put into model.problem of the catalogue (core.ts). English has to match this
// shape exactly (en/problem/fillet.ts is typed against it). {set} and {otherSet} are the positions of sets in the dialog (1 is the first).
const texts = {
  fillet_failed:
    "Satz {set} lässt sich mit diesem Radius nicht abrunden: Der Radius ist für eine Fläche neben der Kette zu groß, oder zwei Rundungen träfen sich mitten auf einer Fläche (eine Vollrundung über eine ganze Fläche ist nicht möglich). Wähle in Satz {set} einen kleineren Radius.",
  fillet_sets_failed:
    "Jeder Satz lässt sich allein abrunden, alle zusammen aber nicht: Die Rundungen zweier Sätze überschneiden sich, oder eine Ecke, an der sie sich treffen, lässt sich nicht füllen. Wähle kleinere Radien.",
  fillet_chain_shared:
    "Satz {set} und Satz {otherSet} erreichen dieselbe Kette glatt aneinander anschließender Kanten. Eine Kette gehört zu genau einem Satz: Nimm ihre Kante aus einem der beiden Sätze heraus.",
  fillet_loop_radius:
    "Die Kanten von Satz {set} bilden eine geschlossene Kette. Auf einer geschlossenen Kette ist der Radius an ihrem Anfang und an ihrem Ende derselbe: Gleiche die beiden an oder wähle einen gleichbleibenden Radius.",
  fillet_edge_unsuitable:
    "In Satz {set} ist eine Kante, an der zwei Flächen glatt ineinander übergehen. Dort gibt es nichts abzurunden: Nimm die Kante aus dem Satz heraus.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    fillet: typeof texts;
  }
}

export default texts;
