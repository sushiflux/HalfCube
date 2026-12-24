// German titles of the commands of the animations (commands.animation.*).
const texts = {
  animation: {
    create: "Animation anlegen",
    rename: "Animation umbenennen",
    duplicate: "Animation verdoppeln",
    delete: "Animation löschen",
    setStartView: "Anfang der Ansicht neu setzen",
    addMoves: "Bewegung hinzufügen",
    editMoves: "Mehrere Bewegungen auf einmal ändern",
    changeMove: "Bewegung ändern",
    deleteMove: "Bewegung löschen",
    retargetMove: "Anderes Ziel für eine Bewegung wählen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    animation: typeof texts;
  }
}

export default texts;
