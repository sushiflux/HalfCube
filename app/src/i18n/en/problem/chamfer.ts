// English problem texts of the step kind chamfer (typed against de/problem/chamfer.ts).
import type { ProblemTexts } from "../../types.ts";

const texts: ProblemTexts<"chamfer"> = {
  chamfer_failed: "The edges cannot be chamfered with the distance {distance}, for example because it is too large for a face next to them or because the chamfers of neighbouring edges run into each other. Choose a smaller distance.",
  chamfer_chain_shared:
    "Set {set} and set {otherSet} reach the same chain of smoothly continuing edges. A chamfer always runs along the whole chain, and a chain has one set of values: put the edges of the chain into one set.",
};

export default texts;
