// The report as text (app/src/report/report-text.ts), the contract with the relay (wire.ts) and the list of the last error codes (recent-codes.ts).
import { beforeEach, describe, expect, it } from "vitest";
import { forgetCodes, recentCodes, rememberCode } from "../../../app/src/report/recent-codes.ts";
import {
  emptyDraft,
  ERROR_MAX,
  fieldProblem,
  hasTyped,
  isDraftComplete,
  linesToText,
  reportLines,
  reportPayload,
  type Facts,
  type ReportDraft,
  type ReportLabels,
} from "../../../app/src/report/report-text.ts";
import { cleanText, parseAnswer, parsePayload, REPORT_LIMITS } from "../../../app/src/report/wire.ts";

const labels: ReportLabels = {
  title: "Bug report",
  subject: "Subject",
  what: "What happened",
  steps: "Steps",
  error: "Error",
  system: "System",
  reply: "Reply to",
  none: "(none)",
  shortened: "[shortened]",
  subjectGap: "‹subject›",
  whatGap: "‹what›",
  facts: { version: "Version", windows: "Windows", gpu: "Card", graphics: "Path", memory: "Memory", displays: "Displays", language: "Language", sandbox: "Sandbox", codes: "Codes" },
};
const facts: Facts = { version: "v1", windows: "Windows 11", memory: "16 GB" };
const draft = (extra: Partial<ReportDraft> = {}): ReportDraft => ({ ...emptyDraft(), subject: "Cannot open", what: "It does not open at all.", ...extra });

describe("the report text", () => {
  it("has the sections of the window in their order", () => {
    const text = linesToText(reportLines({ draft: draft({ steps: "1. Open\n2. Look", reply: "max" }), facts, error: "TypeError: x" }, labels));
    expect(text).toBe(
      "Bug report\nSubject: Cannot open\n\nWhat happened\nIt does not open at all.\n\nSteps\n1. Open\n2. Look\n\nError\nTypeError: x\n\nSystem\nVersion: v1\nWindows: Windows 11\nMemory: 16 GB\n\nReply to: max",
    );
  });

  it("leaves out what was unticked, with the heading when nothing is left", () => {
    const off = new Set(["error", "version", "windows", "memory"] as const);
    const text = linesToText(reportLines({ draft: draft({ off }), facts, error: "secret" }, labels));
    expect(text).not.toMatch(/secret|System|Error|v1/);
    expect(text).toContain("Steps\n(none)");
  });

  it("marks empty required fields as gaps", () => {
    const lines = reportLines({ draft: emptyDraft(), facts: {}, error: undefined }, labels);
    expect(lines.filter((l) => l.style === "gap").map((l) => l.text)).toEqual(["‹subject›", "‹what›"]);
  });

  it("shortens a long error text at a line and says so", () => {
    const text = linesToText(reportLines({ draft: draft(), facts: {}, error: Array.from({ length: 900 }, (_, i) => `line ${i}`).join("\n") }, labels));
    expect(text).toContain("[shortened]");
    expect(text.length).toBeLessThan(ERROR_MAX + 400);
    expect(text).not.toContain("line 899");
  });

  it("is a valid request at its largest, below the byte limit", () => {
    const full = draft({ subject: "\u{1F600}".repeat(50), what: "語".repeat(2000), steps: "語".repeat(2000), reply: "語".repeat(100) });
    const everything = Object.fromEntries(Object.keys(labels.facts).map((k) => [k, "語".repeat(300)]));
    expect(isDraftComplete(full)).toBe(true);
    const payload = reportPayload("crash", { draft: full, facts: everything, error: "語".repeat(50_000) }, labels);
    expect(payload.kind).toBe("crash");
    expect(payload.text.endsWith(`Reply to: ${"語".repeat(100)}`)).toBe(true);
    expect(parsePayload(JSON.parse(JSON.stringify(payload)))).toEqual(payload);
    expect(new TextEncoder().encode(JSON.stringify(payload)).length).toBeLessThan(REPORT_LIMITS.bodyMaxBytes);
  });

  it("names an error only while its text is part of the report", () => {
    expect(reportPayload("error", { draft: draft({ off: new Set(["error"]) }), facts, error: "x" }, labels).kind).toBe("general");
    expect(reportPayload("general", { draft: draft(), facts, error: undefined }, labels).kind).toBe("general");
  });
});

describe("the fields", () => {
  it("counts what will be sent, not the blanks around it", () => {
    expect(fieldProblem("subject", draft({ subject: "" }))).toEqual({ kind: "required" });
    expect(fieldProblem("subject", draft({ subject: "  ab  " }))).toEqual({ kind: "short", length: 2, limit: 5 });
    expect(fieldProblem("subject", draft({ subject: "x".repeat(101) }))).toEqual({ kind: "long", length: 101, limit: 100 });
    expect(fieldProblem("what", draft({ what: "123456789 " }))).toEqual({ kind: "short", length: 9, limit: 10 });
    expect(fieldProblem("steps", draft({ steps: "x".repeat(2001) }))?.kind).toBe("long");
    expect(fieldProblem("reply", draft())).toBeUndefined();
    expect(hasTyped(emptyDraft())).toBe(false);
    expect(hasTyped(draft())).toBe(true);
  });
});

describe("the contract with the relay", () => {
  const good = { v: 1, kind: "error", subject: "Cannot open", text: "It does not open at all." };

  it("takes exactly its own shape", () => {
    expect(parsePayload(good)).toEqual(good);
    for (const bad of [null, [], "x", { ...good, extra: 1 }, { ...good, v: 2 }, { ...good, kind: "spam" }, { ...good, subject: "a" }, { ...good, subject: "two\nlines" }, { ...good, subject: 5 }, { ...good, text: "short" }, { ...good, text: "x".repeat(12_001) }, { ...good, text: "turn \u202E around me" }, { ...good, text: "broken \uD800 half of it" }])
      expect(parsePayload(bad)).toBeUndefined();
  });

  it("recognises the relay's answers and nothing else", () => {
    expect(parseAnswer({ ok: true, number: "R-20261218-7K3QF" })).toEqual({ ok: true, number: "R-20261218-7K3QF" });
    expect(parseAnswer({ ok: false, error: "closed" })).toEqual({ ok: false, error: "closed" });
    for (const other of [null, "<html>", { ok: true }, { ok: true, number: "<b>1</b>" }, { ok: false, error: "nope" }, {}]) expect(parseAnswer(other)).toBeUndefined();
  });

  it("cleans line ends and hidden characters", () => {
    expect(cleanText("a\r\nb\rc\td\u0000\u200F\uFEFF")).toBe("a\nb\nc\td");
  });
});

describe("the last error codes", () => {
  beforeEach(forgetCodes);

  it("keeps five, newest first, without repeats, and takes nothing that is no code", () => {
    for (const c of ["HC-FILE-001", "HC-FILE-002", "HC-FILE-001", "HC-MAIN-003", "HC-EXTRUDE-invalid_params", "HC-VIEW-004", "HC-VIEW-005", "C:\\Users\\Max", "HC-x"]) rememberCode(c);
    expect(recentCodes()).toEqual(["HC-VIEW-005", "HC-VIEW-004", "HC-EXTRUDE-invalid_params", "HC-MAIN-003", "HC-FILE-001"]);
  });
});
