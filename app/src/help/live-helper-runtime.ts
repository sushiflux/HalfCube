// The one store of the live helper of this window (live-helper-store.ts), on the program's preferences.
import { preferences } from "../prefs/preferences.ts";
import { createHelperStore } from "./live-helper-store.ts";

export const helperStore = createHelperStore(preferences);
