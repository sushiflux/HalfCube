// German problem texts of the step kind fillet. Put into model.problem of the catalogue (core.ts). English has to match this
// shape exactly (en/problem/fillet.ts is typed against it). {set} and {otherSet} are the positions of sets in the dialog (1 is the first).
const texts = {
  fillet_failed:
    "Satz {set} lässt sich mit diesem Radius nicht abrunden. Die genaue Ursache ließ sich nicht feststellen; meist ist der Radius für eine Fläche neben der Kette zu groß. Wähle in Satz {set} einen kleineren Radius.",
  // The causes the engine can show (protocol Problem.reason). {edge}: the position of the edge among the chosen edges of the set (1 is the first).
  fillet_failed_fillet_narrow:
    "Die {edge}. gewählte Kante in Satz {set} ({edgeLength} lang) lässt sich mit diesem Radius nicht abrunden: Die Rundung braucht neben ihr {reach} Platz, aber auf {narrow} Länge ist eine Fläche dort schmaler. Wähle einen kleineren Radius. Hat der Satz weitere Kanten, gib dieser Kante einen eigenen Satz.",
  fillet_failed_fillet_edge:
    "Die {edge}. gewählte Kante in Satz {set} ({edgeLength} lang) lässt sich mit diesem Radius nicht abrunden. Nimm sie aus dem Satz heraus, oder gib ihr einen eigenen Satz mit kleinerem Radius.",
  fillet_failed_fillet_edges_together:
    "Jede Kante von Satz {set} lässt sich mit diesem Radius allein abrunden, alle zusammen aber nicht: Ihre Rundungen überschneiden sich, oder eine Ecke, an der sie sich treffen, lässt sich nicht füllen (eine Vollrundung über eine ganze Fläche ist nicht möglich). Wähle einen kleineren Radius, oder nimm eine der Kanten heraus.",
  fillet_failed_fillet_gap:
    "Die Rundung von Satz {set} hätte an einer Stelle einen Spalt von {gap} und wurde deshalb verworfen. Wähle in Satz {set} einen kleineren Radius, oder nimm die Kante mit {edgeLength} Länge heraus.",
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
