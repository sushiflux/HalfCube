// German texts of the setting "Beim Beenden Abhängigkeiten automatisch setzen" on the sketch page of the settings dialog; put into main.settings of
// the catalogue (core.ts). English has to match this shape exactly (en/main/auto-constrain.ts is typed against it).
const texts = {
  settings: {
    sketchAutoOnFinish: "Beim Beenden Abhängigkeiten automatisch setzen",
    sketchAutoOnFinishHelp:
      "Ein: Beim Beenden werden passende Abhängigkeiten gesetzt (zum Beispiel waagerecht, senkrecht), als eigener Rückgängig-Schritt. Aus: Du setzt sie selbst, zum Beispiel mit „Abhängigkeiten automatisch setzen“.",
  },
  sketch: {
    autoFinishedOne: "Skizze beendet. Eine Abhängigkeit automatisch gesetzt.",
    autoFinishedMany: "Skizze beendet. {count} Abhängigkeiten automatisch gesetzt.",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "auto-constrain": typeof texts;
  }
}

export default texts;
