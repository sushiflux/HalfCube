// German texts of the parts that come from a file: why something cannot be done with one of them; put into main.* of the catalogue (core.ts). English has to match
// this shape exactly. {part} is the name of the part, {used} a name out of it.
const texts = {
  linked: {
    content: "„{part}“ kommt aus einer Datei. Ändere es dort oder trenne es von der Datei.",
    into: "„{part}“ kommt aus einer Datei. Du kannst nichts hineinlegen.",
    order: "„{part}“ kommt aus einer Datei. Seine Schritte bleiben zusammen und in ihrer Reihenfolge.",
    marker: "„{part}“ kommt aus einer Datei. Schiebe die Marke davor oder dahinter.",
    formula: "„{used}“ gehört zu „{part}“ aus einer Datei. Nimm einen eigenen Parameter.",
    look: "Das Material gehört zu „{part}“ aus einer Datei. Nimm ein eigenes.",
    link: "„{part}“ kommt aus einer Datei. Du kannst es nur als Ganzes behalten oder löschen.",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    linked: typeof texts;
  }
}

export default texts;
