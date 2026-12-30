// The titles of the commands of the lamps and light groups (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  lamp: {
    create: "Leuchte anbringen",
    set: "Leuchte einstellen",
    rename: "Leuchte umbenennen",
    delete: "Leuchte löschen",
    setTarget: "Leuchte ausrichten",
    setSeat: "Leuchte versetzen",
  },
  light: {
    set: "Licht einstellen",
  },
  lightGroup: {
    create: "Lichtgruppe anlegen",
    rename: "Lichtgruppe umbenennen",
    delete: "Lichtgruppe auflösen",
    add: "Zur Lichtgruppe hinzufügen",
    remove: "Aus der Lichtgruppe nehmen",
    set: "Lichtgruppe einstellen",
    setColor: "Allen in der Lichtgruppe diese Farbe geben",
    setGradient: "Farbverlauf der Lichtgruppe einstellen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    light: typeof texts;
  }
}

export default texts;
