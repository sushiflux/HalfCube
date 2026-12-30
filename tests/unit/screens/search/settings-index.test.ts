// The settings entries of the command search against the settings dialog itself: every row the dialog's sources declare is in the index and every indexed row
// is declared there, so a new row (or a removed one) cannot be forgotten. The labels are checked in both languages.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogues, lookup } from "../../../../app/src/i18n/core.ts";
import { LINE_STYLE_IDS } from "../../../../app/src/prefs/line-styles-schema.ts";
import { graphicsOptionRows } from "../../../../app/src/screens/main/graphics-options.ts";
import { lineRowTestId } from "../../../../app/src/screens/main/lines-settings-model.ts";
import { SETTINGS_INDEX, SETTINGS_TAB_LABEL } from "../../../../app/src/screens/main/search/settings-index.ts";
import { settingsTabs } from "../../../../app/src/screens/main/url-state.ts";

const SOURCES = ["app/src/screens/main/SettingsDialog.tsx", "app/src/screens/main/InterfaceScaleRow.tsx", "app/src/screens/main/MouseRows.tsx", "app/src/screens/main/GraphicsSettings.tsx", "app/src/screens/main/SavedStepsRow.tsx", "app/src/screens/main/render/RenderDeviceRow.tsx", "app/src/updates/UpdatesSettings.tsx", "app/src/screens/main/LinesSettings.tsx", "app/src/screens/main/KeysSettings.tsx", "app/src/print/PrintSettings.tsx", "app/src/screens/main/drawing/output/DrawingSettings.tsx"];
/** Rows of the dialog that show a state or open a window and are no setting the user can change. */
const NOT_SETTINGS = new Set(["setting-update-news", "setting-update-version", "setting-graphics-individual"]);

const declared = (): Set<string> => {
  const found = new Set<string>();
  for (const file of SOURCES) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(/\b(?:testId|data-testid)="(setting-[a-z-]+)"/g)) found.add(m[1]!);
  }
  // The page "Darstellung → Linien" has one row per line type in its list.
  for (const id of LINE_STYLE_IDS) found.add(lineRowTestId(id));
  for (const row of graphicsOptionRows) found.add(`setting-graphics-${row.name}`);
  for (const skip of NOT_SETTINGS) found.delete(skip);
  return found;
};

describe("the settings index", () => {
  it("lists exactly the rows the settings dialog declares", () => {
    expect([...new Set(SETTINGS_INDEX.map((e) => e.row))].sort()).toEqual([...declared()].sort());
  });

  it("has unique ids and one name for every tab", () => {
    expect(new Set(SETTINGS_INDEX.map((e) => e.id)).size).toBe(SETTINGS_INDEX.length);
    expect(Object.keys(SETTINGS_TAB_LABEL).sort()).toEqual([...settingsTabs].sort());
    for (const entry of SETTINGS_INDEX) expect(settingsTabs).toContain(entry.tab);
  });

  it("only the options of the folded graphics section are marked as inside it", () => {
    for (const entry of SETTINGS_INDEX) expect(entry.insideGraphicsSection === true).toBe(entry.row.startsWith("setting-graphics-") && entry.row !== "setting-graphics-quality");
  });

  it("every label exists in German and English", () => {
    for (const lang of ["de", "en"] as const) {
      for (const entry of SETTINGS_INDEX) expect(lookup(catalogues[lang], entry.label), `${lang} ${entry.label}`).toBeTruthy();
      for (const key of Object.values(SETTINGS_TAB_LABEL)) expect(lookup(catalogues[lang], key), `${lang} ${key}`).toBeTruthy();
    }
  });
});
