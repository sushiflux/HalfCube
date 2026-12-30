// The stored answers for the side table: the bodies are those of sideTable(), the answers have the shape of the protocol and say what the table is made of, and the release
// engine, when it is there and knows the commands, still gives the same.
import { describe, expect, it } from "vitest";
import { documentProblems } from "../../../app/src/document/index.ts";
import { basisOf, toView } from "../../../app/src/drawing/viewspace.ts";
import { STORED_VIEWS } from "../../fixtures/drawing/drawing-answers.ts";
import { sideTableAnswers } from "../../fixtures/drawing/side-table.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine } from "../engine/helpers/harness.ts";
import { commandProblems, engineMessageProblems } from "../engine/helpers/schema.ts";
import { sideTable } from "./box-assembly.ts";

const table = sideTableAnswers();
const boxes = sideTable();
const AXES = ["x", "y", "z"] as const;

describe("the stored side table", () => {
  it("is a valid document with requests and answers in the shape of the protocol", () => {
    expect(documentProblems(table.document)).toEqual([]);
    const { requests: r, answers: a } = table;
    for (const [i, c] of [r.views, r.anchors, r.parts, ...r.spots, ...r.facts, ...r.thickness].entries()) expect(commandProblems({ id: i + 1, ...c })).toEqual([]);
    for (const m of [a.views.message, a.anchors, a.parts, ...a.spots, ...a.facts, ...a.thickness]) expect(engineMessageProblems({ ...m, replyTo: 1 })).toEqual([]);
  });

  it("has the bodies of sideTable() at their places, in its order", () => {
    expect(table.bodies.map((b) => b.name)).toEqual(boxes.map((b) => b.name));
    table.requests.anchors.anchors.forEach((request, i) => {
      if (request.kind !== "extent" || request.entries?.length !== 1) return;
      const answer = table.answers.anchors.anchors[i]!;
      const { min, max } = boxes[request.entries[0]!]!;
      if (answer.state !== "ok" || answer.shape.kind !== "range") throw new Error("no range");
      expect(answer.shape.low).toBeCloseTo(min[request.axis], 6);
      expect(answer.shape.high).toBeCloseTo(max[request.axis], 6);
    });
  });

  it("finds the equal parts however they are built, with their sizes", () => {
    const { bodies } = table.answers.parts;
    expect(bodies.map((b) => b.same)).toEqual([0, 1, 1, 1, 1, 5, 5, 7, 7, 9]);
    const sizes = bodies.map(({ size }) => (size?.kind === "board" ? [size.length, size.width, size.thickness].map((x) => Math.round(x * 1e6) / 1e6) : null));
    boxes.forEach(({ min, max }, i) => expect(sizes[i]).toEqual(AXES.map((a) => max[a] - min[a]).sort((p, q) => q - p)));
  });

  it("names places inside the outline of each body, and the top hides everything from above", () => {
    expect(table.spots("top").map((s) => s.state)).toEqual(["seen", ...Array<string>(9).fill("hidden")]);
    for (const kind of STORED_VIEWS)
      table.spots(kind).forEach((spot, i) => {
        if (spot.state !== "seen") return;
        const { min, max } = boxes[i]!;
        const corners = [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => toView(basisOf(kind), { x, y, z }))));
        expect(spot.u).toBeGreaterThan(Math.min(...corners.map((c) => c.u)));
        expect(spot.u).toBeLessThan(Math.max(...corners.map((c) => c.u)));
        expect(spot.v).toBeGreaterThan(Math.min(...corners.map((c) => c.v)));
        expect(spot.v).toBeLessThan(Math.max(...corners.map((c) => c.v)));
      });
  });

  it("measures the thickness at a place", () => {
    const [top, apron, border] = table.answers.thickness.map((t) => t.thickness);
    expect(top).toMatchObject({ state: "ok", face: "f1:bottom", flat: true, parallel: true });
    expect(top?.state === "ok" && top.distance).toBeCloseTo(22, 9);
    expect(apron).toMatchObject({ state: "ok", face: "f6:back", parallel: true });
    expect(apron?.state === "ok" && apron.distance).toBeCloseTo(19, 9);
    expect(border).toEqual({ state: "unclear", reason: "border" });
  });
});

/** Where two answers differ. Numbers may do so in the last places on another processor. */
function differences(now: unknown, stored: unknown, at = ""): string[] {
  if (typeof now === "number" && typeof stored === "number") return Math.abs(now - stored) < 1e-6 ? [] : [`${at}: ${now} instead of ${stored}`];
  if (now && stored && typeof now === "object" && typeof stored === "object") {
    const keys = new Set([...Object.keys(now), ...Object.keys(stored)]);
    return [...keys].flatMap((key) => differences((now as Record<string, unknown>)[key], (stored as Record<string, unknown>)[key], `${at}/${key}`));
  }
  return now === stored ? [] : [`${at}: ${String(now)} instead of ${String(stored)}`];
}

describeUnless(skipUnlessNativeRelease, "the side table in the release engine", () => {
  it("gets the stored answers", async (context) => {
    const { client, schemaErrors } = await startEngine({ kind: "native", path: nativeReleaseExe });
    try {
      await client.request({ type: "model.sync", revision: 1, document: table.document, purpose: "commit" }).reply;
      const { requests: r, answers: a } = table;
      const pairs = [[r.parts, a.parts], ...r.spots.map((c, i) => [c, a.spots[i]]), ...r.thickness.map((c, i) => [c, a.thickness[i]])] as const;
      for (const [command, stored] of pairs) {
        let message: Record<string, unknown>;
        try {
          message = { ...(await client.request(command as Parameters<typeof client.request>[0]).reply).message };
        } catch (e) {
          // An engine from before these commands says so; everything else is an error.
          if ((e as { code?: string }).code !== "unsupported_command" && (e as { code?: string }).code !== "unknown_command") throw e;
          context.skip("the release engine is older than these commands");
          return;
        }
        delete message.replyTo;
        expect(differences({ ...message, timeMs: 1 }, stored)).toEqual([]);
      }
      expect(schemaErrors).toEqual([]);
    } finally {
      await client.stop();
    }
  });
});
