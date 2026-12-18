// The one store of the manual panel of this window (help-store.ts), on the program's preferences and the address.
import { preferences } from "../prefs/preferences.ts";
import { patchUrl, readUrlState } from "../screens/main/url-state.ts";
import { createHelpStore } from "./help-store.ts";

export const helpStore = createHelpStore({
  preferences,
  initialAnchor: readUrlState().help,
  persistAnchor: (anchor) => patchUrl({ help: anchor }),
});
