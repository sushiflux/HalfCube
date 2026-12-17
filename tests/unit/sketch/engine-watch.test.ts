// Hanging work in the sketch and the "still computing" notice: a solve the user cancelled through the notice ends
// the edit without a message; a sketch state that stopped the engine twice is refused with HC-MAIN-026; the notice's words.
import { beforeEach, describe, expect, it } from "vitest";
import type { BusyState } from "../../../app/src/engine/client.ts";
import { EngineRefusedError, EngineUserCancelledError } from "../../../app/src/engine/errors.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { BUSY_NOTICE_DELAY_MS, busyNoticeText } from "../../../app/src/screens/main/engine-busy.ts";
import { rejectText } from "../../../app/src/screens/sketch/reject-model.ts";
import { SketchSession, type Rejection } from "../../../app/src/screens/sketch/session.ts";
import { FakeEditor, FakeLayer, px } from "./fakes.ts";

const refusal = () =>
  new EngineRefusedError({
    fingerprint: "0123456789abcdef",
    type: "sketch.solve",
    strikes: 2,
    causes: [
      { kind: "hang", userCancelled: true, message: "first" },
      { kind: "hang", userCancelled: true, message: "second" },
    ],
  });

describe("sketch edits and hanging solves", () => {
  let editor: FakeEditor;
  let session: SketchSession;
  let rejections: Rejection[];

  beforeEach(() => {
    editor = new FakeEditor();
    rejections = [];
    session = new SketchSession({
      editor,
      layer: new FakeLayer(editor),
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: (r) => {
        rejections.push(r);
        return Promise.resolve("cancel");
      },
      decimalComma: false,
    });
  });

  async function drawLine(): Promise<void> {
    session.setTool("line");
    for (const [u, v] of [
      [0, 0],
      [20, 5],
    ] as const) {
      const [x, y] = px(u, v);
      session.pointerMove(x, y, false);
      await session.pointerDown(x, y, false);
      await session.pointerUp(x, y, false);
    }
  }

  it("says nothing when the user cancelled the solve through the notice", async () => {
    editor.refuse = (name) => (name === "addLine" ? { ok: false, reason: "engine", error: new EngineUserCancelledError(4) } : undefined);
    await drawLine();
    expect(editor.calls.filter((c) => c.name === "addLine")).toHaveLength(1);
    expect(rejections).toEqual([]);
  });

  it("reports a refused sketch state as HC-MAIN-026 with the sketch's name", async () => {
    editor.refuse = (name) => (name === "addLine" ? { ok: false, reason: "engine", error: refusal() } : undefined);
    await drawLine();
    expect(rejections).toHaveLength(1);
    const { t } = makeState("de");
    const text = rejectText(t, rejections[0]!, true, undefined, "Skizze1");
    expect(text.code).toBe("HC-MAIN-026");
    expect(text.title).toBe("Änderung nicht berechnet: Die Berechnung wird nicht fertig");
    expect(text.blocks[0]!.text).toContain("zweimal hängen geblieben oder abgestürzt (beim Lösen der Skizze „Skizze1“)");
    // A refused sketch change was never committed: Ctrl+Z would take back the change before it, so the text must not advise it.
    expect(text.blocks[0]!.text).not.toContain("Strg+Z");
    expect(text.blocks[0]!.text).toContain("Die Änderung wurde nicht übernommen, die Skizze ist unverändert");
    expect(text.blocks[0]!.text).toContain("Versuche die Änderung anders");
    expect(text.blocks[0]!.text).toContain("verteile sie auf mehrere Skizzen");
    expect(text.blocks[1]!.text).toContain("content checksum 0123456789abcdef");
    expect(text.offerReference).toBe(false);
    const en = rejectText(makeState("en").t, rejections[0]!, false);
    expect(en.blocks[0]!.text).toContain("twice (while solving the sketch)");
    expect(en.blocks[0]!.text).not.toContain("Ctrl+Z");
    expect(en.blocks[0]!.text).toContain("The change was not applied, the sketch is unchanged");
    expect(en.blocks[0]!.text).toContain("spread them over several sketches");
  });
});

describe("the still computing notice", () => {
  const { t } = makeState("de");
  const busy = (kind: BusyState["context"]["kind"], extra: Partial<BusyState> = {}): BusyState => ({
    id: 3,
    runningId: 3,
    context: { kind },
    since: 1000,
    cancelling: false,
    ...extra,
  });
  const context = { documentName: "Halter.hcube", dirty: false };

  it("shows only after 2 s and counts whole seconds", () => {
    expect(BUSY_NOTICE_DELAY_MS).toBe(2000);
    expect(busyNoticeText(t, null, 99_000, context)).toBeNull();
    expect(busyNoticeText(t, busy("model"), 2999, context)).toBeNull();
    expect(busyNoticeText(t, busy("model"), 3000, context)).toEqual({
      title: "Das Modell wird berechnet … 2 s",
      hint: "Abbrechen nimmt die letzte Änderung zurück.",
      cancelling: false,
    });
    expect(busyNoticeText(t, busy("model"), 5999, context)?.title).toBe("Das Modell wird berechnet … 4 s");
  });

  it("says how far the engine is once it tells: the step, body or pair it works on now", () => {
    const at = (phase: "steps" | "bodies" | "pairs", done: number, total: number) => ({ progress: { phase, done, total } });
    expect(busyNoticeText(t, busy("open", at("steps", 211, 545)), 46_000, context)).toEqual({
      title: "Halter.hcube wird berechnet … 45 s · Schritt 212 von 545",
      hint: "Abbrechen schließt das Dokument wieder; die Datei bleibt unverändert.",
      cancelling: false,
    });
    expect(busyNoticeText(t, busy("model", at("bodies", 0, 315)), 4000, context)?.title).toBe("Das Modell wird berechnet … 3 s · Körper 1 von 315");
    expect(busyNoticeText(t, busy("other", at("pairs", 11, 240)), 4000, context)?.title).toBe("Die Engine rechnet … 3 s · Körperpaar 12 von 240");
    const en = makeState("en").t;
    expect(busyNoticeText(en, busy("open", at("steps", 211, 545)), 46_000, context)?.title).toBe("Computing Halter.hcube … 45 s · Step 212 of 545");
    // Never earlier than without progress.
    expect(busyNoticeText(t, busy("open", at("steps", 211, 545)), 2999, context)).toBeNull();
  });

  it("says that a state ModelSync brought back stays as it is when it is cancelled", () => {
    expect(busyNoticeText(t, busy("restored"), 4000, context)).toEqual({
      title: "Das Modell wird berechnet … 3 s",
      hint: "Abbrechen hält die Berechnung an. Das Dokument bleibt, wie es ist, und wird nicht neu berechnet.",
      cancelling: false,
    });
    expect(busyNoticeText(makeState("en").t, busy("restored"), 4000, context)?.hint).toBe(
      "Cancel stops the computation. The document stays as it is and is not computed again.",
    );
  });

  it("names what runs and what Abbrechen does with it", () => {
    expect(busyNoticeText(t, busy("open"), 4000, context)).toMatchObject({
      title: "Halter.hcube wird berechnet … 3 s",
      hint: "Abbrechen schließt das Dokument wieder; die Datei bleibt unverändert.",
    });
    expect(busyNoticeText(t, busy("open"), 4000, { ...context, dirty: true })?.hint).toBe(
      "Abbrechen hält die Berechnung an; das wiederhergestellte Dokument bleibt offen.",
    );
    expect(busyNoticeText(t, busy("sketch"), 4000, context)).toMatchObject({
      title: "Die Skizze wird gelöst … 3 s",
      hint: "Abbrechen verwirft die letzte Änderung an der Skizze.",
    });
    expect(busyNoticeText(t, busy("other"), 4000, context)).toEqual({ title: "Die Engine rechnet … 3 s", hint: null, cancelling: false });
    expect(busyNoticeText(makeState("en").t, busy("other", { cancelling: true }), 4000, context)).toEqual({
      title: "The engine is computing … 3 s",
      hint: null,
      cancelling: true,
    });
  });
});
