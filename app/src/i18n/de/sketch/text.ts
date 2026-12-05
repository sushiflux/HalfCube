// German texts of the text tool: its name, its prompts, the words of its dialog and of every problem the dialog names while the user types.
// They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/text.ts is
// typed against it).

const texts = {
  tools: {
    text: "Text",
  },
  prompt: {
    textPlace: "Text: Startpunkt der Grundlinie setzen. Ziehen legt die Richtung fest.",
    textForm: "Text eingeben und Enter drücken. Ein Klick in die Skizze setzt ihn neu, Esc verwirft ihn.",
  },
  reject: {
    textTitle: "Text nicht übernommen",
    textLead: "Der Text wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
  text: {
    title: "Text einfügen",
    dialogLabel: "Text in die Skizze einfügen",
    close: "Fenster „Text“ schließen",
    text: "Text",
    textLabel: "Der Text der Skizze, eine Zeile",
    textPlaceholder: "Text eingeben",
    font: "Schrift",
    fontLabel: "Schrift des Textes",
    weight: "Schriftstärke",
    weightLabel: "Schriftstärke, ganze Zahl von 100 bis 900",
    height: "Schrifthöhe",
    heightLabel: "Höhe der Großbuchstaben (Einheit: {unit})",
    heightTip: "Die Höhe der Großbuchstaben. Kleinbuchstaben und Zeichen mit Unterlänge richten sich danach.",
    hint: "Breite {width}. Ein Klick in die Skizze setzt den Text neu, Ziehen dreht ihn.",
    problem: {
      weightEmpty: "Gib eine Schriftstärke ein, eine ganze Zahl von {min} bis {max}.",
      weightInteger: "„{text}“ ist keine Schriftstärke. Erlaubt ist eine ganze Zahl von {min} bis {max}.",
      weightRange: "Die Schriftstärke {weight} liegt außerhalb von {min} bis {max}.",
      heightEmpty: "Gib die Höhe der Großbuchstaben ein.",
      heightZero: "Die Höhe darf nicht 0 sein. Sie ist die Höhe der Großbuchstaben.",
      heightNotPositive: "Die Höhe muss größer als 0 sein.",
      emptyText: "Gib den Text ein.",
      lineBreak: "Ein Text ist eine einzelne Zeile. Zeilenumbrüche sind nicht möglich.",
      noOutline: "Der Text enthält nur Leerzeichen. Er braucht mindestens ein sichtbares Zeichen.",
      quotedChar: "„{char}“",
      missingGlyphOne: "Die Schrift {font} hat kein Zeichen für {chars}. Entferne es oder wähle eine andere Schrift.",
      missingGlyphMany: "Die Schrift {font} hat keine Zeichen für {chars}. Entferne sie oder wähle eine andere Schrift.",
      tooWide: "Der Text wäre {width} lang. Das Modell erlaubt höchstens {allowed}. Kürze den Text oder verkleinere die Höhe.",
      tooManyOutlines: "Der Text hat zu viele Umrisse: Die Skizze hätte mit ihm {count} Punkte, Kurven und Umrisssegmente, erlaubt sind {allowed}. Kürze den Text.",
      fontsLoading: "Die Schriften werden geladen …",
      fontsFailed: "Die Schriften konnten nicht geladen werden: {message}",
      refused: "Der Text ist nicht möglich: {message}",
    },
  },
};

declare module "../../types.ts" {
  interface SketchMessages {
    text: typeof texts;
  }
}

export default texts;
