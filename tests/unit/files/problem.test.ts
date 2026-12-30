// The words of every file failure: a specific headline with the file name and the code, sentences that say what it means, the
// cause under the details, complete in German and English (the type system already guarantees the same keys in both).
import { describe, expect, it } from "vitest";
import { catalogues, formatMessage, loadCatalogue, lookup, makeState } from "../../../app/src/i18n/core.ts";
import type { Language } from "../../../app/src/i18n/types.ts";
import { buildErrorText } from "../../../app/src/ui/errorText.ts";
import { limitValue, problemFromBridge, problemFromImport, problemFromInsert, problemFromPack, problemFromUnpack, problemText, type FileProblem } from "../../../app/src/files/problem.ts";
import { formatAgo, formatBytes, formatSince, formatWhen } from "../../../app/src/files/when.ts";
import { HistoryTooLong, MeshFileMissing } from "../../../app/src/files/pack.ts";
import type { FileErrorCode } from "../../../app/src/files/types.ts";
import { engineError } from "./flow-helpers.ts";

const text = (language: Language, problem: FileProblem) => {
  const state = makeState(language);
  return problemText(state.t, language, problem);
};

const ALL: FileErrorCode[] = [
  "HC-FILE-001",
  "HC-FILE-002",
  "HC-FILE-003",
  "HC-FILE-004",
  "HC-FILE-005",
  "HC-FILE-006",
  "HC-FILE-008",
  "HC-FILE-010",
  "HC-FILE-011",
  "HC-FILE-012",
  "HC-FILE-013",
  "HC-FILE-014",
  "HC-FILE-019",
  "HC-FILE-015",
  "HC-FILE-016",
  "HC-FILE-020",
  "HC-FILE-021",
  "HC-FILE-030",
];

describe("problemText", () => {
  it("has a headline, sentences and the code for every code, in both languages, with no placeholder left over", () => {
    for (const language of ["de", "en"] as const) {
      for (const code of ALL) {
        const out = text(language, { code, name: "Halter.hcube", systemCode: "EX", systemText: "simulated", path: "C:\\work\\Halter.hcube", size: 300_000_000, maxSize: 268_435_456, fileFormat: 3, supportedFormat: 1 });
        expect(out.code).toBe(code);
        expect(out.headline.length).toBeGreaterThan(10);
        expect(out.text.length).toBeGreaterThan(20);
        expect(`${out.headline} ${out.text}`).not.toMatch(/[{}]/);
        // the sentences come first under the details
        expect(out.details[0]).toEqual({ kind: "text", text: out.text });
      }
    }
  });

  it("names the file in the headline of every code that is about one file", () => {
    for (const code of ALL.filter((c) => !["HC-FILE-020", "HC-FILE-021", "HC-FILE-030"].includes(c))) {
      expect(text("de", { code, name: "Halter.hcube" }).headline).toContain("Halter.hcube");
    }
  });

  it("HC-FILE-002 names the size found and the size allowed", () => {
    const out = text("de", { code: "HC-FILE-002", name: "x.hcube", size: 300_000_000, maxSize: 268_435_456 });
    expect(out.text).toContain("286");
    expect(out.text).toContain("256 MiB");
  });

  it("HC-FILE-005 names the file's format, what this version reads and the writing version; an update helps", () => {
    const out = text("de", { code: "HC-FILE-005", name: "x.hcube", fileFormat: 3, supportedFormat: 1, writtenBy: "v2027.1.1.1.1" });
    expect(out.text).toContain("Dateiformat 3");
    expect(out.text).toContain("bis 1");
    expect(out.text).toContain("v2027.1.1.1.1");
    expect(out.text).toMatch(/Aktualisiere/);
    const en = text("en", { code: "HC-FILE-005", name: "x.hcube", fileFormat: 3, supportedFormat: 1 });
    expect(en.text).toContain("file format 3");
    expect(en.text).not.toContain("written by");
    expect(en.text).toMatch(/Update/);
  });

  it("HC-FILE-015 for a document too large to save names both sizes, says that nothing was written and what to do", () => {
    const de = text("de", problemFromPack(new HistoryTooLong(20_971_520), "x.hcube"));
    expect(de.headline).toContain("zu groß");
    for (const part of ["20 MiB", "12 MiB", "nichts geschrieben", "bisherige Datei ist unverändert", "Lösche Schritte"]) expect(de.text).toContain(part);
    const en = text("en", problemFromPack(new HistoryTooLong(20_971_520), "x.hcube"));
    for (const part of ["20 MiB", "12 MiB", "Nothing was written", "previous file is unchanged"]) expect(en.text).toContain(part);
    // One byte too many rounds to the same size: then the bytes are given.
    const close = text("de", problemFromPack(new HistoryTooLong(12_582_913), "x.hcube"));
    expect(close.text).toContain("12.582.913 B");
    expect(close.text).toContain("12.582.912 B");
    const ratio = text("de", problemFromPack(engineError("limit_exceeded", "refused", { limit: { what: "compressionRatio", actual: 1028, allowed: 1000 } }), "x.hcube"));
    expect(ratio.text).toContain("nichts geschrieben");
    expect(ratio.text).not.toMatch(/[{}]/);
  });

  it("HC-FILE-006 names the limit with what was found and what is allowed, or says the structure is refused", () => {
    const limit = text("de", { code: "HC-FILE-006", name: "x.hcube", limit: { what: "historyBytes", actual: 13_000_000, allowed: 12_582_912 } });
    expect(limit.text).toContain("Größe der Verlaufsdatei");
    expect(limit.text).toContain("12 MiB");
    expect(limit.details.some((b) => b.text.includes("historyBytes"))).toBe(true);
    const structure = text("en", { code: "HC-FILE-006", name: "x.hcube", engineMessage: "entry name '..' leaves the container" });
    expect(structure.text).toContain("built in a way");
    expect(structure.details.some((b) => b.text.includes("entry name"))).toBe(true);
  });

  it("puts the path, the system code, the system text and the engine's message under the details, and copies them with the code", () => {
    const out = text("de", { code: "HC-FILE-011", name: "x.hcube", path: "C:\\work\\x.hcube", systemCode: "EPERM", systemText: "operation not permitted" });
    const all = out.details.map((b) => b.text).join("\n");
    expect(all).toContain("C:\\work\\x.hcube");
    expect(all).toContain("EPERM");
    expect(all).toContain("operation not permitted");
    const copied = buildErrorText({ headline: out.headline, code: out.code, blocks: out.details, version: "v1", environment: "Desktop win32", time: "now" });
    expect(copied).toContain("(HC-FILE-011)");
    expect(copied).toContain("EPERM");
  });

  it("limit values are written in their own unit", () => {
    expect(limitValue("fileBytes", 268_435_456, "en")).toBe("256 MiB");
    expect(limitValue("thumbnailPixels", 1024, "en")).toBe("1,024 px");
    expect(limitValue("compressionRatio", 1000, "de")).toBe("1.000 : 1");
    expect(limitValue("entries", 1000, "en")).toBe("1,000");
    expect(limitValue("patternInstances", 520, "de")).toBe("520");
  });

  it("HC-FILE-006 names a pattern with too many places in both languages", () => {
    const limit = { what: "patternInstances", actual: 520, allowed: 500 } as const;
    const de = text("de", { code: "HC-FILE-006", name: "x.hcube", limit });
    expect(de.text).toContain("Anzahl der Plätze einer Anordnung");
    expect(de.text).toContain("520");
    expect(de.text).toContain("500");
    const en = text("en", { code: "HC-FILE-006", name: "x.hcube", limit });
    expect(en.text).toContain("number of places of a pattern");
  });

  it("HC-FILE-006 names a connected group too large for the solver with its size and the advice, in both languages", () => {
    const limit = { what: "solverGroup", actual: 2996, allowed: 1500 } as const;
    expect(limitValue("solverGroup", 2996, "de")).toBe("2.996");
    const de = text("de", { code: "HC-FILE-006", name: "x.hcube", limit }).text;
    expect(de).toContain("Größe der größten zusammenhängenden Gruppe einer Skizze für den Löser");
    expect(de).toContain("2.996");
    expect(de).toContain("1.500");
    expect(de).toContain("Teile die Skizze auf");
    const en = text("en", { code: "HC-FILE-006", name: "x.hcube", limit }).text;
    expect(en).toContain("size of the largest connected group of a sketch for the solver");
    expect(en).toContain("Split the sketch");
    // The advice belongs to this limit only.
    expect(text("de", { code: "HC-FILE-006", name: "x.hcube", limit: { what: "patternInstances", actual: 520, allowed: 500 } }).text).not.toContain("Teile die Skizze auf");
  });

  it("HC-FILE-006 names the copied values of the patterns of a sketch; the sentence for the tool says how many places fit", () => {
    const limit = { what: "patternValues", actual: 998, allowed: 800, pattern: "m2", perPlace: 2, maxPlaces: 101 } as const;
    expect(limitValue("patternValues", 998, "de")).toBe("998");
    const de006 = text("de", { code: "HC-FILE-006", name: "x.hcube", limit }).text;
    expect(de006).toContain("Werte, die die Anordnungen einer Skizze");
    expect(de006).toContain("Mit dieser Quelle gehen höchstens 101 Plätze (jeder Platz kopiert 2 Werte, höchstens 800 je Skizze).");
    const en006 = text("en", { code: "HC-FILE-006", name: "x.hcube", limit }).text;
    expect(en006).toContain("values the patterns of a sketch copy");
    expect(en006).toContain("with this source, at most 101 places fit (each place copies 2 values, at most 800 per sketch)");
    // No room for a single copy: no "at most 1 places".
    const none = text("de", { code: "HC-FILE-006", name: "x.hcube", limit: { what: "patternValues", actual: 801, allowed: 800, perPlace: 3, maxPlaces: 1 } }).text;
    expect(none).toContain("Mit dieser Quelle ist in der Skizze kein Platz für eine Kopie mehr (jeder Platz kopiert 3 Werte, höchstens 800 je Skizze).");
    expect(none).not.toContain("1 Plätze");
    // An answer without the numbers of the pattern, and any other limit, keep the general message only.
    const general = text("de", { code: "HC-FILE-006", name: "x.hcube", limit: { what: "patternValues", actual: 998, allowed: 800 } }).text;
    expect(general).toContain("Werte, die die Anordnungen einer Skizze");
    expect(general).not.toContain("Mit dieser Quelle");
    expect(text("de", { code: "HC-FILE-006", name: "x.hcube", limit: { what: "patternInstances", actual: 520, allowed: 500 } }).text).not.toContain("Mit dieser Quelle");
    const params = { places: limit.maxPlaces, perPlace: limit.perPlace, max: limit.allowed };
    const de = formatMessage(lookup(catalogues.de, "files.limit.patternValuesPlaces"), params);
    expect(de).toContain("höchstens 101 Plätze");
    expect(de).toContain("kopiert 2 Werte");
    expect(de).toContain("höchstens 800 je Skizze");
    expect(de).not.toMatch(/Parameter/);
    expect(formatMessage(lookup(catalogues.en, "files.limit.patternValuesPlaces"), params)).toContain("at most 101 places fit");
  });
});

describe("what the engine's errors become", () => {
  it("maps the project file codes", () => {
    const of = (error: Error) => problemFromUnpack(error, "x.hcube", 1, "C:\\x.hcube");
    expect(of(engineError("not_a_project_file", "no manifest")).code).toBe("HC-FILE-003");
    expect(of(engineError("damaged_project_file", "digest")).code).toBe("HC-FILE-004");
    expect(of(engineError("newer_format", "m", { fileFormat: 7 }))).toMatchObject({ code: "HC-FILE-005", fileFormat: 7, supportedFormat: 1 });
    expect(of(engineError("refused_structure", "m")).code).toBe("HC-FILE-006");
    expect(of(engineError("limit_exceeded", "m", { limit: { what: "entries", actual: 1001, allowed: 1000 } }))).toMatchObject({ code: "HC-FILE-006", limit: { what: "entries" } });
    expect(of(engineError("internal", "boom")).code).toBe("HC-FILE-016");
    expect(of(new Error("not running")).code).toBe("HC-FILE-016");
  });

  it("a file to import whose parts are all in other files is told as that, any other refusal in general words", () => {
    const only = problemFromImport(engineError("cad_unreadable", "It refers to 2 other files.", { reason: "otherFiles" }), "x.step");
    const broken = problemFromImport(engineError("cad_unreadable", "Broken.", { reason: "syntax" }), "x.step");
    for (const language of ["de", "en"] as const) {
      const general = text(language, broken).text;
      const out = text(language, only).text;
      expect(out).not.toBe(general);
      expect(out).toContain(language === "de" ? "einzeln" : "one by one");
      expect(out).not.toMatch(/[{}]/);
    }
  });

  it("packing without a mesh file names the steps and what to do", () => {
    const problem = problemFromPack(new MeshFileMissing(["Netz 1", "Netz 4"]), "x.hcube");
    expect(problem).toEqual({ code: "HC-FILE-015", name: "x.hcube", missingMeshes: ["Netz 1", "Netz 4"] });
    for (const language of ["de", "en"] as const) {
      const out = text(language, problem);
      expect(out.text).toContain("Netz 1, Netz 4");
      expect(`${out.headline} ${out.text}`).not.toMatch(/[{}]/);
    }
  });

  it("packing: any failure is HC-FILE-015 with the engine's message", () => {
    expect(problemFromPack(engineError("limit_exceeded", "history too large", { limit: { what: "historyBytes", actual: 1, allowed: 1 } }), "x")).toMatchObject({ code: "HC-FILE-015", engineMessage: "history too large" });
    expect(problemFromPack(new Error("offline"), "x")).toMatchObject({ code: "HC-FILE-015", engineMessage: "Error: offline" });
  });

  it("a bridge error keeps its code and system details", () => {
    expect(problemFromBridge({ code: "HC-FILE-013", systemCode: "EBUSY", systemText: "busy", path: "C:\\x" }, "x")).toMatchObject({ code: "HC-FILE-013", systemCode: "EBUSY", path: "C:\\x" });
    expect(problemFromBridge({ code: "HC-FILE-001", systemCode: "", systemText: "", path: "" }, "x")).toMatchObject({ systemCode: undefined, path: undefined });
  });
});

describe("times and sizes in the dialogs", () => {
  const now = new Date(2026, 10, 27, 14, 0, 0);
  const t = makeState("de").t;
  const en = makeState("en").t;

  it("today, yesterday and a date, in the language", () => {
    expect(formatWhen(new Date(2026, 10, 27, 13, 5), now, "de", t)).toBe("heute, 13:05");
    expect(formatWhen(new Date(2026, 10, 26, 9, 5), now, "de", t)).toBe("gestern, 09:05");
    expect(formatWhen(new Date(2026, 10, 20, 17, 40), now, "de", t)).toBe("20.11.2026, 17:40");
    expect(formatWhen(new Date(2026, 10, 27, 13, 5), now, "en", en)).toMatch(/^today, /);
  });

  it("how long ago", () => {
    expect(formatAgo(new Date(now.getTime() - 52 * 60_000), now, "de")).toBe("vor 52 Minuten");
    expect(formatAgo(new Date(now.getTime() - 3 * 3_600_000), now, "en")).toBe("3 hours ago");
    expect(formatAgo(new Date(now.getTime() + 5_000), now, "de")).toBe("jetzt");
  });

  it("since: the time and how long ago; unreadable or missing gives null", () => {
    expect(formatSince(new Date(now.getTime() - 52 * 60_000).toISOString(), now, "de", t)).toMatch(/^heute, 13:08 \(vor 52 Minuten\)$/);
    expect(formatSince(null, now, "de", t)).toBeNull();
    expect(formatSince("not a date", now, "de", t)).toBeNull();
  });

  it("sizes in binary units", () => {
    expect(formatBytes(512, "en")).toBe("512 B");
    expect(formatBytes(1536, "en")).toBe("1.5 KiB");
    expect(formatBytes(268_435_456, "de")).toBe("256 MiB");
  });
});

describe("a project that is not inserted", () => {
  // Reading the texts of the other languages for the first time takes a while.
  it("says which limit of the document is in the way, with both numbers", { timeout: 60_000 }, async () => {
    const depth = text("de", problemFromInsert({ reason: "depth", actual: 33, allowed: 32 }, "Regal.hcube"));
    expect(depth).toMatchObject({ headline: "Regal.hcube wurde nicht eingefügt", code: "HC-FILE-019" });
    expect(depth.text).toContain("33 Ebenen tief, erlaubt sind 32");
    expect(text("de", problemFromInsert({ reason: "materials", actual: 4100, allowed: 4096 }, "a")).text).toContain("Materialien");
    expect(text("en", problemFromInsert({ reason: "appearances", actual: 4100, allowed: 4096 }, "a")).text).toContain("appearances");
    for (const [language, lamps, groups] of [["de", "Leuchten", "Lichtgruppen"], ["en", "lamps", "light groups"], ["es", "luces", "grupos de luces"], ["fr", "lumières", "groupes de lumières"], ["it", "luci", "gruppi di luci"], ["ru", "Светильников", "Групп света"]] as const) {
      await loadCatalogue(language);
      const said = [text(language, problemFromInsert({ reason: "lamps", actual: 201, allowed: 200 }, "a")).text, text(language, problemFromInsert({ reason: "lightGroups", actual: 101, allowed: 100 }, "a")).text];
      expect([[lamps, "201", "200"].every((w) => said[0]!.includes(w)), [groups, "101", "100"].every((w) => said[1]!.includes(w)), language]).toEqual([true, true, language]);
    }
    const size = text("de", problemFromInsert({ reason: "limit", limit: { what: "historyBytes", actual: 14_000_000, allowed: 12_582_912 } }, "a")).text;
    expect(size).toContain("eine Grenze überschreiten");
    expect(size).not.toContain("{");
  });

  it("puts what the check or the engine found under the details, eight lines at most", () => {
    const problem = problemFromInsert({ reason: "invalid", problems: Array.from({ length: 20 }, (_, i) => `problem ${i}`) }, "a");
    expect(problem.extra).toHaveLength(8);
    expect(JSON.stringify(text("de", problem).details)).toContain("problem 7");
  });
});
