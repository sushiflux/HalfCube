// German texts of the mouse navigation: the rows of the settings page "Navigation", the questions about a combination that is taken, and the names of the
// straight views a drag leads to. Put into main.* of the catalogue (core.ts). English has to match this shape exactly (en/main/mouse.ts is typed against it).
const texts = {
  mouse: {
    orbit: "Drehen",
    pan: "Verschieben",
    ring: "Ringmenü",
    orbitAlias: "Maus Maustaste Maustasten Kombination Ansicht drehen Kamera Orbit belegen",
    panAlias: "Maus Maustaste Maustasten Kombination Ansicht schieben Kamera Pan belegen",
    ringAlias: "Maus Maustaste Maustasten Kombination rechte Maustaste belegen",
    buttons: {
      Left: "linke Maustaste",
      Middle: "mittlere Maustaste",
      Right: "rechte Maustaste",
      Back: "Zurück-Maustaste",
      Forward: "Vor-Maustaste",
    },
    buttonsShort: {
      Left: "Links",
      Middle: "Mitte",
      Right: "Rechts",
      Back: "Zurück",
      Forward: "Vor",
    },
    noHold: "keine Taste",
    quoted: "„{name}“",
    holdLabel: "Dazu halten",
    buttonLabel: "Maustaste",
    holdMenu: "{action}: Taste, die dazu gehalten wird, jetzt {value}",
    buttonMenu: "{action}: Maustaste, jetzt {value}",
    change: "Ändern",
    changeName: "{action} ändern, jetzt {value}",
    recording: "Taste halten und Maustaste drücken …",
    recordingHint: "Esc bricht ab",
    recordingLabel: "Nimmt die nächste Maustaste für {action} auf, allein oder mit gehaltener Taste. Esc bricht ab.",
    reset: "Zurücksetzen",
    resetName: "{action} zurücksetzen auf {value}",
    resetNone: "{action} entspricht der Vorgabe",
    orbitHelp: "Mit {step} dreht die Ansicht in 15°-Schritten. Kurz vor einer geraden Ansicht losgelassen, rückt sie genau gerade.",
    altLeft: "Für Mäuse ohne Mitteltaste geht auch Alt + linke Maustaste.",
    panHelp: "Für Mäuse ohne Mitteltaste geht auch Alt + Umschalt + linke Maustaste.",
    ringHelp: "In der 3D-Ansicht gedrückt halten öffnet es. Ein kurzer Klick mit der rechten Maustaste öffnet weiter das Kontextmenü.",
    mouseHelp: "{orbit} dreht die Ansicht, {pan} verschiebt sie, das Mausrad zoomt.",
    // Combinations that cannot be given: said under the row, the recording goes on.
    refused: {
      left: "Die linke Maustaste allein wählt aus und zieht. Halte eine Taste dazu oder nimm eine andere Maustaste.",
      ringLeft: "Das Ringmenü geht nicht mit der linken Maustaste. Nimm die mittlere, die rechte oder eine Zusatztaste.",
      key: "{key} geht nicht: {reason}",
      arrows: "Die Pfeiltasten bewegen die Markierung in Listen und der Zeitleiste.",
      many: "Es lässt sich nur eine Taste dazu halten.",
      unsupported: "Diese Taste lässt sich nicht dazu halten.",
      invalidButton: "Diese Maustaste lässt sich nicht belegen.",
    },
    // Combinations something else has: the question with the way out.
    swapTitle: "{combination} ist schon belegt",
    swapText: "Damit geht bisher „{other}“. Nach dem Tauschen gilt: „{action}“ {combination}, „{other}“ {old}.",
    swapButton: "Tauschen",
    overlapTitle: "{combination} übernehmen?",
    overlapButton: "Übernehmen",
    overlap: {
      selectCtrl: "Strg mit der linken Maustaste nimmt Teile aus der Auswahl heraus. Ein Klick macht das weiter; nur Ziehen bewegt dann die Ansicht, statt einen Auswahlrahmen aufzuziehen.",
      selectShift: "Umschalt mit der linken Maustaste nimmt Teile zur Auswahl dazu. Ein Klick macht das weiter; nur Ziehen bewegt dann die Ansicht, statt einen Auswahlrahmen aufzuziehen.",
      seeThrough: "AltGr zeigt die Durchsicht, solange du die Taste hältst. Beides passiert dann zugleich: Körper sind durchsichtig, während sich die Ansicht bewegt.",
      historyBack: "Diese Maustaste holt die vorherige Ansicht zurück. Das geht danach nur noch mit Alt + Pfeil links.",
      historyForward: "Diese Maustaste holt die nächste Ansicht. Das geht danach nur noch mit Alt + Pfeil rechts.",
      altOrbit: "Damit dreht die Ansicht bisher auch, für Mäuse ohne Mitteltaste. Danach verschiebt sie sich.",
      command: "Die Taste {key} startet bisher {commands}. Solange sie zur Maus gehört, startet sie keinen Befehl. Beim Zurücksetzen kommt sie wieder.",
    },
    stepNote: "Die 15°-Schritte liegen dann auf {step}.",
    // The point the view turns around.
    pivot: "Drehpunkt",
    pivotAuto: "Passt sich an",
    pivotPointer: "Unter der Maus",
    pivotTarget: "Mitte der Ansicht",
    pivotAutoHelp: "Ist das ganze Teil zu sehen, dreht sich die Ansicht um seine Mitte, sonst um die Stelle unter dem Mauszeiger.",
    pivotPointerHelp: "Die Ansicht dreht sich um die Stelle des Körpers, auf die du beim Anfassen zeigst.",
    pivotTargetHelp: "Die Ansicht dreht sich immer um ihre eigene Mitte.",
    // The straight view a release leads to ("→ Vorne").
    goal: {
      front: "Vorne",
      frontRight: "Vorne rechts",
      right: "Rechts",
      backRight: "Hinten rechts",
      back: "Hinten",
      backLeft: "Hinten links",
      left: "Links",
      frontLeft: "Vorne links",
      above: "{side} oben",
      below: "{side} unten",
      sketch: "Skizzenebene",
      straight: "Gerade",
    },
    // Earlier views.
    previous: "Vorherige Ansicht",
    next: "Nächste Ansicht",
    previousNone: "Es gibt keine vorherige Ansicht.",
    nextNone: "Es gibt keine nächste Ansicht.",
    previousKeys: "Alt + ←",
    nextKeys: "Alt + →",
    historyAlias: "Ansicht zurück Kamera Maus Zurück-Taste",
    viewsPlace: "3D-Ansicht",
    previousFixed: "Vorherige Ansicht, auch mit der Zurück-Taste der Maus",
    nextFixed: "Nächste Ansicht, auch mit der Vor-Taste der Maus",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    mouse: typeof texts;
  }
}

export default texts;
