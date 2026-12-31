import { describe, expect, it } from "vitest";
import {
  catalogues,
  createI18nStore,
  formatMessage,
  formatTimestamp,
  languagePreferenceKey,
  lookup,
  normalizeLanguage,
  resolveInitialLanguage,
} from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";

/** All dotted keys of a catalogue, with the string they hold. */
function flatten(node: unknown, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof node === "string") {
    out.set(prefix, node);
  } else if (typeof node === "object" && node !== null) {
    for (const [k, v] of Object.entries(node)) {
      for (const [path, text] of flatten(v, prefix === "" ? k : `${prefix}.${k}`)) out.set(path, text);
    }
  }
  return out;
}

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? "").sort();

describe("catalogue parity (the check before the build already rejects a missing key; this looks at the catalogues of the running program)", () => {
  const de = flatten(catalogues.de);
  const en = flatten(catalogues.en);

  it("has the same keys in German and English", () => {
    expect([...en.keys()].sort()).toEqual([...de.keys()].sort());
  });

  it("uses the same placeholders in both languages", () => {
    const mismatched = [...de].filter(([key, text]) => placeholders(en.get(key) ?? "").join() !== placeholders(text).join());
    expect(mismatched.map(([key]) => key)).toEqual([]);
  });

  it("has no empty text except the English credit tail", () => {
    for (const [lang, map] of [["de", de], ["en", en]] as const) {
      for (const [key, text] of map) {
        if (key === "credit.after" && lang === "en") continue;
        expect(text.trim(), `${lang}.${key}`).not.toBe("");
      }
    }
  });

  it("addresses the reader with du in German, never with the formal Sie", () => {
    // A capital Sie or Ihr... inside a sentence (after a lower-case word or a comma) is the formal address; a sentence that starts with Sie
    // or Ihre means "it" or "their" and is not looked at here.
    const formal = [...de].filter(([, text]) => /(?<=[a-zäöüß,;] )(Sie|Ihr[a-zäöüß]*)(?![a-zäöüß])/.test(text));
    expect(formal.map(([key]) => key)).toEqual([]);
    // The one place that said "Ihre nicht gespeicherten Änderungen" to the user.
    expect([...de].find(([key]) => key.endsWith(".discardText"))?.[1]).toContain("Deine nicht gespeicherten Änderungen");
  });

  it("keeps the German text apart from the English one (no key left untranslated by accident)", () => {
    const same = [...de].filter(([key, text]) => en.get(key) === text && /[a-zäöüß]{4,}/i.test(text));
    // Texts that are the same in both languages on purpose (names, code-like or template-only texts).
    const allowed = new Set([
      // Only the sign and the number ("×4").
      "steps.occurrence.times",
      // The name of a value and its unit ("{name} in {unit}"): the word "in" is the same in both.
      "steps.appearance.pattern.field",
      // A number and its unit ("{size} MB").
      "steps.appearance.net.size",
      // A place and the assemblies around it ("{place} in {around}"): the word "in" is the same in both.
      "steps.occurrence.placeIn",
      // The word "Animation" is the same in both.
      "steps.animation.defaultName",
      // The name of the saved video and its size, and how far a video is: no words.
      "steps.video.percent",
      "steps.video.savedAs",
      "theme.graphit",
      // The key "Enter" is called the same on both keyboards.
      "main.keyNames.Enter",
      "error.meta",
      "error.environmentDesktop",
      "common.stepOf",
      "main.tree.label",
      // The column "Name" of the parameter dialog reads the same in both.
      "main.parameters.colName",
      // The column "Material" of the bill of materials reads the same in both.
      "steps.bom.colMaterial",
      // The field "Material" of the material dialog reads the same in both.
      "steps.material.field.material",
      // The fields "Material" and "Format" of the title block of a drawing read the same in both.
      "main.drawing.sheet.title.material",
      "main.drawing.sheet.title.format",
      // The column "Name" of the revision table reads the same in both.
      "main.drawing.sheet.stamp.name",
      // The same two words where those fields are named for editing on the sheet.
      "main.drawingEdit.field.material",
      "main.drawingEdit.field.name",
      "main.timeline.constraints.horizontal",
      "main.timeline.constraints.parallel",
      "welcome.openProjectHint",
      // "About HalfCube": tab name, channel names, the copyright line and the product name Electron read the same in both.
      "about.tabInfo",
      "about.channelNightly",
      "about.channelBeta",
      "about.copyright",
      "about.techElectron",
      // The engine's sandbox level "AppContainer" is the Windows term in both languages.
      "about.sandboxAppContainer",
      // The update views: tab and section name, the link "Details", the date line of a check, the channel names and the label "Download" read the same in both.
      "main.settings.tabUpdates",
      "main.settings.tabNavigation",
      "main.settings.inputTouchpad",
      "updates.heading",
      "updates.showDetails",
      "updates.whenDate",
      "updates.channelNightly",
      "updates.channelBeta",
      "updates.channelRelease",
      "updates.window.download",
      // Sketch tools and texts that read the same in German and English.
      "sketch.tools.horizontal",
      "sketch.tools.parallel",
      "sketch.tools.tip",
      "sketch.palette.status",
      "sketch.dim.radius",
      "sketch.reject.engineMessage",
      // The template of a name that comes several times in a list: it only arranges the translated name and the number.
      "sketch.reject.repeated",
      "sketch.dim.tip",
      "sketch.shape.spline",
      // Tool names and the text field's label that read the same in both languages ("Ellipse", "Text").
      "sketch.tools.ellipse",
      "sketch.tools.text",
      "sketch.text.text",
      // The names of the formats in the filter of the open dialog ("STEP, IGES, 3MF").
      "files.nativeDialog.importFilterName",
      // The torus is called "Torus" in both languages.
      "steps.torus.title",
      "steps.torus.toolLabel",
      "steps.torus.dialogLabel",
      "steps.torus.stepName",
      // Names of shapes and elements that are spelled the same in both languages.
      "sketch.shape.polygon",
      "main.timeline.constraints.polygon",
      "sketch.shape.ellipse",
      "sketch.shape.text",
      "sketch.element.ellipse",
      "sketch.element.spline",
      "sketch.element.text",
      // The label of the radius field of the tangent circle tool: "Radius" in both languages.
      "sketch.typed.circleRadius",
      // The graphics probe line of the 3D view's error: two technical names and two filled-in words.
      "viewport.probeLine",
      // Shadow map sizes: a number and the unit "px", the same in both languages.
      "main.settings.graphics.size1024",
      "main.settings.graphics.size2048",
      "main.settings.graphics.size4096",
      // Words that are spelled the same in both languages.
      "main.settings.graphics.standard",
      "main.settings.graphics.accuracyNormal",
      "main.settings.graphics.resolution1",
      // The analysis displays: the word "Zebra" is the same in both languages, and two templates only arrange translated parts.
      "main.analysis.kind.zebra",
      "main.analysis.rowLabel",
      "main.analysis.legend.in",
      // Templates that only arrange already translated parts (a date and a time, a time and "vor 5 Minuten").
      "files.when.other",
      "files.when.sinceWithAgo",
      // The name of a step kind that is the same word in both languages ("Torus").
      "steps.torus.title",
      // The accessible name of a constraint symbol: a template that only joins the name and the state, both translated.
      "sketch.badge.withState",
      // The chosen curve of a rib or web: a template that only joins the sketch name and the curve name.
      "steps.wall.curveChosen",
      // A chosen point of a hole: a template that only joins the point's name and the sketch name.
      "steps.hole.pointPicked",
      // The progression table of the pattern: the column "Start", the row "Radius" and the empty-field word "Original" are the same word in both languages.
      "steps.pattern.columnStart",
      "steps.pattern.rowRadius",
      "steps.pattern.placeholderOriginal",
      // The word "Ellipse" is the same in both languages (the subject of a sentence of the missing list).
      "sketch.missing.subject.ellipse",
      // The label of the turn angle of the move handles: a number and the degree sign, the same in both languages.
      "steps.move.handleAngle",
      // The fillet's radius mode "Linear", its field "Radius" and the column "Radius" of the point table are the same word in both languages.
      "steps.fillet.modeLinear",
      "steps.fillet.radius",
      "steps.fillet.columnRadius",
      // A part of a coordinate system: a template that only joins the system's name and the part's name, both translated.
      "steps.coordinateSystem.partName",
      // The coordinates beside the centre-of-mass mark: three axis letters, their numbers and the unit, the same in both languages.
      "main.analysis.mass.coordinates",
      // The measure tool: a template that only joins a system name and a part name, the word "Radius", and three axis letters with numbers and the unit.
      "steps.measure.what.systemPart",
      "steps.measure.row.radius",
      "steps.measure.coordinates",
      // The materials dialog: the column and the field "Name" are the same word in both languages, and the picker's field label only joins a translated label and unit.
      "steps.materials.colName",
      "steps.materials.fieldName",
      "steps.materials.colour.fieldOf",
      // The dot of a body row in the tree: "Material: <name>" is the same in both languages.
      "steps.appearance.dot.material",
      // The export dialog: the heading "Format" is the same word in both languages.
      "steps.export.formatHeading",
      // The export formats "STEP AP242" and "IGES" are standard names, and the mesh quality "Normal" is the same word in both languages.
      "steps.export.formats.step.name",
      "steps.export.formats.iges.name",
      "steps.export.mesh.normal",
      // The import dialog: the list of file formats of the file dialog, the heading "Format", the line "size · format" and "In <product>" are the same in both languages.
      "steps.import.filterName",
      "steps.import.format",
      "steps.import.fileSizeDetail",
      "steps.import.unitInApp",
      // The short unit names on the buttons of the unit choice are symbols.
      "steps.import.unitButtons.mm",
      "steps.import.unitButtons.cm",
      "steps.import.unitButtons.m",
      // The settings page "Drucken": the row "Slicer" names the kind of program, the same word in both languages.
      "steps.print.settings.slicer",
      // The command search's key caps: "Enter" is the name of the key on both keyboards.
      "main.search.keyEnter",
      // The keyboard page: the standard preset is named by the product, "Filter" is the same word in both languages, and AltGr is the name of the key.
      "main.keys.presetStandard",
      "main.keys.filter",
      "main.keys.fixed.seeThroughKeys",
      // The list of broken references: templates that only join translated parts (a row's name, what it refers to and its state; a step's name; the head of the sentence), the same in both languages.
      "main.brokenReferences.rowLabel",
      // A bug report: the name of the system and a template with a unit.
      "main.report.facts.windows",
      "main.report.values.memory",
      "main.brokenReferences.sentenceHead",
      "main.brokenReferences.backContext",
      // The largest and smallest value under a value field: "max." and "min." with the number are the same in both languages.
      "featureDialog.limit.max",
      "featureDialog.limit.min",
      // Components: the field "Name" is the same word in both languages; the tooltip of a step only joins its name and its component.
      "steps.component.nameLabel",
      "steps.component.stepOf",
      // Connections: the name of a new one only joins the names of its two parts ("{moving} – {target}").
      "steps.joint.name",
      // Moving a connection: the name of a value with its number ("Winkel 2", "Angle 2") only joins the two.
      "steps.joint.motion.valueNumbered",
      // The animation workspace: "Animation" is the same word in both languages.
      "main.workspace.animation",
      "main.workspace.keyScope",
      "main.workspace.keyGroup",
      // The animation's timeline: a number with the sign of the second, the row of the texts ("Text"), and a part with the name of its joint in brackets.
      "main.animationTimeline.seconds",
      "main.animationTimeline.rowText",
      "main.animationTimeline.jointChoice",
      // The tools of the animation: "Text" and the name of the menu of an animation in the tree are the same words in both languages.
      "main.animationTools.text.label",
      "main.animationTools.tree.menu",
      // The render workspace: "Format", "Normal", "Standard", "Studio", "neutral" and "warm" are the same words, "Full HD" is a name, and the time has only units.
      "main.render.format.label",
      "main.render.angle.normal",
      "main.render.quality.standard",
      "main.render.size.small",
      "main.render.size.fullHd",
      "main.render.size.wqhd",
      "main.render.minutes",
      "main.render.hours",
      "main.render.mood.studio",
      "main.render.warmthWords.middle",
      "main.render.warmthWords.high",
      // Films: "Video", "Animation" and "Film" are the same words in both languages, and the facts of a finished film are a time and a size.
      "main.film.kind.animation",
      "main.film.animation",
      "main.film.bar.label",
      "main.film.bar.facts",
      // The light of a glowing part: "warm" and "Orange" are the same words, and the other three are only a number and its unit.
      "steps.appearance.glow.warm",
      "steps.appearance.glow.kelvin",
      "steps.appearance.glow.degrees",
      "steps.appearance.glow.percent",
      "steps.appearance.glow.name.orange",
      // Drawings: a paper size is numbers and a unit, and a warning is the views and the reason.
      "main.drawing.sheet.list.material",
      "main.drawingWorkspace.paper.size",
      "main.drawingWorkspace.notices.viewDoubtful",
      // The number of decimals of a dimension: "Auto" is the same word in both languages.
      "main.drawingTolerance.more.auto",
      // The name of this sign of a geometrical tolerance is the same word.
      "main.drawingSymbols.sign.position",
    ]);
    const unexpected = same.map(([key]) => key).filter((key) => !allowed.has(key));
    expect(unexpected).toEqual([]);
  });
});

describe("normalizeLanguage and the initial language", () => {
  it.each([
    ["de", "de"],
    ["de-DE", "de"],
    ["de_AT", "de"],
    ["DE-ch", "de"],
    ["en-US", "en"],
    // The four translated languages are offered, so a system in one of them starts in it; a language that is not offered gives English.
    ["fr", "fr"],
    ["es-MX", "es"],
    ["it_IT", "it"],
    ["RU-ru", "ru"],
    ["pt-BR", "en"],
    ["ja-JP", "en"],
    ["deu", "en"],
  ])("%s -> %s", (tag, expected) => {
    expect(normalizeLanguage(tag)).toBe(expected);
  });

  it("returns nothing for empty input", () => {
    expect(normalizeLanguage(undefined)).toBeUndefined();
    expect(normalizeLanguage("  ")).toBeUndefined();
  });

  it("follows the first system language (an offered language, else en)", () => {
    expect(resolveInitialLanguage({ browserLanguages: ["de-AT", "en"] })).toBe("de");
    expect(resolveInitialLanguage({ browserLanguages: ["fr-FR", "de"] })).toBe("fr");
    expect(resolveInitialLanguage({ browserLanguages: ["pt-BR", "de"] })).toBe("en");
    expect(resolveInitialLanguage({ browserLanguages: [] })).toBe("en");
    expect(resolveInitialLanguage({})).toBe("en");
  });

  it("prefers a language handed over by the desktop setup", () => {
    expect(resolveInitialLanguage({ handedOver: "en-GB", browserLanguages: ["de"] })).toBe("en");
    expect(resolveInitialLanguage({ handedOver: "de", browserLanguages: ["en"] })).toBe("de");
    expect(resolveInitialLanguage({ handedOver: "", browserLanguages: ["de"] })).toBe("de");
  });
});

describe("formatMessage and lookup", () => {
  it("fills placeholders and keeps unknown ones visible", () => {
    expect(formatMessage("{a} von {b}", { a: 5, b: "8" })).toBe("5 von 8");
    expect(formatMessage("{a} und {c}", { a: 1 })).toBe("1 und {c}");
    expect(formatMessage("no placeholders")).toBe("no placeholders");
  });

  it("looks keys up and throws for unknown ones", () => {
    expect(lookup(catalogues.en, "common.copy")).toBe("Copy");
    expect(() => lookup(catalogues.en, "common.nope" as MessageKey)).toThrow(/Missing message/);
    expect(() => lookup(catalogues.en, "common" as MessageKey)).toThrow(/Missing message/);
  });

  it("formats time stamps per language", () => {
    const d = new Date(2026, 10, 25, 14, 32, 7);
    expect(formatTimestamp(d, "de")).toBe("25.11.2026 14:32:07");
    expect(formatTimestamp(d, "en")).toBe("2026-11-25 14:32:07");
  });
});

describe("i18n store", () => {
  const memory = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    return { data, get: (k: string) => data.get(k), set: (k: string, v: string) => void data.set(k, v) };
  };

  it("uses the injected initial language once and stores it", () => {
    const prefs = memory();
    const store = createI18nStore({ preferences: prefs, initialLanguage: () => "de" });
    expect(store.getState().language).toBe("de");
    expect(store.getState().t("common.copy")).toBe("Kopieren");
    expect(prefs.data.get(languagePreferenceKey)).toBe("de");
    const again = createI18nStore({ preferences: prefs, initialLanguage: () => "en" });
    expect(again.getState().language).toBe("de");
  });

  it("switches, stores, notifies and applies", () => {
    const prefs = memory();
    const applied: string[] = [];
    const store = createI18nStore({ preferences: prefs, initialLanguage: () => "en", apply: (l) => applied.push(l) });
    let calls = 0;
    store.subscribe(() => calls++);
    store.setLanguage("de");
    store.setLanguage("de");
    expect(calls).toBe(1);
    expect(store.getState().t("common.cancel")).toBe("Abbrechen");
    expect(prefs.data.get(languagePreferenceKey)).toBe("de");
    expect(applied).toEqual(["en", "de"]);
  });

  it("an override does not store anything", () => {
    const prefs = memory({ [languagePreferenceKey]: "de" });
    const store = createI18nStore({ preferences: prefs, initialLanguage: () => "de", override: "en" });
    expect(store.getState().language).toBe("en");
    expect(prefs.data.get(languagePreferenceKey)).toBe("de");
  });
});
