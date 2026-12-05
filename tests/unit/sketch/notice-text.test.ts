// The notices of the hint bar that carry the notes of a modification: how a tool hands them over (notifyOutcome) and the words per line
// (noticeLines), in both languages. Nothing is cut: a long list stays one complete line of its own.
import { describe, expect, it, vi } from "vitest";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { EditOutcome } from "../../../app/src/model/index.ts";
import type { ModifyNote } from "../../../app/src/model/sketch-modify.ts";
import { noticeKey, noticeLines } from "../../../app/src/screens/sketch/notice-text.ts";
import { notifyOutcome, type Notice } from "../../../app/src/screens/sketch/tool.ts";

const dropped: ModifyNote = {
  kind: "dropped",
  items: [
    { id: "d0", what: "dimension", kind: "distance", name: "d0" },
    { id: "k3", what: "constraint", kind: "coincident", refs: ["p1", "p2"] },
  ],
};
const open: ModifyNote = { kind: "offsetOpen", curves: ["l1", "n1"] };

function told(outcome: EditOutcome, fixed: readonly ("approxNotLinked" | "alreadyFixed")[] = []): Notice[] {
  const notify = vi.fn<(notice: Notice) => void>();
  notifyOutcome({ notify }, outcome, fixed);
  return notify.mock.calls.map((c) => c[0]);
}

describe("notifyOutcome", () => {
  it("says nothing without notes and without a fixed notice, and nothing for a refusal", () => {
    expect(told({ ok: true })).toEqual([]);
    expect(told({ ok: true, notes: [] })).toEqual([]);
    expect(told({ ok: false, reason: "invalid", message: "No." })).toEqual([]);
  });

  it("keeps a single fixed notice a plain id, as before", () => {
    expect(told({ ok: true }, ["approxNotLinked"])).toEqual(["approxNotLinked"]);
  });

  it("puts the fixed notices first and the notes after them, one line each", () => {
    expect(told({ ok: true, notes: [dropped, open] }, ["approxNotLinked"])).toEqual([{ id: "lines", lines: ["approxNotLinked", dropped, open] }]);
    expect(told({ ok: true, notes: [dropped] })).toEqual([{ id: "lines", lines: [dropped] }]);
  });
});

describe("noticeLines", () => {
  it("is one line for a fixed notice and one line per entry for several, in both languages", () => {
    const de = makeState("de").t;
    const en = makeState("en").t;
    expect(noticeLines(de, "approxNotLinked")).toHaveLength(1);
    const lines: Notice = { id: "lines", lines: ["approxNotLinked", dropped, open] };
    expect(noticeLines(de, lines)).toEqual([
      "Die Kopie ist eine feste Näherung und nicht mit der Quelle verknüpft: Ändert sich die Quelle, folgt sie nicht.",
      "Entfallen: d0 (Länge), Koinzident",
      "Kontur nicht geschlossen: An einer Ecke neben einer angenäherten Kurve treffen sich die Kopien nicht.",
    ]);
    expect(noticeLines(en, lines)).toEqual([
      "The copy is a fixed approximation and is not linked to its source: if the source changes, it does not follow.",
      "Removed: d0 (Length), Coincident",
      "Contour not closed: at a corner next to an approximated curve the copies do not meet.",
    ]);
  });

  it("never cuts a long list", () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, what: "dimension" as const, kind: "distance" as const, name: `d${i}` }));
    const [line] = noticeLines(makeState("en").t, { id: "lines", lines: [{ kind: "dropped", items }] });
    for (const item of items) expect(line).toContain(item.name);
    expect(line).not.toMatch(/…|\.\.\./);
  });

  it("names the bar's data attribute after the fixed notice or `lines`", () => {
    expect(noticeKey("approxNotLinked")).toBe("approxNotLinked");
    expect(noticeKey({ id: "lines", lines: [dropped] })).toBe("lines");
  });
});
