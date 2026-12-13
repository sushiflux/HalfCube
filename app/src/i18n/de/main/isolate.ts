// German texts of isolating in the browser tree (roadmap 3.7, E152): the button at the end of a row, the bar under the heading, the status line and the failures; put
// into main.isolate and main.errors of the catalogue (core.ts). English has to match this shape exactly (en/main/isolate.ts is typed against it).
const texts = {
  isolate: {
    button: "Isolieren: nur {name} zeigen",
    buttonEnd: "Isolierung beenden",
    buttonLabel: "{name} isolieren",
    buttonEndLabel: "Isolierung von {name} beenden",
    barLabel: "Isolierung",
    barText: "Isoliert:",
    endButton: "Beenden",
    endTip: "Isolierung beenden (Esc)",
    status: "Isoliert:",
    statusHiddenOne: "{count} Körper ausgeblendet, die Augen bleiben, wie sie sind",
    statusHiddenMany: "{count} Körper ausgeblendet, die Augen bleiben, wie sie sind",
    statusLeave: "Esc beendet",
    gone: "Isolierung beendet: „{name}“ gibt es nicht mehr",
    notFound: "„{name}“ gibt es nicht mehr, es gibt nichts zu isolieren",
    notFoundSet: "Der Satz „{name}“ hat nichts mehr, was sich isolieren ließe",
  },
  errors: {
    isolateTitle: "„{name}“ konnte nicht isoliert werden",
    isolateText: "Das Isolieren ist nicht gelungen. Das Modell und die Augen im Baum sind unverändert.",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    isolate: typeof texts;
  }
}

export default texts;
