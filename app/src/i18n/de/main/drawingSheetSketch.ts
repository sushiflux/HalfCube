// Words of the sketches on a sheet: where a new one goes, the open one and what is chosen of a finished one.
const texts = {
  drawingSheetSketch: {
    name: "Skizze {number}",
    menu: "Skizze",
    menuNote: "Auf eine Ansicht klicken oder daneben",
    badge: "Skizze in Bearbeitung",
    place: {
      view: "an der {view}",
      section: "am {view}",
      paper: "auf dem Papier",
      viewTag: "An der {view}",
      sectionTag: "Am {view}",
      paperTag: "Auf dem Papier",
    },
    pick: {
      hint: "Klick auf eine Ansicht oder daneben aufs Papier",
      canvas: "Wohin mit der Skizze? Pfeile wählen die Ansicht oder das Papier, Enter beginnt.",
      pictorial: "„{view}“ zeigt das Teil schräg. Die Skizze kommt aufs Papier.",
      exploded: "„{view}“ zeigt die Teile auseinandergezogen. Die Skizze kommt aufs Papier.",
      shortened: "„{view}“ lässt ein Stück weg. Die Skizze kommt aufs Papier.",
      bent: "„{view}“ folgt einer abknickenden Schnittlinie. Die Skizze kommt aufs Papier.",
    },
    thing: "{name}. Enter wählt sie, noch einmal Enter öffnet sie.",
    bar: {
      edit: "Bearbeiten",
      wide: "Breit",
      dashed: "Gestrichelt",
      showDimensions: "Maße mitdrucken",
      delete: "Skizze löschen",
    },
    // In the small bar while the dimensions are shown: how many cannot be, such as a distance of 0.
    undrawn: "Maße ohne Länge, nicht gezeichnet: {count}",
    // The state "fully defined" in the palette of the sketch.
    fullWhy: "Jede Linie liegt fest.",
    helpersOnly: "Nur Hilfslinien oder Punkte, wird nicht gedruckt",
    table: "Zeichentisch mit offener Skizze. Pfeile bewegen den Zeiger, mit Umschalt weiter, Enter klickt dort. Plus und Minus zoomen, 0 zeigt das ganze Blatt.",
    notices: {
      lost: "{view}: Eine Kante, an der eine Skizze hängt, gibt es nicht mehr. Die Skizze ist rot und wird nicht gedruckt.",
      unknown: "{view}: Der Körper zu einer Skizze ist gerade nicht berechnet. Die Skizze wird nicht gedruckt.",
      unsolved: "{view}: Eine Skizze passt nicht mehr zu den Kanten, an denen sie hängt. Sie ist rot und wird nicht gedruckt.",
      noView: "{view}: Diese Ansicht kann keine Skizze mehr tragen. Die Skizze ist noch da, wird aber nicht gezeichnet.",
    },
  },
};

export default texts;

declare module "../../types.ts" {
  interface MainMessages {
    drawingSheetSketch: typeof texts;
  }
}
