// The running app's store of the panel arrangement (on the app's preferences: the settings file in the desktop program).
import { preferences } from "../../../prefs/preferences.ts";
import { createPanelLayoutStore, type PanelLayoutStore } from "./panel-store.ts";

export const panelLayoutStore: PanelLayoutStore = createPanelLayoutStore(preferences);
