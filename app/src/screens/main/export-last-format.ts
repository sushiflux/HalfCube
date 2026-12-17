// The format of the last successful export, kept in the program's preferences (the same store as the theme and the welcome screen) so the export
// dialog can start with it. Only the format is kept: no path, no file name, nothing of the document. The value is read back as plain text and
// checked by the model of the dialog (startFormat in export-model.ts), so a stored text that is no format any more changes nothing.
import { isExportFormat, type ExportFormatId } from "../../files/export-types.ts";
import { preferences, type Preferences } from "../../prefs/preferences.ts";

/** The key in the settings file. It must also be listed in prefs/setting-keys.ts (a unit test keeps the two lists equal). */
export const lastExportFormatKey = "export.lastFormat";

/** The stored format, or undefined when nothing is stored or the text is not a format the export knows. */
export function readLastExportFormat(store: Pick<Preferences, "get"> = preferences): ExportFormatId | undefined {
  const value = store.get(lastExportFormatKey);
  return isExportFormat(value) ? value : undefined;
}

/** Remembers the format of a file that was written. Never throws: a store that refuses the write keeps the value for the running session. */
export function rememberExportFormat(format: ExportFormatId, store: Pick<Preferences, "set"> = preferences): void {
  store.set(lastExportFormatKey, format);
}
