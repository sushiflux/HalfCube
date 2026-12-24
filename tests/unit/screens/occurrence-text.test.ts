// The words of every reason an occurrence is refused for (screens/main/occurrence-text.ts), made by the rules themselves where a document can break them: each
// names the component it is about and what can be done, in every language of the program.
import { describe, expect, it } from "vitest";
import { addOccurrence, changeOccurrence, giveOwnSpace, removeOccurrence, takeOwnSpace, type OccurrenceChange, type OccurrenceRefusal } from "../../../app/src/document/occurrences.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { componentRefusalText } from "../../../app/src/screens/main/component-model.ts";
import { occurrenceRefusalText } from "../../../app/src/screens/main/occurrence-text.ts";
import { parentRefusal } from "../../../app/src/model/component-edit.ts";
import type { PlaceRefusal } from "../../../app/src/model/occurrence-edit.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const t: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const doc = occurrenceBase();
const why = (change: OccurrenceChange): OccurrenceRefusal => {
  if (change.ok) throw new Error("not refused");
  return change.refusal;
};
/** A step of h4 that adds to the body of root, so h4 is tied to it. */
const tied = (): HalfCubeDocument => ({ ...doc, timeline: [...doc.timeline, { id: "f9", type: "extrude", name: "Extrusion9", component: "h4", face: { body: "b5", face: "f5:end" }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation: "join", body: "b5" }] });

describe("a refusal in words", () => {
  const add = (component: string, into: string) => why(addOccurrence(doc, { component, in: into }, () => "i90"));
  it.each<[string, PlaceRefusal, string, string]>([
    ["a component that is gone", add("h99", "root"), "h99", "Dieses Teil gibt es nicht mehr. Wähle ein anderes."],
    ["an occurrence that is gone", why(removeOccurrence(doc, "i99")), "h1", "Dieses Teil ist hier nicht mehr eingesetzt. Wähle ein anderes."],
    ["the top component", why(giveOwnSpace(doc, "root", "i90")), "root", "Die oberste Komponente gibt es nur einmal. Wähle ein Teil darin."],
    ["one with occurrences already", why(giveOwnSpace(doc, "h1", "i90")), "h1", "„Halter“ ist schon ein eigenes Teil. Setz es einfach noch einmal ein."],
    ["one tied to the top component", why(giveOwnSpace(tied(), "h4", "i90")), "h4", "„Deckel“ ist über „Extrusion9“ mit anderen Teilen zusammen gebaut. Ändere diese Schritte so, dass sie nur „Deckel“ verwenden."],
    ["several places", why(takeOwnSpace(doc, "h1")), "h1", "„Halter“ ist 2-mal eingesetzt. Lösche zuerst alle bis auf eines."],
    ["none to give back", why(takeOwnSpace(doc, "h4")), "h4", "„Deckel“ ist schon mit seiner Umgebung verbunden. Es ist nichts zu tun."],
    ["itself", why(addOccurrence(doc, { component: "h3", in: "h1" }, () => "i90")), "h3", "„Baugruppe“ kann nicht in sich selbst liegen. Wähle ein anderes Ziel."],
    ["numbers that are none", why(changeOccurrence(doc, "i1", { placement: { move: [Number.NaN, 0, 0], turn: [0, 0, 0, 1] } })), "h1", "An diese Stelle geht es nicht: Sie liegt zu weit weg, oder eine Zahl fehlt. Gib andere Werte ein."],
    ["one moved place", { reason: "not_back", occurrences: 1 }, "h1", "„Halter“ ist verschoben oder gedreht. Setz es zuerst an seine ursprüngliche Stelle zurück."],
    ["the last one", { reason: "last", component: "h1" }, "h1", "„Halter“ ist nur noch einmal eingesetzt. Lösche stattdessen das ganze Teil."],
    ["too deep", { reason: "too_deep", depth: 99 }, "h1", "Komponenten lassen sich höchstens 32 Ebenen tief schachteln. Wähle ein Ziel weiter oben."],
    ["too many", { reason: "too_many", allowed: 10000 }, "h1", "Ein Dokument hat Platz für höchstens 10000 eingesetzte Teile und gezeigte Körper. Lösche zuerst Teile, die du nicht brauchst."],
    ["tied to another one", { reason: "not_closed", closedness: { closed: false, holding: [{ step: "f1", components: ["h4"] }], together: ["h1", "h4"] } }, "h1", "„Halter“ ist über „f1“ mit anderen Teilen zusammen gebaut. Leg „Halter“ und „Deckel“ zuerst in eine gemeinsame Komponente."],
    ["one that is there once", { reason: "only_place", component: "h4" }, "h4", "„Deckel“ ist nur einmal eingesetzt und damit schon unabhängig."],
    ["a name that is taken", { reason: "name", error: "duplicate", name: "x" }, "h1", "Diesen Namen gibt es dort schon."],
    ["a copy that is no valid document", { reason: "invalid", problems: ["x"] }, "h1", "Die Kopie ließ sich nicht anlegen. Das Dokument wurde nicht geändert."],
  ])("%s", (_name, refusal, component, text) => {
    expect(occurrenceRefusalText(t, tied(), refusal, component)).toBe(text);
  });

  it("says of a component that is dragged that it is a part of its own", () => {
    const refusal = parentRefusal(doc, "h1", "h4")!;
    expect(refusal.reason).toBe("placed");
    expect(componentRefusalText(t, doc, { reason: "other_space", steps: ["f1"] }, "h1", "h4")).toMatch(/^„f1“ würde dann mit Körpern aus einem anderen Teil rechnen/);
    expect(componentRefusalText(t, doc, { reason: "other_space", steps: ["f1", "f2", "f4", "f5"] }, "h1", "h4")).toMatch(/^„f1“, „f2“, „f4“ … würden dann/);
    expect(componentRefusalText(t, doc, refusal, "h1", "h4")).toBe("„Halter“ ist ein eigenes Teil und lässt sich so nicht umordnen oder auflösen. Lösche alle gleichen Teile bis auf eines und verbinde es wieder mit seiner Umgebung.");
  });
});
