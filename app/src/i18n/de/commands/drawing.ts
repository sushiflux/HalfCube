// German titles of the commands of the technical drawings (commands.drawing.*).
const texts = {
  drawing: {
    create: "Zeichnung anlegen",
    rename: "Zeichnung umbenennen",
    delete: "Zeichnung löschen",
    setWay: "Art der Bemaßung ändern",
    setPaper: "Papierformat ändern",
    setScale: "Maßstab der Zeichnung ändern",
    setSight: "Sichtkanten festlegen",
    setGrain: "Laufrichtung des Dekors festlegen",
    setTitle: "Schriftfeld und Hinweise ändern",
    setLogo: "Logo im Schriftfeld ändern",
    setProjection: "Projektionsmethode festlegen",
    view: {
      add: "Ansicht hinzufügen",
      remove: "Ansicht entfernen",
      move: "Ansicht verschieben",
      set: "Ansicht einstellen",
      section: "Schnitt anlegen",
      editSection: "Schnittlinie ändern",
      detail: "Einzelheit anlegen",
      editDetail: "Einzelheit ändern",
      shorten: "Ansicht kürzen",
      addAuxiliary: "Hilfsansicht anlegen",
      setHalf: "Halbschnitt einstellen",
      addBrokenOut: "Ausbruch anlegen",
      editBrokenOut: "Ausbruch ändern",
      removeBrokenOut: "Ausbruch entfernen",
      addExploded: "Explosionsansicht anlegen",
      setExplode: "Explosionsansicht einstellen",
      setBreaks: "Brüche der Ansicht festlegen",
    },
    whole: "Nicht schneiden",
    sheet: {
      add: "Blatt hinzufügen",
      remove: "Blatt entfernen",
      rename: "Blatt umbenennen",
      move: "Blatt verschieben",
      addExploded: "Blatt mit Explosionsansicht anlegen",
    },
    parts: {
      make: "Stückliste anlegen",
      accept: "Änderungen der Stückliste annehmen",
      edit: "Zeile der Stückliste ändern",
    },
    balloon: {
      add: "Fehlende Nummern setzen",
      move: "Nummer verschieben",
      delete: "Nummer löschen",
    },
    callout: {
      add: "Notiz hinzufügen",
      edit: "Notiz ändern",
      delete: "Notiz löschen",
    },
    symbol: {
      add: "Zeichen hinzufügen",
      set: "Zeichen ändern",
      confirm: "Zeichen bestätigen",
      delete: "Zeichen löschen",
    },
    centre: {
      add: "Mittellinie hinzufügen",
      delete: "Mittellinie löschen",
    },
    shape: {
      add: "Form zeichnen",
      set: "Form ändern",
      delete: "Form löschen",
    },
    sketch: {
      create: "Skizze auf dem Blatt beginnen",
      edit: "Skizze auf dem Blatt bearbeiten",
      set: "Linien der Skizze ändern",
      delete: "Skizze auf dem Blatt löschen",
    },
    picture: {
      add: "Bild auf das Blatt setzen",
      set: "Bild ändern",
      delete: "Bild löschen",
    },
    revision: {
      add: "Änderung eintragen",
      set: "Eintrag der Änderungstabelle ändern",
      delete: "Eintrag der Änderungstabelle löschen",
    },
    revisionMark: {
      add: "Änderungsmarke setzen",
      set: "Änderungsmarke ändern",
      delete: "Änderungsmarke löschen",
    },
    holeTable: {
      add: "Lochtabelle hinzufügen",
      move: "Lochtabelle verschieben",
      confirm: "Geänderte Bohrungen annehmen",
      removeRow: "Bohrung aus der Lochtabelle nehmen",
      delete: "Lochtabelle löschen",
    },
    dimension: {
      add: "Maß hinzufügen",
      move: "Maß verschieben",
      set: "Maß beschriften",
      delete: "Maß löschen",
      reattach: "Bezug eines Maßes neu wählen",
      confirm: "Geänderte Maße annehmen",
      renew: "Automatische Maße neu erzeugen",
      angle: "Winkel messen",
      thickness: "Dicke messen",
      setTolerance: "Toleranz eines Maßes ändern",
      copyTolerance: "Toleranz übertragen",
      addChain: "Kettenmaße hinzufügen",
      addBaseline: "Bezugsmaße hinzufügen",
      addChamfer: "Fase bemaßen",
      addOrdinate: "Koordinatenmaße hinzufügen",
    },
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    drawing: typeof texts;
  }
}

export default texts;
