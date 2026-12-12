// The window's message when a sketch cannot be opened (roadmap 1.4): a sketch state the engine client refuses (it stopped the engine twice)
// gets its own code HC-MAIN-026 with its own headline and remedy; every other failure keeps HC-MAIN-002.
import { describe, expect, it } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import { sketchOpenFailure } from "../../../app/src/screens/main/sketch-open-failure.ts";

describe("sketchOpenFailure", () => {
  const error = new Error('The sketch "f3" could not be opened: The command "sketch.solve" with content checksum 0123456789abcdef was not sent');

  it("keeps HC-MAIN-002 for every failure that is no refusal", () => {
    const { t } = makeState("de");
    const shown = sketchOpenFailure(t, error, { error: "x" });
    expect(shown).toMatchObject({ title: "Skizze konnte nicht geöffnet werden", code: "HC-MAIN-002", error });
    // It says what happened and what to do, not only the command's technical line.
    expect(shown.text).toContain("Die Skizze wurde nicht geöffnet, das Dokument ist unverändert.");
    expect(shown.text).toContain("öffne die Skizze mit Doppelklick in der Zeitleiste erneut");
    expect(sketchOpenFailure(makeState("en").t, error, undefined).text).toContain("open the sketch again with a double-click in the timeline");
    expect(sketchOpenFailure(t, error, undefined)).toMatchObject({ code: "HC-MAIN-002" });
    expect(sketchOpenFailure(t, error, { refused: false })).toMatchObject({ code: "HC-MAIN-002" });
  });

  it("gives a refused sketch HC-MAIN-026 with its own headline and remedy, German and English", () => {
    const de = sketchOpenFailure(makeState("de").t, error, { refused: true });
    expect(de.code).toBe("HC-MAIN-026");
    expect(de.title).toBe("Skizze nicht geöffnet: Die Berechnung wird nicht fertig");
    expect(de.text).toContain("öffnet genau diesen Stand der Skizze in dieser Sitzung nicht mehr");
    expect(de.text).toContain("Mache die letzten Änderungen an der Skizze rückgängig (Strg+Z) oder öffne eine ältere Sicherung der Datei");
    expect(de.text).toContain("verteile sie auf mehrere Skizzen");
    expect(de.error).toBe(error);
    const en = sketchOpenFailure(makeState("en").t, error, { refused: true });
    expect(en.code).toBe("HC-MAIN-026");
    expect(en.title).toBe("Sketch not opened: its computation does not finish");
    expect(en.text).toContain("will not open exactly this state of the sketch again in this session");
    expect(en.text).toContain("spread them over several sketches");
  });
});
