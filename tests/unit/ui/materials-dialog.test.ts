// The drawn part of the dialog "Materialien verwalten" and the colour picker, rendered to static markup (no browser in the unit tests): the two tabs and their lists in two groups, the chosen
// row, a library entry that is read-only (inputs read-only, sliders disabled, the note says so), an entry of the document that is not, the live marks of a wrong name, density or percentage
// (aria-invalid plus the words, the message line's room the same with and without a message), the empty states, the footer buttons and their reasons, and every word of the picker's messages
// fitting the two reserved lines in both languages. The pointer and the keyboard in a real window are in tests/e2e.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Appearance, Body, HalfCubeDocument, PhysicalMaterial } from "../../../app/src/document/types.ts";
import { FIELD_TINT_ERROR_SHARE, FIELD_TINT_SHARE, contrastRatio, mixOverSurface } from "../../../app/src/theme/contrast.ts";
import { modes, themes } from "../../../app/src/theme/themes.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { MaterialLibrary } from "../../../app/src/materials/types.ts";
import { appearanceRows, materialRows, type EntryRow, type MaterialsFilter, type MaterialsTab } from "../../../app/src/screens/main/materials-model.ts";

// The components are loaded through variable paths: the node project of the tests has no JSX setting, Vitest compiles the files itself.
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ path)) as T;
const { MaterialsView, MaterialsFooter, rowLabel } = await load<{ MaterialsView: ComponentType<Record<string, unknown>>; MaterialsFooter: ComponentType<Record<string, unknown>>; rowLabel: (t: Translate, row: EntryRow, comma: boolean) => string }>(
  "../../../app/src/screens/main/MaterialsDialog.tsx",
);
const { ColourPicker } = await load<{ ColourPicker: ComponentType<Record<string, unknown>> }>("../../../app/src/ui/colour-picker/ColourPicker.tsx");

beforeAll(() => i18n.setLanguage("de"));

const de: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const en: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);

const source = { title: "Test data sheet", url: "https://example.org/sheet.pdf", accessed: "2026-12-05", note: "Made up." };
const library: MaterialLibrary = {
  version: 1,
  appearances: [
    { key: "blue", name: { de: "Blau", en: "Blue" }, baseColor: "#336699", metalness: 0, roughness: 0.5, source },
    { key: "brass", name: { de: "Messing poliert", en: "Brass polished" }, baseColor: "#e0b64a", metalness: 1, roughness: 0.2, source },
  ],
  materials: [
    { key: "stuff", name: { de: "Stoff", en: "Stuff" }, density: 1.24, source },
    { key: "brass", name: { de: "Messing", en: "Brass" }, density: 8.47, source },
  ],
};
const body = (id: string, extra: Partial<Body> = {}): Body => ({ id, name: `Körper ${id}`, createdBy: "f1", visible: true, ...extra });
const material = (id: string, extra: Partial<PhysicalMaterial> = {}): PhysicalMaterial => ({ id, name: `Stoff ${id}`, density: 7.85, source: "custom", ...extra });
const appearance = (id: string, extra: Partial<Appearance> = {}): Appearance => ({ id, name: `Look ${id}`, baseColor: "#e8741f", metalness: 0.1, roughness: 0.5, source: "custom", ...extra });

function document(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc" });
  return {
    ...base,
    components: [{ id: "root", name: "Teil", bodies: [body("b1", { material: "x1", appearance: "y2" }), body("b2", { material: "x1" })] }],
    materials: [material("x1", { density: 2.7 })],
    appearances: [appearance("y2", { name: "Eigenes Orange" }), appearance("y3", { name: "Blau (Kopie)", baseColor: "#336699", source: "library", libraryId: "blue" })],
  };
}

const noop = () => undefined;
const actions = Object.fromEntries(
  ["onTab", "onFilter", "onQuery", "onResetFilter", "onSelect", "onName", "onNameApply", "onNameRevert", "onDensity", "onDensityApply", "onDensityRevert", "onColour", "onColourCommit", "onSurface", "onSurfaceCommit", "onSurfaceText", "onSurfaceApply", "onSurfaceRevert"].map(
    (k) => [k, noop],
  ),
);

interface Options {
  tab?: MaterialsTab;
  filter?: MaterialsFilter;
  query?: string;
  selectedKey?: string | null;
  drafts?: Record<string, string>;
}
function view(o: Options = {}): string {
  const tab = o.tab ?? "appearance";
  const doc = document();
  const rows = tab === "appearance" ? appearanceRows(doc, library, "de") : materialRows(doc, library, "de");
  return renderToStaticMarkup(
    createElement(MaterialsView, { tab, filter: o.filter ?? "all", query: o.query ?? "", rows, selectedKey: o.selectedKey ?? null, drafts: o.drafts ?? {}, decimalComma: true, actions }),
  );
}
const count = (html: string, needle: string): number => html.split(needle).length - 1;
const attrOf = (html: string, testId: string, attr: string): string | null => {
  const tag = new RegExp(`<[^>]*data-testid="${testId}"[^>]*>`).exec(html)?.[0];
  return tag ? (new RegExp(`${attr}="([^"]*)"`).exec(tag)?.[1] ?? null) : null;
};

describe("the lists", () => {
  it("shows the appearances in two groups with their counts, one row each, the library after the document", () => {
    const html = view();
    expect(count(html, 'role="option"')).toBe(4);
    expect(html).toContain('role="listbox"');
    expect(html.indexOf('data-testid="materials-group-document"')).toBeLessThan(html.indexOf('data-testid="materials-group-library"'));
    expect(html).toMatch(/Im Dokument<span[^>]*>2<\/span>/);
    expect(html).toMatch(/Bibliothek<span[^>]*>2<\/span>/);
    expect(html).toContain("Eigenes Orange");
    expect(html).toContain("Messing poliert");
    // A ball in front of each name, and the values under the name.
    expect(count(html, "<canvas")).toBeGreaterThanOrEqual(4);
    expect(html).toContain("Metallisch 10 % · Rauheit 50 %");
    expect(html).toContain("Metallisch 100 % · Rauheit 20 %");
  });

  it("marks the entries the user made with the Eigene tag and shows how many bodies use an entry", () => {
    const html = view();
    expect(html).toMatch(/Eigenes Orange[\s\S]*?Eigene<\/span>/);
    expect(html).toContain("1 Körper");
  });

  it("gives every row a name for screen readers that carries its values and where it comes from", () => {
    const doc = document();
    const rows = appearanceRows(doc, library, "de");
    expect(rowLabel(de, rows[0]!, true)).toBe("Eigenes Orange, Metallisch 10 %, Rauheit 50 %, Eigene");
    expect(rowLabel(de, rows[1]!, true)).toBe("Blau (Kopie), Metallisch 10 %, Rauheit 50 %, Aus Bibliothek");
    expect(rowLabel(de, rows[3]!, true)).toBe("Messing poliert, Metallisch 100 %, Rauheit 20 %, Bibliothek");
    const mat = materialRows(doc, library, "de");
    expect(rowLabel(de, mat[0]!, true)).toBe("Stoff x1, Dichte 2,7 g/cm³, Eigene");
    expect(rowLabel(en, materialRows(doc, library, "en")[1]!, false)).toBe("Stuff, density 1.24 g/cm³, Library");
  });

  it("has one Tab stop in the list (the chosen row, else the first) and the rest reachable by the arrow keys", () => {
    const none = view();
    expect(count(none, 'tabindex="0" data-key')).toBe(1);
    expect(attrOf(none, "materials-row-doc:y2", "tabindex")).toBe("0");
    const chosen = view({ selectedKey: "lib:brass" });
    expect(attrOf(chosen, "materials-row-lib:brass", "tabindex")).toBe("0");
    expect(attrOf(chosen, "materials-row-doc:y2", "tabindex")).toBe("-1");
    expect(attrOf(chosen, "materials-row-lib:brass", "aria-selected")).toBe("true");
    expect(attrOf(chosen, "materials-row-doc:y2", "aria-selected")).toBe("false");
  });

  it("draws the chosen row with the thin accent line at its left edge", () => {
    const html = view({ selectedKey: "doc:y2" });
    const row = html.slice(html.indexOf('data-testid="materials-row-doc:y2"'));
    expect(row.slice(0, 600)).toContain("w-[3px] bg-primary");
    expect(view()).not.toMatch(/data-testid="materials-row-doc:y2"[^>]*>(<span aria-hidden="true" class="absolute inset-y-0 left-0 w-\[3px\] bg-primary)/);
  });

  it("filters: Im Dokument has no library group, Bibliothek no document group, Eigene only the own entries", () => {
    const docOnly = view({ filter: "document" });
    expect(docOnly).toContain('materials-group-document"');
    expect(docOnly).not.toContain('materials-group-library"');
    expect(count(docOnly, 'role="option"')).toBe(2);
    const libOnly = view({ filter: "library" });
    expect(libOnly).not.toContain('materials-group-document"');
    expect(count(libOnly, 'role="option"')).toBe(2);
    const own = view({ filter: "own" });
    expect(count(own, 'role="option"')).toBe(1);
    expect(own).toContain("Eigenes Orange");
    expect(own).not.toContain("Blau (Kopie)");
  });

  it("searches by name and says so in the empty state, with a way back", () => {
    expect(count(view({ query: "mess" }), 'role="option"')).toBe(1);
    const none = view({ query: "zzz" });
    expect(none).toContain('data-testid="materials-empty"');
    expect(none).toContain("Nichts gefunden für „zzz“");
    expect(none).toContain('data-testid="materials-empty-reset"');
    const ownNone = renderToStaticMarkup(
      createElement(MaterialsView, { tab: "physical", filter: "own", query: "", rows: [], selectedKey: null, drafts: {}, decimalComma: true, actions }),
    );
    expect(ownNone).toContain("Noch keine eigenen Einträge");
    const allEmpty = renderToStaticMarkup(
      createElement(MaterialsView, { tab: "physical", filter: "all", query: "", rows: [], selectedKey: null, drafts: {}, decimalComma: true, actions }),
    );
    expect(allEmpty).toContain("Das Dokument hat noch keinen Eintrag");
    expect(allEmpty).not.toContain("materials-empty-reset");
  });

  it("has the filter bar with all four choices and the search with its clear button, and tabs as a tablist", () => {
    const html = view({ filter: "library" });
    for (const f of ["all", "document", "library", "own"]) expect(html).toContain(`data-testid="materials-filter-${f}"`);
    expect(attrOf(html, "materials-filter-library", "aria-checked")).toBe("true");
    expect(html).toContain('role="tablist"');
    expect(attrOf(html, "materials-tab-appearance", "aria-selected")).toBe("true");
    expect(attrOf(html, "materials-tab-physical", "aria-selected")).toBe("false");
    expect(html).toContain('data-testid="materials-search"');
    expect(html).toContain('placeholder="Darstellungen suchen"');
    expect(view({ tab: "physical" })).toContain('placeholder="Materialien suchen"');
  });
});

describe("the physical list", () => {
  it("has the columns name, density, source and use, the density with the German comma, and the library values", () => {
    const html = view({ tab: "physical" });
    for (const word of ["Name", "Dichte [g/cm³]", "Quelle", "Nutzung"]) expect(html).toContain(word);
    expect(html).toContain("2,7");
    expect(html).toContain("1,24");
    expect(html).toContain("8,47");
    expect(count(html, 'role="option"')).toBe(3);
    expect(html).toContain("2 Körper");
  });
});

describe("the panel of an appearance", () => {
  it("shows the two preview fields on a light and a dark ground with their words, whether or not something is chosen", () => {
    for (const html of [view(), view({ selectedKey: "doc:y2" })]) {
      expect(html).toContain('data-testid="materials-preview-light"');
      expect(html).toContain('data-testid="materials-preview-dark"');
      expect(html).toContain("Hell");
      expect(html).toContain("Dunkel");
    }
    expect(view()).toContain("Keine Vorschau, nichts gewählt");
    expect(view({ selectedKey: "doc:y2" })).toContain("Vorschau von Eigenes Orange auf hellem Grund");
    expect(view()).toContain("Nichts gewählt");
  });

  it("lets an entry of the document be changed: the name field is a field, the colour picker and the surface sliders take input", () => {
    const html = view({ selectedKey: "doc:y2" });
    expect(attrOf(html, "materials-name", "aria-label")).toBe("Name von Eigenes Orange");
    expect(html).toContain('value="Eigenes Orange"');
    expect(attrOf(html, "materials-name", "readonly")).toBeNull();
    expect(attrOf(html, "materials-colour-hex", "value")).toBe("#E8741F");
    expect(attrOf(html, "materials-colour-hex", "readonly")).toBeNull();
    expect(Number(attrOf(html, "materials-colour-h-slider", "aria-valuenow"))).toBeCloseTo(25.4, 0);
    expect(attrOf(html, "materials-colour-h-slider", "aria-valuetext")).toBe("25 Grad");
    expect(attrOf(html, "materials-colour-s-slider", "aria-valuetext")).toBe("87 Prozent");
    expect(attrOf(html, "materials-colour-v-slider", "aria-valuetext")).toBe("91 Prozent");
    expect(attrOf(html, "materials-metalness-slider", "aria-valuetext")).toBe("10 Prozent");
    expect(attrOf(html, "materials-roughness-slider", "aria-valuetext")).toBe("50 Prozent");
    expect(attrOf(html, "materials-colour-h-slider", "aria-disabled")).toBeNull();
    expect(attrOf(html, "materials-colour-h-field", "aria-label")).toBe("Farbton in Grad");
    expect(attrOf(html, "materials-metalness-field", "value")).toBe("10");
    expect(html).toContain("Im Dokument, eigener Eintrag. 1 Körper nutzt sie.");
  });

  it("shows a copy from the library as such and says how many bodies use it", () => {
    const html = view({ selectedKey: "doc:y3" });
    expect(html).toContain("Im Dokument, aus der Bibliothek kopiert. Kein Körper nutzt sie.");
    expect(attrOf(html, "materials-name", "readonly")).toBeNull();
  });

  it("shows a library entry read-only: the note says so, the name is no field, the picker and the sliders are disabled", () => {
    const html = view({ selectedKey: "lib:brass" });
    expect(html).toContain("Bibliothek, schreibgeschützt. Zum Ändern „Kopieren“ wählen.");
    expect(attrOf(html, "materials-name", "value")).toBeNull();
    expect(html).toMatch(/data-testid="materials-name"[^>]*>Messing poliert</);
    for (const id of ["materials-colour-h", "materials-colour-s", "materials-colour-v", "materials-metalness", "materials-roughness"]) {
      expect(attrOf(html, `${id}-slider`, "aria-disabled")).toBe("true");
      expect(attrOf(html, `${id}-slider`, "tabindex")).toBe("-1");
      expect(attrOf(html, `${id}-field`, "readonly")).not.toBeNull();
      expect(attrOf(html, `${id}-field`, "tabindex")).toBe("-1");
    }
    expect(attrOf(html, "materials-colour-hex", "readonly")).not.toBeNull();
    expect(attrOf(html, "materials-colour-hex", "tabindex")).toBe("-1");
    expect(attrOf(html, "materials-colour-hex", "value")).toBe("#E0B64A");
    expect(attrOf(html, "materials-metalness-field", "value")).toBe("100");
    expect(attrOf(html, "materials-colour", "data-disabled")).not.toBeNull();
  });

  it("gives every slider a role, a range, a value and a name for screen readers", () => {
    const html = view({ selectedKey: "doc:y2" });
    expect(count(html, 'role="slider"')).toBe(5);
    expect(attrOf(html, "materials-colour-h-slider", "aria-valuemax")).toBe("360");
    expect(attrOf(html, "materials-colour-s-slider", "aria-valuemax")).toBe("100");
    expect(attrOf(html, "materials-colour-h-slider", "aria-label")).toBe("Farbton");
    expect(attrOf(html, "materials-roughness-slider", "tabindex")).toBe("0");
  });
});

describe("a wrong text is marked as you type, and the room of its message is the same without one", () => {
  it("marks an empty or a taken name with aria-invalid and says why, in full", () => {
    const empty = view({ selectedKey: "doc:y2", drafts: { name: "" } });
    expect(attrOf(empty, "materials-name", "aria-invalid")).toBe("true");
    expect(attrOf(empty, "materials-name", "aria-describedby")).toBe("materials-name-message");
    expect(empty).toContain("Der Name fehlt.");
    const taken = view({ selectedKey: "doc:y2", drafts: { name: "blau (kopie)" } });
    expect(attrOf(taken, "materials-name", "aria-invalid")).toBe("true");
    expect(taken).toContain("Der Name „blau (kopie)“ ist schon vergeben.");
    const fine = view({ selectedKey: "doc:y2", drafts: { name: "Orange, matt" } });
    expect(attrOf(fine, "materials-name", "aria-invalid")).toBe("false");
    expect(attrOf(fine, "materials-name", "aria-describedby")).toBeNull();
    expect(fine).not.toContain("schon vergeben");
    // Its own name is never "taken".
    expect(attrOf(view({ selectedKey: "doc:y2", drafts: { name: "Eigenes Orange" } }), "materials-name", "aria-invalid")).toBe("false");
  });

  it("marks a percentage that is no whole number or out of range and says so in the one line of the surface section", () => {
    const text = view({ selectedKey: "doc:y2", drafts: { metalness: "abc" } });
    expect(attrOf(text, "materials-metalness-field", "aria-invalid")).toBe("true");
    expect(attrOf(text, "materials-roughness-field", "aria-invalid")).toBe("false");
    expect(text).toContain("Keine Zahl: bitte eine Zahl wie 12,5 eingeben.");
    const range = view({ selectedKey: "doc:y2", drafts: { roughness: "101" } });
    expect(attrOf(range, "materials-roughness-field", "aria-invalid")).toBe("true");
    expect(range).toContain("Außerhalb des Bereichs: 101 liegt nicht zwischen 0 und 100.");
    expect(attrOf(view({ selectedKey: "doc:y2", drafts: { metalness: "100" } }), "materials-metalness-field", "aria-invalid")).toBe("false");
    expect(attrOf(view({ selectedKey: "doc:y2", drafts: { metalness: "90,5" } }), "materials-metalness-field", "aria-invalid")).toBe("true");
  });

  it("marks a density outside the rule of the document, with the rule and the value", () => {
    const check = (density: string) => view({ tab: "physical", selectedKey: "doc:x1", drafts: { density } });
    expect(attrOf(check("0"), "materials-density", "aria-invalid")).toBe("true");
    expect(check("0")).toContain("Zu klein: Die Dichte muss größer als 0 sein.");
    expect(check("30")).toContain("Zu groß: 30 g/cm³; erlaubt sind höchstens 25 g/cm³.");
    expect(check("abc")).toContain("Keine Zahl");
    expect(attrOf(check("25"), "materials-density", "aria-invalid")).toBe("false");
    expect(attrOf(check("8,47"), "materials-density", "aria-invalid")).toBe("false");
    // Nothing typed yet (an untouched or emptied field): calm.
    expect(attrOf(check(""), "materials-density", "aria-invalid")).toBe("false");
  });

  it("keeps the room of every message line the same with and without a message", () => {
    const messageBox = (html: string, id: string): string => new RegExp(`<div id="${id}"[^>]*class="([^"]*)"`).exec(html)?.[1] ?? "";
    const quiet = view({ selectedKey: "doc:y2" });
    const loud = view({ selectedKey: "doc:y2", drafts: { name: "", metalness: "x" } });
    for (const id of ["materials-name-message", "materials-surface-message", "materials-colour-message"]) {
      expect(messageBox(quiet, id)).toContain("h-9");
      expect(messageBox(quiet, id)).toBe(messageBox(loud, id));
    }
    const phys = (drafts: Record<string, string>) => view({ tab: "physical", selectedKey: "doc:x1", drafts });
    expect(messageBox(phys({}), "materials-density-message")).toContain("h-9");
    expect(messageBox(phys({}), "materials-density-message")).toBe(messageBox(phys({ density: "0" }), "materials-density-message"));
    // The messages are announced politely and selectable.
    expect(quiet).toContain('role="status" aria-live="polite"');
  });
});

describe("the panel of a material", () => {
  it("shows the density with its unit, the source and the use, a library entry's source in full, and the density locked for it", () => {
    const own = view({ tab: "physical", selectedKey: "doc:x1" });
    expect(attrOf(own, "materials-density", "value")).toBe("2,7");
    expect(attrOf(own, "materials-density", "aria-label")).toBe("Dichte in Gramm pro Kubikzentimeter");
    expect(own).toContain("g/cm³");
    expect(own).toContain("Eigener Eintrag, ohne Quelle");
    expect(own).toContain("2 Körper");
    expect(own).toContain("Im Dokument, eigener Eintrag. 2 Körper bestehen daraus.");
    const lib = view({ tab: "physical", selectedKey: "lib:brass" });
    expect(attrOf(lib, "materials-density", "value")).toBe("8,47");
    expect(attrOf(lib, "materials-density", "readonly")).not.toBeNull();
    expect(lib).toContain("Test data sheet (2026-12-05) - Made up.");
    expect(lib).toContain("Bibliothek, schreibgeschützt");
    expect(view({ tab: "physical" })).toContain("Wähle links ein Material.");
  });
});

describe("the footer", () => {
  const footer = (selected: EntryRow | null): string => renderToStaticMarkup(createElement(MaterialsFooter, { tab: "appearance", selected, onAdd: noop, onCopy: noop, onDelete: noop, onClose: noop }));
  const rows = appearanceRows(document(), library, "de");

  it("has Hinzufügen, Kopieren, Löschen and the one filled button Fertig", () => {
    const html = footer(rows[0]!);
    for (const id of ["materials-add", "materials-copy", "materials-delete", "materials-close"]) expect(html).toContain(`data-testid="${id}"`);
    expect(attrOf(html, "materials-close", "data-variant")).toBe("primary");
    expect(attrOf(html, "materials-delete", "data-variant")).toBe("destructiveOutline");
    expect(attrOf(html, "materials-add", "data-variant")).toBe("neutral");
    expect(count(html, 'data-variant="primary"')).toBe(1);
  });

  it("lets an entry of the document be copied and deleted, with what they do in the tooltip", () => {
    const html = footer(rows[0]!);
    expect(attrOf(html, "materials-copy", "aria-disabled")).toBeNull();
    expect(attrOf(html, "materials-delete", "aria-disabled")).toBeNull();
    expect(html).toContain('data-tip="Löscht „Eigenes Orange“ aus dem Dokument"');
    expect(html).toContain('data-tip="Kopiert „Eigenes Orange“ ins Dokument, dort lässt sich die Kopie ändern"');
  });

  it("lets a library entry be copied but not deleted, and says why", () => {
    const html = footer(rows[3]!);
    expect(attrOf(html, "materials-copy", "aria-disabled")).toBeNull();
    expect(attrOf(html, "materials-delete", "aria-disabled")).toBe("true");
    expect(html).toContain("Bibliothekseinträge lassen sich nicht löschen, nur kopieren.");
  });

  it("disables Kopieren and Löschen while nothing is chosen, with the reason, and keeps Hinzufügen on", () => {
    const html = footer(null);
    expect(attrOf(html, "materials-copy", "aria-disabled")).toBe("true");
    expect(attrOf(html, "materials-delete", "aria-disabled")).toBe("true");
    expect(attrOf(html, "materials-add", "aria-disabled")).toBeNull();
    expect(count(html, "Erst einen Eintrag wählen.")).toBeGreaterThanOrEqual(2);
  });
});

describe("the colour picker on its own", () => {
  const picker = (value: string, extra: Record<string, unknown> = {}): string => renderToStaticMarkup(createElement(ColourPicker, { value, onChange: noop, onCommit: noop, ...extra }));

  it("shows the three sliders, the number fields and the hex text of the colour (capitals, as typed in the mockup)", () => {
    const html = picker("#e8741f");
    expect(attrOf(html, "colour-h-field", "value")).toBe("25");
    expect(attrOf(html, "colour-s-field", "value")).toBe("87");
    expect(attrOf(html, "colour-v-field", "value")).toBe("91");
    expect(attrOf(html, "colour-hex", "value")).toBe("#E8741F");
    expect(attrOf(html, "colour-hex", "aria-invalid")).toBe("false");
  });

  it("shows black and white with the right values and keeps the sliders in range", () => {
    const black = picker("#000000");
    expect([attrOf(black, "colour-h-field", "value"), attrOf(black, "colour-s-field", "value"), attrOf(black, "colour-v-field", "value")]).toEqual(["0", "0", "0"]);
    const white = picker("#ffffff");
    expect([attrOf(white, "colour-h-field", "value"), attrOf(white, "colour-s-field", "value"), attrOf(white, "colour-v-field", "value")]).toEqual(["0", "0", "100"]);
    expect(attrOf(picker("#ff0000"), "colour-h-slider", "aria-valuenow")).toBe("0");
    expect(attrOf(picker("#0000ff"), "colour-h-slider", "aria-valuenow")).toBe("240");
  });

  it("can be disabled (a library entry): read-only fields, sliders out of the Tab order", () => {
    const html = picker("#336699", { disabled: true });
    expect(attrOf(html, "colour-hex", "readonly")).not.toBeNull();
    expect(attrOf(html, "colour-h-slider", "aria-disabled")).toBe("true");
  });

  it("carries a prefix for its test ids", () => {
    expect(picker("#336699", { testId: "line" })).toContain('data-testid="line-hex"');
  });
});

describe("the words of the picker and the dialog", () => {
  it("say their message in both languages, and every message of a field fits the two reserved lines (at most 94 characters) with a long value", () => {
    for (const t of [de, en]) {
      const messages = [
        t("steps.materials.colour.hexChar", { char: "ß" }),
        t("steps.materials.colour.hexShort", { current: 5 }),
        t("steps.materials.colour.hexLong", { current: 12 }),
        t("rules.notANumber"),
        t("rules.outOfRange", { value: 1000000, min: 0, max: 360 }),
        t("steps.materials.nameEmpty"),
        t("steps.materials.densityTooSmall"),
        t("steps.materials.densityTooBig", { value: 1000000, max: 25 }),
        t("steps.materials.nameTaken", { name: "Messing" }),
      ];
      for (const m of messages) {
        expect(m.length).toBeLessThanOrEqual(94);
        expect(m).not.toMatch(/\{[a-z]+\}/);
      }
    }
  });

  it("have the same keys in both languages for the whole group", () => {
    const keys = (node: unknown, prefix = ""): string[] =>
      typeof node === "object" && node !== null ? Object.entries(node).flatMap(([k, v]) => keys(v, `${prefix}${k}.`)) : [prefix];
    const deKeys = keys((catalogues.de.steps as Record<string, unknown>).materials).sort();
    expect(deKeys.length).toBeGreaterThan(80);
    expect(keys((catalogues.en.steps as Record<string, unknown>).materials).sort()).toEqual(deKeys);
  });
});

describe("the colours of the dialog in every theme, light and dark", () => {
  // The pairs the dialog and the picker draw: text on the surfaces of the list and the panel, the chosen row, the tinted fields, the frames of the fields and of the tag, the message in the error colour.
  const cases = themes.flatMap((theme) => modes.map((mode) => ({ theme, mode, tokens: theme.tokens[mode] })));

  it("has all seven themes in both modes", () => {
    expect(themes).toHaveLength(7);
    expect(cases).toHaveLength(14);
  });

  it("reads every text at 4.5 to 1 (7 to 1 in the high-contrast theme) and every frame and control at 3 to 1 (4.5 to 1)", () => {
    const bad: string[] = [];
    for (const { theme, mode, tokens } of cases) {
      const tint = mixOverSurface(tokens.primary, tokens.surface, FIELD_TINT_SHARE);
      const errorTint = mixOverSurface(tokens.error, tokens.surface, FIELD_TINT_ERROR_SHARE);
      const pairs: [string, "text" | "ui", string, string][] = [
        ["text on the panel", "text", tokens.text, tokens.surface],
        ["text in the list header and the footer", "text", tokens.text, tokens.surface2],
        ["text on the chosen row", "text", tokens.text, tokens.primarySoft],
        ["the values under a name", "text", tokens.muted, tokens.surface],
        ["the values under a name on the header band", "text", tokens.muted, tokens.surface2],
        ["the values under the name of the chosen row", "text", tokens.muted, tokens.primarySoft],
        ["the text of a field that is typed in", "text", tokens.text, tint],
        ["the message of a wrong value", "text", tokens.error, tokens.surface],
        ["the message of a wrong value in its field", "text", tokens.error, errorTint],
        ["the Hinzufügen plus sign", "ui", tokens.create, tokens.surface],
        ["the frame of a field", "ui", tokens.lineStrong, tokens.surface],
        ["the tag Eigene and the focus ring", "ui", tokens.primary, tokens.surface],
        ["the focus ring on the chosen row", "ui", tokens.primary, tokens.primarySoft],
        ["the frame of a wrong field", "ui", tokens.error, errorTint],
      ];
      for (const [label, kind, fg, bg] of pairs) {
        const need = kind === "text" ? (theme.highContrast ? 7 : 4.5) : theme.highContrast ? 4.5 : 3;
        const ratio = contrastRatio(fg, bg);
        if (ratio < need) bad.push(`${theme.key} ${mode}: ${label} ${ratio.toFixed(2)} < ${need}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
