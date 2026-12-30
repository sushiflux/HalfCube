// Words of the tolerance frames, datum letters and surface signs on a sheet.
const texts = {
  drawingSymbols: {
    menu: {
      frame: "Form und Lage",
      frameNote: "Toleranzrahmen mit Pfeil",
      datum: "Bezug",
      datumNote: "Bezugsbuchstabe mit Dreieck",
      surface: "Oberfläche",
      surfaceNote: "Oberflächenzeichen mit Rauheit",
    },
    pick: {
      frame: "Klick die Linie an, auf die der Rahmen zeigt",
      datum: "Klick die Linie an, die der Bezug ist",
      surface: "Klick die Linie der Fläche an",
      reattach: "Klick die Linie an, an die das Zeichen neu gehängt wird",
    },
    sign: {
      straightness: "Geradheit",
      flatness: "Ebenheit",
      roundness: "Rundheit",
      cylindricity: "Zylinderform",
      lineProfile: "Linienform",
      surfaceProfile: "Flächenform",
      parallelism: "Parallelität",
      perpendicularity: "Rechtwinkligkeit",
      angularity: "Neigung",
      position: "Position",
      concentricity: "Koaxialität",
      symmetry: "Symmetrie",
      runout: "Lauf",
      totalRunout: "Gesamtlauf",
    },
    card: {
      chooseSign: "Zeichen wählen",
      sign: "Zeichen",
      value: "Wert",
      round: "Runde Zone (⌀)",
      datums: "Bezüge",
      datumNumber: "Bezug {number}",
      letter: "Buchstabe",
      target: "Pfeil zeigt auf",
      face: "Fläche",
      axis: "Achse oder Mitte",
      process: "Verfahren",
      any: "beliebig",
      removed: "mit Abtrag",
      kept: "ohne Abtrag",
      says: "Angabe",
      text: "freier Text",
      roughness: "Rauheit in µm",
      form: "Zeichenform",
      newForm: "nach ISO 21920-1",
      oldForm: "ältere Form",
      delete: "Löschen",
      lost: "Die Linie, auf die das Zeichen zeigte, gibt es nicht mehr. Es wird nicht gedruckt.",
      reattach: "Neu anhängen",
      changed: "Die Linie ist jetzt anders lang. Passt das Zeichen noch?",
      confirm: "Bestätigen",
      noSize: "An dieser Linie steht kein Maß. Setze eines oder wähle „Fläche“. Solange wird das Zeichen nicht gedruckt.",
      unknown: "Der Körper dieser Linie wurde nicht berechnet. Das Zeichen wird nicht gedruckt.",
      badNumber: "Gib eine Zahl über 0 ein.",
      badLetter: "Ein oder zwei Großbuchstaben von A bis Z.",
    },
    hint: {
      datumMissing: "{sign} braucht einen Bezug.",
      datumNotNeeded: "{sign} kommt ohne Bezug aus.",
      datumUnknown: "Auf der Zeichnung fehlt das Bezugszeichen {letters}.",
      letterTwice: "Ein zweites Bezugszeichen heißt auch {letter}.",
    },
    mark: {
      frame: "Toleranzrahmen {sign} {value}",
      datum: "Bezug {letter}",
      surface: "Oberflächenzeichen {value}",
      end: "Ende auf der Linie",
    },
    notice: {
      lostOne: "Die Linie, auf die 1 Zeichen zeigt, gibt es nicht mehr.",
      lostMany: "Die Linien, auf die {count} Zeichen zeigen, gibt es nicht mehr.",
      changedOne: "1 Zeichen zeigt auf eine geänderte Linie.",
      changedMany: "{count} Zeichen zeigen auf geänderte Linien.",
      unknownOne: "1 Zeichen wird nicht gedruckt: Sein Körper wurde nicht berechnet.",
      unknownMany: "{count} Zeichen werden nicht gedruckt: Ihr Körper wurde nicht berechnet.",
      noSizeOne: "1 Zeichen für eine Achse wird nicht gedruckt: Dort steht kein Maß.",
      noSizeMany: "{count} Zeichen für Achsen werden nicht gedruckt: Dort stehen keine Maße.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    drawingSymbols: typeof texts;
  }
}

export default texts;
