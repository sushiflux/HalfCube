// The memory of the export dialog: the format of the last successful export in the preferences, read back checked.
import { describe, expect, it } from "vitest";
import { EXPORT_FORMAT_IDS } from "../../../app/src/files/export-types.ts";
import { createPreferences, type PreferenceStorage } from "../../../app/src/prefs/preferences.ts";
import { isSettingKey, isSettingValue } from "../../../app/src/prefs/setting-keys.ts";
import { lastExportFormatKey, readLastExportFormat, rememberExportFormat } from "../../../app/src/screens/main/export-last-format.ts";

function memoryStorage(): PreferenceStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value), removeItem: (key) => void data.delete(key) };
}

describe("the remembered export format", () => {
  it("is empty at first", () => {
    expect(readLastExportFormat(createPreferences(() => memoryStorage(), ""))).toBeUndefined();
  });

  it("is what the last remember call stored, for every format, and survives a new store over the same storage", () => {
    const storage = memoryStorage();
    for (const format of EXPORT_FORMAT_IDS) {
      rememberExportFormat(format, createPreferences(() => storage, ""));
      expect(readLastExportFormat(createPreferences(() => storage, ""))).toBe(format);
    }
    expect(storage.data.get(lastExportFormatKey)).toBe("bom-csv");
  });

  it("reads a stored text that is no format as nothing", () => {
    const storage = memoryStorage();
    for (const value of ["", "dwg", "3MF", "toString", "__proto__", "step "]) {
      storage.data.set(lastExportFormatKey, value);
      expect({ value, read: readLastExportFormat(createPreferences(() => storage, "")) }).toEqual({ value, read: undefined });
    }
  });

  it("never throws when the storage refuses the write, and keeps the value for the running session", () => {
    const refusing: PreferenceStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => undefined,
    };
    const store = createPreferences(() => refusing, "");
    expect(() => rememberExportFormat("stl", store)).not.toThrow();
    expect(readLastExportFormat(store)).toBe("stl");
  });

  it("uses a key the settings file accepts, with every format as a value", () => {
    expect(isSettingKey(lastExportFormatKey)).toBe(true);
    for (const format of EXPORT_FORMAT_IDS) expect(isSettingValue(format, lastExportFormatKey)).toBe(true);
  });
});
