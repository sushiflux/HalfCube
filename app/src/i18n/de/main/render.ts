// German texts of the render workspace: the tools, the light, the picture in the view, the strip of pictures and the line in the status bar; put into main.* of the
// catalogue (core.ts). English has to match this shape exactly. What can go wrong while a picture is made is in ../render.ts.
const texts = {
  render: {
    tab: "Bild",
    groupCamera: "Kamera",
    groupLook: "Aussehen",
    // The tools of the tab.
    view: { label: "Ansicht", tip: "Eine gespeicherte Ansicht nehmen", none: "Speichere zuerst eine Ansicht im Browser unter „Ansichten“" },
    format: { label: "Format", tip: "Form des Bildes: quer, quadratisch oder hoch" },
    lens: { label: "Objektiv", tip: "Blickwinkel und Unschärfe" },
    appearance: { label: "Erscheinungsbild", tip: "Farbe und Oberfläche ändern" },
    aspect: { wide: "Quer", classic: "Klassisch", square: "Quadrat", portrait: "Hoch" },
    angle: { label: "Blickwinkel", wide: "Weit", normal: "Normal", tele: "Fern" },
    blur: "Unschärfe hinten",
    onlyInPicture: "Siehst du erst im Bild, nicht am Modell",
    // The button that makes a picture, and its menu.
    start: "Bild rendern",
    startTip: "Startet sofort: {choice}",
    busy: "Es rechnet schon ein Bild",
    noBodies: "Blende zuerst einen Körper ein",
    choose: "Qualität und Größe ändern",
    qualityHeading: "Qualität",
    sizeHeading: "Größe",
    quality: { draft: "Entwurf", standard: "Standard", fine: "Fein", veryFine: "Sehr fein", ultra: "Ultrafein" },
    qualityHint: { draft: "zum Ansehen", standard: "für fast alles", best: "dauert am längsten" },
    size: { small: "HD", fullHd: "Full HD", wqhd: "WQHD", "4k": "4K" },
    measured: "So hat das letzte Bild {time} gedauert.",
    notMeasured: "Wie lange es dauert, steht hier nach dem ersten Bild.",
    // The badge over the view and the frame.
    badge: "Rendern",
    badgeFrame: "Bildausschnitt {format}",
    badgeNote: "Was im Rahmen liegt, kommt aufs Bild",
    // The bar under a picture.
    barLabel: "Bild",
    pictureAlt: "Gerendertes Bild, {name}",
    preparing: "Das Modell wird vorbereitet",
    restSoon: "Restzeit folgt",
    rest: "noch etwa {time}",
    finishing: "Gleich fertig",
    stopping: "Wird abgebrochen",
    seconds: "{n} s",
    minutes: "{n} min",
    hours: "{h} h {n} min",
    cancel: "Abbrechen",
    done: "Fertig",
    saveAs: "Speichern unter…",
    save: "Speichern",
    copy: "Kopieren",
    copied: "Kopiert",
    copyFailed: "Nicht kopiert",
    delete: "Bild löschen",
    deleteTitle: "Bild löschen?",
    deleteText: "Das Bild „{name}“ wird aus dem Projekt gelöscht. Das lässt sich nicht rückgängig machen. Dein Modell bleibt, wie es ist.",
    deleteConfirm: "Löschen",
    stoppedAt: "Abgebrochen bei {percent}",
    stopped: "Abgebrochen",
    failed: "Kein Bild entstanden",
    dismiss: "Meldung schließen",
    smaller: "In {size} rendern",
    // The strip.
    strip: "Bilder",
    model: "Modell",
    empty: "Deine Bilder erscheinen hier.",
    noPicture: "Kein Bild",
    unsaved: "Neue Bilder bleiben nur, wenn du das Projekt speicherst. Die automatische Sicherung enthält sie nicht.",
    // The light.
    light: "Licht",
    reset: "Zurücksetzen",
    moods: "Stimmung",
    mood: { studio: "Studio", window: "Fensterlicht", evening: "Abendsonne", dark: "Dunkel" },
    finer: "Feiner einstellen",
    direction: "Richtung",
    directionTip: "Dreht das Licht um das Modell herum",
    brightness: "Helligkeit",
    shadow: "Schatten",
    shadowWords: { low: "hart", middle: "mittel", high: "weich" },
    warmth: "Lichtfarbe",
    warmthWords: { low: "kühl", middle: "neutral", high: "warm" },
    ground: "Untergrund",
    mirror: "Boden spiegelt",
    noGround: "Ohne Hintergrund gibt es keinen Boden, nur den Schatten",
    transparent: "Ohne Hintergrund",
    transparentTip: "Das Bild wird durchsichtig, nur der Schatten bleibt. Gut für Webseiten und Kataloge.",
    // The status bar.
    running: "Bild entsteht",
    toPicture: "Zum Bild",
    readyElsewhere: "Das Bild ist fertig. Du findest es im Bereich Rendern.",
    failedElsewhere: "Es ist kein Bild entstanden. Warum, steht im Bereich Rendern.",
    cancelled: "Abgebrochen. Das Bild bleibt so, wie es bis dahin war.",
    cancelledEmpty: "Abgebrochen. Es war noch kein Bild da.",
    saved: "Gespeichert als {name}.",
    // The file.
    fileKind: "Bild",
    saveTitle: "Bild speichern",
    filterName: "PNG-Bild",
    saveUnavailable: "Speichern geht nur im Programm",
    // The row of the settings.
    device: {
      label: "Bilder rendern mit",
      auto: "Automatisch",
      cpu: "Nur Prozessor",
      help: "Automatisch nimmt das beste geeignete Gerät.",
      found: "Gefunden: {names}",
      oldDriver: "{name}: Der Treiber ist zu alt. Nötig ist mindestens Version {version}.",
      notUsable: "{name}: Zum Rendern nicht geeignet, oder der Treiber fehlt.",
    },
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    render: typeof texts;
  }
}

export default texts;
