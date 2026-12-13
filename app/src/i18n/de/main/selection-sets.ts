// German texts of the folder "Auswahlsätze" of the browser tree (roadmap 3.7, E152): the node, a set's row, the menu, the questions before replacing and deleting, the
// lines of the status bar and the failures; put into main.sets and main.errors of the catalogue (core.ts). English has to match this shape exactly (en/main/selection-sets.ts).
const texts = {
  sets: {
    node: "Auswahlsätze",
    nodeLabel: "Auswahlsätze, {count}",
    newSet: "Neuer Auswahlsatz",
    baseName: "Auswahlsatz",
    objectOne: "{count} Objekt",
    objectMany: "{count} Objekte",
    add: "Aus der jetzigen Auswahl einen Satz anlegen",
    addNone: "Erst Objekte wählen: ein Satz hält, was jetzt gewählt ist",
    replaceNone: "Erst Objekte wählen: sie ersetzen dann den Inhalt des Satzes",
    rowTip: "{name} · Klick wählt die Objekte, Doppelklick benennt um",
    rowLabel: "Auswahlsatz {name}, {objects}",
    rowLabelMissing: "Auswahlsatz {name}, {have} von {total} Objekten, {missing} fehlen",
    missingTip: "{have} von {total} Objekten: {missing} gibt es nicht mehr im Modell. Der Satz wählt die übrigen und bleibt unverändert, bis du ihn ersetzt oder löschst.",
    replaceAction: "Satz „{name}“ durch die gewählten Objekte ersetzen",
    deleteAction: "Satz „{name}“ löschen (Entf)",
    renameLabel: "Neuer Name des Satzes „{name}“",
    newLabel: "Name des neuen Auswahlsatzes",
    menuLabel: "Auswahlsatz „{name}“",
    menuSelect: "Auswählen",
    menuIsolate: "Isolieren",
    menuHide: "Ausblenden",
    menuHideNone: "Der Satz hat keine ganzen Körper oder Komponenten, die sich ausblenden ließen",
    menuAll: "Alle Vorkommen auswählen",
    menuAllTip: "Erst möglich, wenn Komponenten mehrfach im Modell vorkommen",
    menuReplace: "Auswahl ersetzen…",
    menuRename: "Umbenennen",
    menuDelete: "Löschen…",
    keyF2: "F2",
    keyDelete: "Entf",
    replaceTitle: "Satz „{name}“ ersetzen?",
    replaceText: "Die {old} des Satzes werden durch die {now} ersetzt, die jetzt gewählt sind. Der Name bleibt.",
    replaceUndo: "Mit Strg + Z holst du den alten Inhalt zurück.",
    replaceConfirm: "Ersetzen",
    deleteTitle: "Satz „{name}“ löschen?",
    deleteText: "Nur der Satz wird gelöscht. Die {objects} bleiben im Modell.",
    deleteUndo: "Mit Strg + Z holst du den Satz zurück.",
    deleteConfirm: "Löschen",
    created: "Auswahlsatz „{name}“ angelegt · {objects}",
    createdSkipped: "Auswahlsatz „{name}“ angelegt · {objects} · {skipped} gewählte Dinge fehlen darin (Ursprungsebenen und Konstruktionsgeometrie lassen sich nicht in einem Satz speichern)",
    renamed: "Auswahlsatz umbenannt in „{name}“",
    replaced: "Auswahlsatz „{name}“ ersetzt · jetzt {objects}",
    deleted: "Auswahlsatz „{name}“ gelöscht · Strg + Z holt ihn zurück",
    hidden: "Körper des Auswahlsatzes „{name}“ ausgeblendet · Strg + Z blendet sie wieder ein",
    selected: "Auswahlsatz „{name}“ gewählt · {objects}",
    selectedMissing: "Auswahlsatz „{name}“: {have} von {total} Objekten gewählt, {missing} gibt es nicht mehr · der Satz bleibt unverändert",
    selectBusy: "Auswählen geht gerade nicht: ein Befehl oder eine Skizze ist offen",
    gone: "Diesen Auswahlsatz gibt es nicht mehr",
    busy: "Nicht ausgeführt: Es läuft gerade eine andere Änderung oder ein Dialog · gleich noch einmal versuchen",
  },
  errors: {
    setFullTitle: "Es gibt schon {limit} Auswahlsätze",
    setFullText: "Ein Dokument hält höchstens {limit} Auswahlsätze. Lösche einen, dann kannst du einen neuen anlegen.",
    setCreateTitle: "Der Auswahlsatz konnte nicht angelegt werden",
    setCreateText: "Der Satz wurde nicht angelegt. Die Auswahl und das Modell sind unverändert.",
    setRenameTitle: "Der Auswahlsatz „{name}“ konnte nicht umbenannt werden",
    setReplaceTitle: "Der Auswahlsatz „{name}“ konnte nicht ersetzt werden",
    setDeleteTitle: "Der Auswahlsatz „{name}“ konnte nicht gelöscht werden",
    setHideTitle: "Die Körper des Auswahlsatzes „{name}“ konnten nicht ausgeblendet werden",
    setSelectTitle: "Der Auswahlsatz „{name}“ konnte nicht gewählt werden",
    setEditText: "Der Auswahlsatz und das Modell sind unverändert. Versuche es noch einmal; klappt es wieder nicht, speichere und starte {product} neu.",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "selection-sets": typeof texts;
  }
}

export default texts;
