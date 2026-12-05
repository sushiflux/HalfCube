// English problem texts of the step kind fillet (typed against de/problem/fillet.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"fillet"> = {
  fillet_failed:
    "Set {set} cannot be rounded with this radius: the radius is too large for a face next to the chain, or two fillets would meet in the middle of a face (a full round over a whole face is not possible). Choose a smaller radius in set {set}.",
  fillet_sets_failed:
    "Each set can be rounded on its own, but not all of them together: the fillets of two sets overlap, or a corner where they meet cannot be filled. Choose smaller radii.",
  fillet_chain_shared:
    "Set {set} and set {otherSet} reach the same chain of edges that join each other smoothly. A chain belongs to exactly one set: take its edge out of one of the two sets.",
  fillet_loop_radius:
    "The edges of set {set} form a closed chain. On a closed chain the radius at its start and at its end is the same: make the two equal or choose a constant radius.",
  fillet_edge_unsuitable:
    "Set {set} has an edge where two faces join smoothly. There is nothing to round there: take the edge out of the set.",
};

export default texts;
