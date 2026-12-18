// The state of the report window (app/src/report/session.ts): what was typed is never lost before it was sent, an error text is shown only after it was cleaned, and
// what goes out is exactly what the preview shows.
import { describe, expect, it } from "vitest";
import { reportLabels, reportFacts } from "../../../app/src/report/texts.ts";
import { reportTexts } from "../../../app/src/report/open.ts";
import type { ReportBridge, ReportSendResult } from "../../../app/src/report/report-types.ts";
import { createReportSession, reportAsText } from "../../../app/src/report/session.ts";
import type { ReportPayload } from "../../../app/src/report/wire.ts";

const labels = reportLabels(reportTexts);
const info = { canSend: true, system: { osName: "Windows 11 Pro", osBuild: "26100", gpu: { name: "Karte", driver: "1.2" }, memoryGib: 16, displays: [{ width: 2560, height: 1440, scale: 1.25 }] } };
const facts = reportFacts(reportTexts, { info, version: { display: "v1", channel: "nightly" }, graphics: "WebGPU", language: "Deutsch", sandbox: "appcontainer", codes: ["HC-FILE-003"] });
const settled = () => new Promise((done) => setTimeout(done, 0));

function setup(over: Partial<ReportBridge> = {}) {
  const sent: ReportPayload[] = [];
  const saved: unknown[] = [];
  const bridge: ReportBridge = {
    info: () => Promise.resolve(info),
    redact: ({ text, by }) => Promise.resolve(text.replaceAll("max", by)),
    send: (payload) => {
      sent.push(payload);
      return Promise.resolve<ReportSendResult>({ kind: "sent", number: "R-20261218-7K3QF" });
    },
    saveText: (request) => {
      saved.push(request);
      return Promise.resolve({ kind: "saved", displayName: "Bericht.txt" });
    },
    ...over,
  };
  return { session: createReportSession(() => bridge), sent, saved };
}
const fill = (session: ReturnType<typeof setup>["session"]) => {
  session.edit("subject", "Datei geht nicht auf");
  session.edit("what", "Es kommt eine Meldung.");
};

describe("the facts", () => {
  it("are named in the language of the report, and left out when unknown", () => {
    expect(facts).toEqual({
      version: "v1, Nightly",
      windows: "Windows 11 Pro, Build 26100",
      gpu: "Karte, Treiber 1.2",
      graphics: "WebGPU",
      memory: "16 GB",
      displays: "2560 × 1440 (125 %)",
      language: "Deutsch",
      sandbox: "AppContainer",
      codes: "HC-FILE-003",
    });
    expect(Object.keys(reportFacts(reportTexts, { info: undefined, version: { display: "v1", channel: "dev" }, graphics: undefined, language: "Deutsch", sandbox: undefined, codes: [] }))).toEqual(["version", "language"]);
  });
});

describe("sending", () => {
  it("sends exactly the text of the preview, once, and shows the number", async () => {
    const { session, sent } = setup();
    session.open({ kind: "error", error: { text: "Fehler bei max", code: "HC-FILE-003" } }, "<Name>");
    expect(session.get()).toMatchObject({ open: true, cleaning: true, error: undefined });
    fill(session);
    // While the error text is being cleaned nothing can go out.
    await session.send(facts, labels);
    expect(sent).toEqual([]);
    await settled();
    expect(session.get()).toMatchObject({ cleaning: false, error: "Fehler bei <Name>" });
    const shown = reportAsText(session.get(), facts, labels);
    await Promise.all([session.send(facts, labels), session.send(facts, labels)]);
    expect(sent).toEqual([{ v: 1, kind: "error", subject: "Datei geht nicht auf", text: shown }]);
    expect(session.get().phase).toEqual({ kind: "sent", number: "R-20261218-7K3QF" });
    await session.send(facts, labels);
    expect(sent).toHaveLength(1);
  });

  it("does not send while a field has a problem, and marks every one", async () => {
    const { session, sent } = setup();
    session.open({ kind: "general" }, "<Name>");
    session.edit("subject", "ab");
    await session.send(facts, labels);
    expect(session.get()).toMatchObject({ tried: true, phase: { kind: "idle" } });
    expect(sent).toEqual([]);
  });

  it("leaves out what was unticked", async () => {
    const { session, sent } = setup();
    session.open({ kind: "error", error: { text: "geheim", code: "HC-FILE-003" } }, "<Name>");
    await settled();
    fill(session);
    session.toggle("error", false);
    session.toggle("gpu", false);
    await session.send(facts, labels);
    expect(sent[0]?.kind).toBe("general");
    expect(sent[0]?.text).not.toMatch(/geheim|Karte/);
    expect(sent[0]?.text).toContain("WebGPU");
  });
});

describe("nothing typed is lost", () => {
  it("keeps the texts through a failure, closing and another error, and starts empty after a success", async () => {
    let answer: ReportSendResult = { kind: "error", error: { code: "HC-REPORT-001", systemText: "net::ERR_INTERNET_DISCONNECTED" } };
    const { session } = setup({ send: () => Promise.resolve(answer) });
    session.open({ kind: "general" }, "<Name>");
    fill(session);
    await session.send(facts, labels);
    expect(session.get().phase).toMatchObject({ kind: "failed", failure: { code: "HC-REPORT-001" } });
    session.close();
    session.open({ kind: "error", error: { text: "Neuer Fehler", code: "HC-FILE-001" } }, "<Name>");
    await settled();
    expect(session.get()).toMatchObject({ open: true, phase: { kind: "idle" }, error: "Neuer Fehler" });
    expect(session.get().draft.subject).toBe("Datei geht nicht auf");
    answer = { kind: "sent", number: "R-20261218-7K3QF" };
    await session.send(facts, labels);
    session.close();
    session.open({ kind: "general" }, "<Name>");
    expect(session.get().draft.subject).toBe("");
    expect(session.get().error).toBeUndefined();
  });

  it("turns a broken bridge into an error with a code", async () => {
    const { session } = setup({ send: () => Promise.reject(new Error("gone")), saveText: () => Promise.reject(new Error("gone too")) });
    session.open({ kind: "general" }, "<Name>");
    fill(session);
    await session.send(facts, labels);
    expect(session.get().phase).toEqual({ kind: "failed", failure: { code: "HC-REPORT-008", systemText: "gone" } });
    session.dismissFailure();
    expect(session.get().phase).toEqual({ kind: "idle" });
    await session.save("text", { suggestedName: "a", title: "b", filterName: "c" });
    expect(session.get().phase).toMatchObject({ kind: "failed", failure: { systemText: "gone too" } });
  });

  it("saves the report as a file and names it, until something is changed", async () => {
    const { session, saved } = setup();
    session.open({ kind: "general" }, "<Name>");
    await session.save("text", { suggestedName: "Fehlerbericht", title: "Speichern", filterName: "Text" });
    expect(saved).toEqual([{ text: "text", suggestedName: "Fehlerbericht", labels: { title: "Speichern", filterName: "Text" } }]);
    expect(session.get().savedAs).toBe("Bericht.txt");
    session.edit("subject", "x");
    expect(session.get().savedAs).toBeUndefined();
  });
});

describe("cleaning", () => {
  it("shows only the code when the names could not be taken out", async () => {
    const { session } = setup({ redact: () => Promise.reject(new Error("no")) });
    session.open({ kind: "error", error: { text: "Fehler bei max", code: "HC-FILE-003" } }, "<Name>");
    await settled();
    expect(session.get()).toMatchObject({ error: "HC-FILE-003", cleaning: false });
    const without = createReportSession(() => undefined);
    without.open({ kind: "error", error: { text: "Fehler bei max", code: "HC-FILE-003" } }, "<Name>");
    await settled();
    expect(without.get()).toMatchObject({ error: "HC-FILE-003", asked: true, info: undefined });
  });

  it("ignores an answer that belongs to an earlier opening", async () => {
    const answers: ((text: string) => void)[] = [];
    const { session } = setup({ redact: () => new Promise((done) => answers.push(done)) });
    session.open({ kind: "error", error: { text: "a", code: "HC-FILE-001" } }, "<Name>");
    session.open({ kind: "error", error: { text: "b", code: "HC-FILE-002" } }, "<Name>");
    answers[1]?.("second");
    answers[0]?.("first");
    await settled();
    expect(session.get().error).toBe("second");
  });
});
