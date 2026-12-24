// English titles of the commands of the animations (typed against de/commands/animation.ts).
import type { CommandTexts } from "../../types.ts";

const texts: CommandTexts<"animation"> = {
  animation: {
    create: "Make an animation",
    rename: "Rename an animation",
    duplicate: "Duplicate an animation",
    delete: "Delete an animation",
    setStartView: "Set the starting view again",
    addMoves: "Add a move",
    editMoves: "Change several moves at once",
    changeMove: "Change a move",
    deleteMove: "Delete a move",
    retargetMove: "Choose another target for a move",
  },
};

export default texts;
