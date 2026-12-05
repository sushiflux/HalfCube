// German texts of the tools that cut a curve: trim, extend and break. The names, the hints of the status line (also what a click would be refused for,
// before the click) and the titles of the dialog of a refused change. They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts).
// English has to match this shape exactly (en/sketch/modify-cut.ts is typed against it).
const texts = {
  tools: {
    trim: "Stutzen",
    extend: "Dehnen",
    break: "Unterbrechen",
  },
  prompt: {
    trimPick: "Stutzen: auf das Kurvenstück klicken, das wegfallen soll. Es endet dort, wo eine andere Kurve die Kurve schneidet.",
    trimNothing: "Diese Kurve wird von keiner anderen geschnitten, es gibt nichts zu stutzen. Ein Stück wählen, das an eine andere Kurve grenzt.",
    extendPick: "Dehnen: auf das Ende einer Linie oder eines Bogens klicken. Es wird bis zur nächsten Kurve verlängert.",
    extendNothing: "Dieses Ende trifft verlängert auf keine andere Kurve, oder die Kurve hat kein Ende zum Verlängern. Ein anderes Ende wählen.",
    breakPick: "Unterbrechen: auf eine Kurve klicken. Sie wird an den Schnitten mit anderen Kurven in eigene Stücke geteilt.",
    breakNothing: "Diese Kurve wird von keiner anderen geschnitten, es gibt nichts zu unterbrechen. Ein Stück wählen, das an eine andere Kurve grenzt.",
    cutRefusedProjected: "Die projizierte Geometrie der Fläche ist fest und lässt sich nicht ändern.",
    cutRefusedText: "Ein Text lässt sich mit diesem Werkzeug nicht ändern.",
    cutRefusedCopy: "Kopien einer Anordnung lassen sich nicht ändern. Die Quelle ändern, die Kopien folgen.",
    cutRefusedConic: "Die Fülle dieses Kegelschnitts ist eine Formel und würde sich ändern. Die Formel durch einen festen Wert ersetzen.",
    cutRefusedLimit: "In dieser Skizze treffen sich zu viele Kurven, das Werkzeug kann sie nicht auswerten. Kurven entfernen oder die Skizze auf mehrere Skizzen aufteilen.",
    cutRefusedFailed: "Die Stellen, an denen sich die Kurven schneiden, lassen sich nicht berechnen. Eine andere Kurve oder eine einfachere Skizze probieren.",
  },
  reject: {
    trimTitle: "Stutzen nicht möglich",
    trimLead: "Die Kurve wurde nicht gestutzt, die Skizze bleibt unverändert.",
    extendTitle: "Dehnen nicht möglich",
    extendLead: "Die Kurve wurde nicht verlängert, die Skizze bleibt unverändert.",
    breakTitle: "Unterbrechen nicht möglich",
    breakLead: "Die Kurve wurde nicht unterbrochen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-cut": typeof texts;
  }
}
