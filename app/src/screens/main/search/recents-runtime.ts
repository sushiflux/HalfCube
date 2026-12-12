// The running app's list of recently used commands (on the app's preferences: the settings file in the desktop program).
import { preferences } from "../../../prefs/preferences.ts";
import { createRecents, type Recents } from "./recents.ts";

export const recents: Recents = createRecents(preferences);
