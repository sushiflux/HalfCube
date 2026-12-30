// German texts of the workspaces (design, animation, render and drawing): the button at the start of the toolbar and its menu, the locks, the animation's
// tab, timeline and keys; put into main.* of the catalogue (core.ts). English has to match this shape exactly.
const texts = {
  workspace: {
    label: "Arbeitsbereich",
    buttonTip: "Arbeitsbereich: {name}",
    design: "Konstruktion",
    designHint: "Skizzieren und Teile bauen",
    animation: "Animation",
    animationHint: "Teile in Bewegung zeigen",
    render: "Rendern",
    renderHint: "Ein Bild wie ein Foto machen",
    drawing: "Zeichnung",
    drawingHint: "Ein Blatt mit Maßen zum Weitergeben",
    // Why something cannot be done in the animation workspace: tooltips, menu entries, the status line.
    locked: "Geht in der Konstruktion",
    // Why the workspace cannot be changed now.
    lockedSketch: "Erst die Skizze beenden",
    lockedCommand: "Erst den Befehl bestätigen oder abbrechen",
    tabMove: "Bewegen",
    groupTemplates: "Vorlagen",
    groupAdd: "Dazu",
    timeline: "Zeitleiste der Animation",
    timelineEmpty: "Klick ein Teil an und bewege es, oder nimm eine Vorlage.",
    // The keys of the animation on the settings page "Tastatur".
    keyScope: "Animation",
    keyScopeTip: "Gilt in der Animation",
    keyGroup: "Animation",
    keyPlay: "Abspielen oder anhalten",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    workspace: typeof texts;
  }
}

export default texts;
