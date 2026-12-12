// The overlap entry (analyses/interference): which bodies it asks the engine about, the list of pairs with names, volumes and the box around each overlap in both
// languages and in the document's unit, what is drawn in the view (the overlaps, the places where bodies only touch), the words of the kind (no word the owner
// ruled out), bodies that cannot be checked and pairs that failed (named, never dropped), the limit and the stop of a check, answers for bodies that changed
// meanwhile (never drawn), and the request itself with what comes back of it.
import { describe, expect, it } from "vitest";
import { BuildMemo } from "../../../app/src/analyses/content.ts";
import { chosenOf, INTERFERENCE_CHANNEL, interferenceReply, interferenceWants, pairId, type InterferenceFacts, type InterferenceReply, type PairMesh } from "../../../app/src/analyses/interference/content.ts";
import { chipText, extentLine, volumeText, type OverlapFormat } from "../../../app/src/analyses/interference/format.ts";
import { rulesOf } from "../../../app/src/analyses/rules.ts";
import { analysisOf } from "../../../app/src/analyses/registry.ts";
import { analysisUiOf } from "../../../app/src/analyses/ui-registry.ts";
import type { AnalysisOf } from "../../../app/src/analyses/types.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { EngineCommandError, EngineUserCancelledError } from "../../../app/src/engine/errors.ts";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { InterferenceResult } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import { AnalysisStore, buildAnalysisContent, planRequests, sameContent } from "../../../app/src/screens/main/analysis-content.ts";

const tIn = (language: "de" | "en"): Translate => (key, params) => formatMessage(lookup(catalogues[language], key), params);
const de = { t: tIn("de"), decimalComma: true };
const en = { t: tIn("en"), decimalComma: false };

type Entry = AnalysisOf<"interference">;
const entryOf = (over: Partial<Entry> & Record<string, unknown> = {}): Entry => ({ id: "a1", kind: "interference", name: "Überlappung 1", visible: true, target: { kind: "allBodies" }, showTouching: false, ...over });

interface BodySpec {
  id: string;
  name?: string;
  visible?: boolean;
}

function docOf(bodies: BodySpec[], entries: Analysis[], unit: "mm" | "in" = "mm"): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil" });
  return {
    ...base,
    settings: { ...base.settings, lengthUnit: unit },
    components: [{ ...base.components[0]!, id: "root", name: "Teil", bodies: bodies.map((b, i) => ({ id: b.id, name: b.name ?? `Körper${i + 1}`, createdBy: `f${i + 2}`, visible: b.visible ?? true })) }],
    timeline: [],
    analyses: entries,
  };
}

const body = (id: string, over: Record<string, unknown> = {}) => ({ id, featureId: "x", meshKey: `k-${id}`, preview: false, volume: 1, area: 1, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, faces: [], edges: [], mesh: {}, ...over });
const viewOf = (bodies: readonly object[], over: Record<string, unknown> = {}): ModelView => ({ revision: 3, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies, ...over }) as unknown as ModelView;

/** The overlap of a pair as a box of the given corner and size: eight corners, twelve triangles. */
function overlap(a: string, b: string, min: [number, number, number], size: [number, number, number]): PairMesh {
  const [x, y, z] = min;
  const [w, d, h] = size;
  const positions = Float32Array.from([x, y, z, x + w, y, z, x + w, y + d, z, x, y + d, z, x, y, z + h, x + w, y, z + h, x + w, y + d, z + h, x, y + d, z + h]);
  const indices = Uint32Array.from([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]);
  return {
    a,
    b,
    volume: w * d * h,
    bbox: { min: { x, y, z }, max: { x: x + w, y: y + d, z: z + h } },
    positions,
    normals: new Float32Array(positions.length),
    indices,
  };
}

const result = (stamps: [string, string][], over: Partial<Extract<InterferenceReply, { kind: "result" }>> = {}): InterferenceReply => ({
  kind: "result",
  bodies: stamps.map(([id, meshKey]) => ({ body: id, meshKey })),
  candidates: 1,
  pairs: [],
  touching: [],
  failed: [],
  timeMs: 1,
  ...over,
});

const stampsOf = (view: ModelView): [string, string][] => view.bodies.map((b) => [b.id, b.meshKey]);

/** The built entry after the engine answered with `reply` (or, with undefined, before it answered). */
function built(doc: HalfCubeDocument, view: ModelView, reply: InterferenceReply | undefined, locale = de, memo = new BuildMemo()) {
  const store = new AnalysisStore();
  const want = planRequests(doc, view).others[0];
  if (want && reply) store.set(want.channel, want.key, { state: "ready", value: reply });
  return { ...buildAnalysisContent(doc, view, store, { shaded: true, locale }, memo), store, want };
}
const factsOf = (doc: HalfCubeDocument, built: { statuses: Map<string, { facts?: unknown }> }): InterferenceFacts => built.statuses.get(doc.analyses![0]!.id)!.facts as InterferenceFacts;

describe("the kind", () => {
  it("is offered, covers every visible body or at least two chosen ones, and has its properties", () => {
    expect(rulesOf("interference").ready).toBe(true);
    expect(rulesOf("interference").targets.kinds).toEqual(["allBodies", "bodies"]);
    expect(analysisUiOf("interference")?.Target).toBeTypeOf("function");
    expect(analysisUiOf("interference")?.More).toBeTypeOf("function");
    expect(analysisUiOf("interference")?.Active).toBeTypeOf("function");
  });

  it("starts on two selected bodies, otherwise on every body", () => {
    const start = (selection: object[]) => analysisOf("interference").startTarget({ doc: docOf([], []), view: viewOf([]), selectedSketchId: null, selection } as never);
    expect(start([])).toEqual({ kind: "allBodies" });
    expect(start([{ kind: "body", bodyId: "b1" }])).toEqual({ kind: "allBodies" });
    expect(start([{ kind: "body", bodyId: "b1" }, { kind: "body", bodyId: "b2" }, { kind: "face", bodyId: "b3", faceId: 1 }])).toEqual({ kind: "bodies", bodies: ["b1", "b2"] });
  });
});

describe("what the engine is asked", () => {
  const doc = docOf([{ id: "b1" }, { id: "b2" }, { id: "b3", visible: false }, { id: "m1" }], [entryOf()]);
  const view = viewOf([body("b1"), body("b2"), body("b3"), body("m1", { kind: "mesh" })]);

  it("is one request for the visible solids together; hidden bodies and bodies of a mesh file stay out", () => {
    const wants = interferenceWants({ doc, view }, entryOf());
    expect(wants).toHaveLength(1);
    expect(wants[0]!.channel).toBe(INTERFERENCE_CHANNEL);
    expect(wants[0]!.bodies).toEqual([{ id: "b1", meshKey: "k-b1" }, { id: "b2", meshKey: "k-b2" }]);
    expect(planRequests(doc, view).others).toHaveLength(1);
  });

  it("names the version of every body in its key, so a changed body is asked again, and the touching setting too", () => {
    const keyOf = (v: ModelView, e = entryOf()) => interferenceWants({ doc, view: v }, e)[0]!.key;
    const first = keyOf(view);
    expect(keyOf(viewOf([body("b1"), body("b2", { meshKey: "k-b2-new" }), body("b3"), body("m1", { kind: "mesh" })]))).not.toBe(first);
    expect(keyOf(view)).toBe(first);
    expect(keyOf(view, entryOf({ showTouching: true }))).not.toBe(first);
  });

  it("is nothing while fewer than two solids are built", () => {
    expect(interferenceWants({ doc, view: viewOf([body("b1")]) }, entryOf())).toEqual([]);
    expect(interferenceWants({ doc: docOf([{ id: "b1" }, { id: "b2" }], [entryOf({ target: { kind: "bodies", bodies: ["b1", "b2"] } })]), view: viewOf([body("b1"), body("b2", { preview: true })]) }, entryOf({ target: { kind: "bodies", bodies: ["b1", "b2"] } }))).toEqual([]);
  });

  it("asks for the touching pairs only on request, and can be cancelled: by the user through the notice, and by the window when no entry needs it any more", async () => {
    const sent: { command: CommandInput; options: object }[] = [];
    const service = {
      request: (command: CommandInput, options: object) => {
        sent.push({ command, options });
        return Promise.resolve({ message: { type: "interferenceResult", replyTo: 1, revision: 3, bodies: [{ body: "b1", meshKey: "k-b1" }, { body: "b2", meshKey: "k-b2" }], candidates: 0, pairs: [], touching: [], failed: [], timeMs: 0 }, payload: null });
      },
    } as unknown as AnalysisService;
    const { signal } = new AbortController();
    await interferenceWants({ doc, view }, entryOf())[0]!.ask(service, signal);
    await interferenceWants({ doc, view }, entryOf({ showTouching: true }))[0]!.ask(service);
    expect(sent[0]!.command).toEqual({ type: "inspect.interference", bodies: ["b1", "b2"] });
    expect(sent[1]!.command).toEqual({ type: "inspect.interference", bodies: ["b1", "b2"], touching: true });
    expect(sent[0]!.options).toEqual({ busy: { kind: "other" }, signal });
  });

  it("turns the refusal at the pair limit into an answer with the numbers, and passes every other error on (a stop too: analyses/requests.ts names it)", async () => {
    const refusing = (error: unknown) => ({ request: () => Promise.reject(error) }) as unknown as AnalysisService;
    const want = interferenceWants({ doc, view }, entryOf())[0]!;
    const limit = new EngineCommandError({ type: "error", replyTo: 1, code: "limit_exceeded", message: "too many", limit: { what: "interferencePairs", actual: 2500, allowed: 2000 } }, 1);
    await expect(want.ask(refusing(limit))).resolves.toEqual({ kind: "limit", found: 2500, allowed: 2000 });
    const stop = new EngineUserCancelledError(1);
    await expect(want.ask(refusing(stop))).rejects.toBe(stop);
    const other = new EngineCommandError({ type: "error", replyTo: 1, code: "unknown_body", message: "no b2" }, 1);
    await expect(want.ask(refusing(other))).rejects.toBe(other);
  });
});

describe("the answer of the engine", () => {
  it("is read from the payload: the buffers of every overlap are views, not copies", () => {
    const p = overlap("b1", "b2", [1, 2, 3], [4, 5, 6]);
    const bytes = new ArrayBuffer(p.positions.byteLength + p.normals.byteLength + p.indices.byteLength);
    new Float32Array(bytes, 0, p.positions.length).set(p.positions);
    new Uint32Array(bytes, p.positions.byteLength + p.normals.byteLength, p.indices.length).set(p.indices);
    const message = {
      type: "interferenceResult",
      replyTo: 1,
      revision: 2,
      bodies: [{ body: "b1", meshKey: "k1" }, { body: "b2", meshKey: "k2" }],
      candidates: 1,
      pairs: [
        {
          a: "b1",
          b: "b2",
          volume: p.volume,
          bbox: p.bbox,
          mesh: {
            vertexCount: 8,
            triangleCount: 12,
            origin: { x: 0, y: 0, z: 0 },
            positions: { offset: 0, byteLength: p.positions.byteLength },
            normals: { offset: p.positions.byteLength, byteLength: p.normals.byteLength },
            indices: { offset: p.positions.byteLength + p.normals.byteLength, byteLength: p.indices.byteLength },
          },
        },
      ],
      touching: [],
      failed: [],
      timeMs: 3,
    } as unknown as InterferenceResult;
    const reply = interferenceReply(message, bytes);
    expect(reply.kind).toBe("result");
    if (reply.kind !== "result") return;
    expect(reply.pairs[0]!.positions.buffer).toBe(bytes);
    expect(Array.from(reply.pairs[0]!.positions)).toEqual(Array.from(p.positions));
    expect(Array.from(reply.pairs[0]!.indices)).toEqual(Array.from(p.indices));
    expect(() => interferenceReply(message, new ArrayBuffer(8))).toThrow(/payload/);
  });
});

describe("the list of pairs", () => {
  // A lid 0.5 mm too wide for its box, and a pin that goes into the wall.
  const doc = docOf([{ id: "b1", name: "Schachtel" }, { id: "b2", name: "Deckel" }, { id: "b3", name: "Bolzen" }], [entryOf()]);
  const view = viewOf([body("b1"), body("b2"), body("b3")]);
  const pairs = [overlap("b1", "b2", [10, 0, 0], [0.5, 50, 20]), overlap("b1", "b3", [20, 5, 5], [10, 10, 12])];
  const answer = result(stampsOf(view), { candidates: 2, pairs });

  it("lists the pairs with their names, the volume, and the box around each overlap with every side named by its axis, the largest first", () => {
    const b = built(doc, view, answer);
    const facts = factsOf(doc, b);
    expect(b.statuses.get("a1")).toMatchObject({ state: "ready", missing: 0 });
    expect(facts.answered).toBe(true);
    expect(facts.checked).toBe(3);
    expect(facts.candidates).toBe(2);
    expect(facts.pairs.map((p) => [p.aName, p.bName, p.volume])).toEqual([["Schachtel", "Bolzen", 1200], ["Schachtel", "Deckel", 500]]);
    expect(facts.pairs[1]!.extent).toEqual({ x: 0.5, y: 50, z: 20 });
    const format: OverlapFormat = { ...de, settings: doc.settings };
    expect(extentLine(format, facts.pairs[1]!.extent)).toBe("Ausdehnung X 0,5 · Y 50 · Z 20 mm");
    expect(volumeText(format, 500)).toBe("500");
    expect(chipText(format, 3035)).toBe("Überlappung 3035 mm³");
  });

  it("says the same in English with a decimal point", () => {
    const b = built(doc, view, answer, en);
    const facts = factsOf(doc, b);
    const format: OverlapFormat = { ...en, settings: doc.settings };
    expect(extentLine(format, facts.pairs[1]!.extent)).toBe("Extent X 0.5 · Y 50 · Z 20 mm");
    expect(chipText(format, 3035)).toBe("Overlap 3035 mm³");
  });

  it("gives volume and sizes in the unit of the document", () => {
    const inch = docOf(doc.components[0]!.bodies, [entryOf()], "in");
    const format: OverlapFormat = { ...en, settings: inch.settings };
    // 25.4 mm is 1 in: a box of 25.4 mm on every side is 1 in³.
    expect(volumeText(format, 25.4 ** 3)).toBe("1");
    expect(chipText(format, 25.4 ** 3)).toBe("Overlap 1 in³");
    expect(extentLine(format, { x: 25.4, y: 50.8, z: 12.7 })).toBe("Extent X 1 · Y 2 · Z 0.5 in");
  });

  it("writes a volume like every checking tool: no groups, the decimals of the document, and never 0 for a real overlap", () => {
    const format: OverlapFormat = { ...de, settings: doc.settings };
    expect(volumeText(format, 3035.4)).toBe("3035,4");
    expect(volumeText(format, 123456.7)).toBe("123456,7");
    expect(volumeText(format, 12.3456)).toBe("12,346");
    expect(volumeText(format, 1.2346e-7)).toBe("1,235e-7");
    expect(volumeText({ ...format, settings: { ...doc.settings, lengthUnit: "in" } }, 8)).toBe("0,0004882");
    expect(volumeText(format, 0)).toBe("0");
  });

  it("gives the view one overlap per pair, with the buffers of the answer, and the box of the list is the box of the buffers", () => {
    const b = built(doc, view, answer);
    expect(b.content.volumes).toHaveLength(2);
    expect(b.content.volumes!.map((v) => [v.key, v.bodies, v.emphasized])).toEqual([
      ["a1:b1|b3", ["b1", "b3"], false],
      ["a1:b1|b2", ["b1", "b2"], false],
    ]);
    expect(b.content.volumes![1]!.positions).toBe(pairs[0]!.positions);
    // The point a label is attached to lies on the overlap itself.
    const anchor = factsOf(doc, b).pairs[1]!.anchor;
    const positions = b.content.volumes![1]!.positions;
    const onSurface = Array.from({ length: positions.length / 3 }, (_, i) => [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]).some((p) => p[0] === anchor[0] && p[1] === anchor[1] && p[2] === anchor[2]);
    expect(onSurface).toBe(true);
  });

  it("marks the pair that is chosen, and lets the same buffers stay for the others", () => {
    const memo = new BuildMemo();
    const plain = built(doc, view, answer, de, memo);
    const chosenDoc = { ...doc, analyses: [entryOf({ chosen: pairId("b1", "b2") })] };
    const chosen = built(chosenDoc, view, answer, de, memo);
    expect(chosenOf(chosenDoc.analyses[0]!)).toBe("b1|b2");
    expect(factsOf(chosenDoc, chosen).chosen).toBe("b1|b2");
    expect(chosen.content.volumes!.map((v) => v.emphasized)).toEqual([false, true]);
    // The other overlap is the very same object, the chosen one shares its buffers: only the emphasis is new.
    expect(chosen.content.volumes![0]).toBe(plain.content.volumes![0]);
    expect(chosen.content.volumes![1]!.positions).toBe(plain.content.volumes![1]!.positions);
    expect(sameContent(plain.content, chosen.content)).toBe(false);
    // A pair that is not there any more is not "chosen".
    const gone = { ...doc, analyses: [entryOf({ chosen: "b9|b8" })] };
    expect(factsOf(gone, built(gone, view, answer)).chosen).toBeNull();
  });

  it("makes the very same content again while nothing changed (nothing is uploaded again)", () => {
    const memo = new BuildMemo();
    const first = built(doc, view, answer, de, memo);
    const second = built(doc, view, answer, de, memo);
    expect(sameContent(first.content, second.content)).toBe(true);
  });

  it("says that nothing overlaps when the answer holds no pair, and counts what was looked at", () => {
    const none = result(stampsOf(view), { candidates: 0 });
    const b = built(doc, view, none);
    expect(b.statuses.get("a1")).toMatchObject({ state: "ready" });
    expect(factsOf(doc, b)).toMatchObject({ answered: true, pairs: [], checked: 3, candidates: 0 });
    expect(b.content.volumes ?? []).toEqual([]);
  });
});

describe("bodies that only touch, bodies that cannot be checked and pairs that failed", () => {
  const doc = docOf([{ id: "b1", name: "Schachtel" }, { id: "b2", name: "Deckel" }, { id: "m1", name: "Scan" }], [entryOf({ showTouching: true })]);
  const view = viewOf([body("b1"), body("b2"), body("m1", { kind: "mesh" })]);
  const stamps: [string, string][] = [["b1", "k-b1"], ["b2", "k-b2"]];

  it("shows the touching places as marks in the view and names the pairs in the list", () => {
    const b = built(doc, view, result(stamps, { touching: [{ a: "b1", b: "b2", point: { x: 1, y: 2, z: 3 } }] }));
    expect(b.content.markers).toEqual([{ key: "a1:touch:b1|b2", look: "touching", point: [1, 2, 3], text: ["Schachtel × Deckel"], bodies: ["b1", "b2"] }]);
    expect(factsOf(doc, b).touching).toEqual([{ id: "b1|b2", aName: "Schachtel", bName: "Deckel" }]);
    expect(factsOf(doc, b).pairs).toEqual([]);
  });

  it("names a body of a mesh file with its reason and checks the rest", () => {
    const b = built(doc, view, result(stamps));
    expect(factsOf(doc, b).skipped).toEqual([{ id: "m1", name: "Scan", reason: "mesh" }]);
    expect(factsOf(doc, b).checked).toBe(2);
    expect(b.statuses.get("a1")!.state).toBe("ready");
    // Even while the engine has not answered yet, the body is named.
    expect(factsOf(doc, built(doc, view, undefined)).skipped).toHaveLength(1);
  });

  it("lists the pairs the kernel could not compare, and does not claim they are free of overlap", () => {
    const failed = [{ a: "b1", b: "b2", problem: { code: "kernel_failed", message: "no" } }] as never;
    const b = built(doc, view, result(stamps, { failed }));
    expect(factsOf(doc, b).failed).toEqual([{ id: "b1|b2", aName: "Schachtel", bName: "Deckel" }]);
    expect(factsOf(doc, b).pairs).toEqual([]);
    expect(b.statuses.get("a1")!.state).toBe("ready");
  });

  it("is empty with its reason when fewer than two solids are left", () => {
    const only = docOf([{ id: "b1" }, { id: "m1", name: "Scan" }], [entryOf()]);
    const b = built(only, viewOf([body("b1"), body("m1", { kind: "mesh" })]), undefined);
    expect(b.statuses.get("a1")).toMatchObject({ state: "empty" });
    expect(factsOf(only, b)).toMatchObject({ checked: 1, answered: false });
    expect(factsOf(only, b).skipped).toHaveLength(1);
  });
});

describe("while the engine is asked, when it refuses and when it stops", () => {
  const doc = docOf([{ id: "b1" }, { id: "b2" }], [entryOf()]);
  const view = viewOf([body("b1"), body("b2")]);

  it("is loading before the answer, and draws no earlier places", () => {
    const b = built(doc, view, undefined);
    expect(b.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(b.content.volumes ?? []).toEqual([]);
  });

  it("says in its own words and with the numbers that there are too many pairs, in both languages", () => {
    const limit: InterferenceReply = { kind: "limit", found: 2500, allowed: 2000 };
    const german = built(doc, view, limit, de).statuses.get("a1")!;
    expect(german).toMatchObject({ state: "failed", code: "limit_exceeded" });
    expect(german.message).toBe("Zu viele Körperpaare auf einmal: 2500 Paare könnten sich überlappen, geprüft werden höchstens 2000. Wähle stattdessen einzelne Körper aus.");
    expect(built(doc, view, limit, en).statuses.get("a1")!.message).toBe("Too many pairs of bodies at once: 2500 pairs could overlap, at most 2000 are checked. Select individual bodies instead.");
    expect((german.facts as InterferenceFacts).limit).toEqual({ found: 2500, allowed: 2000 });
  });

  it("words a stopped check in the language of the window, and an engine failure with the engine's own text", () => {
    const store = new AnalysisStore();
    const want = planRequests(doc, view).others[0]!;
    store.set(want.channel, want.key, { state: "failed", code: "cancelled", message: "stopped (English)" });
    const stopped = buildAnalysisContent(doc, view, store, { shaded: true, locale: de }).statuses.get("a1")!;
    expect(stopped).toMatchObject({ state: "failed", code: "cancelled", message: "Die Prüfung wurde abgebrochen. „Neu berechnen“ startet sie noch einmal." });
    expect((stopped.facts as InterferenceFacts).stopped).toBe(true);
    store.set(want.channel, want.key, { state: "failed", code: "unknown_body", message: "no body b2" });
    expect(buildAnalysisContent(doc, view, store, { shaded: true, locale: de }).statuses.get("a1")).toMatchObject({ state: "failed", code: "unknown_body", message: "no body b2" });
  });
});

describe("answers for bodies that changed meanwhile", () => {
  const doc = docOf([{ id: "b1" }, { id: "b2" }], [entryOf()]);
  const view = viewOf([body("b1"), body("b2")]);
  const answer = result(stampsOf(view), { pairs: [overlap("b1", "b2", [0, 0, 0], [1, 1, 1])] });

  it("are never drawn: when a body has another version the places of the old answer are gone", () => {
    const store = new AnalysisStore();
    const want = planRequests(doc, view).others[0]!;
    store.set(want.channel, want.key, { state: "ready", value: answer });
    expect(buildAnalysisContent(doc, view, store, { shaded: true, locale: de }).content.volumes).toHaveLength(1);
    // The model changed: b2 has a new version, so the next plan has another key and the old answer is not looked at ...
    const changed = viewOf([body("b1"), body("b2", { meshKey: "k-b2-new" })]);
    const next = buildAnalysisContent(doc, changed, store, { shaded: true, locale: de });
    expect(next.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(next.content.volumes ?? []).toEqual([]);
    expect(planRequests(doc, changed).others[0]!.key).not.toBe(want.key);
  });

  it("are not drawn either when the engine computed them on other versions than the ones the key names", () => {
    const stale = result([["b1", "k-b1"], ["b2", "k-b2-old"]], { pairs: [overlap("b1", "b2", [0, 0, 0], [1, 1, 1])] });
    const b = built(doc, view, stale);
    expect(b.statuses.get("a1")).toMatchObject({ state: "loading" });
    expect(b.content.volumes ?? []).toEqual([]);
    expect(factsOf(doc, b).pairs).toEqual([]);
    // Nor an answer that names other bodies, or fewer.
    for (const stamps of [[["b1", "k-b1"]], [["b2", "k-b2"], ["b1", "k-b1"]]] as [string, string][][]) {
      const other = built(doc, view, result(stamps, { pairs: answer.kind === "result" ? answer.pairs : [] }));
      expect(other.statuses.get("a1")).toMatchObject({ state: "loading" });
      expect(other.content.volumes ?? []).toEqual([]);
    }
  });

  it("are dropped from the store when nothing asks for them any more (they hold meshes)", () => {
    const store = new AnalysisStore();
    const plan = planRequests(doc, view);
    store.set(plan.others[0]!.channel, plan.others[0]!.key, { state: "ready", value: answer });
    store.keepOnly(new Set(), new Set(), planRequests(doc, viewOf([body("b1"), body("b2", { meshKey: "other" })])).others);
    expect(store.get(plan.others[0]!.channel, plan.others[0]!.key)).toBeUndefined();
  });

  it("is not asked for an entry whose eye is off", () => {
    const hidden = docOf([{ id: "b1" }, { id: "b2" }], [entryOf({ visible: false })]);
    expect(planRequests(hidden, view).others).toEqual([]);
  });
});

describe("the words of the kind", () => {
  const FORBIDDEN = [/kollision/i, /interferenz/i, /durchdringung/i, /collision/i, /interference/i, /penetration/i];
  const flatten = (value: unknown, path: string): [string, string][] =>
    typeof value === "string" ? [[path, value]] : value && typeof value === "object" ? Object.entries(value).flatMap(([k, v]) => flatten(v, `${path}.${k}`)) : [];

  for (const language of ["de", "en"] as const) {
    it(`never use a word the owner ruled out (${language})`, () => {
      const main = (catalogues[language] as unknown as { main: { analysis: Record<string, Record<string, unknown>> } }).main.analysis;
      const texts = [...flatten(main.interference, "interference"), ...flatten(main.kind!["interference"], "kind"), ...flatten(main.kindHint!["interference"], "kindHint"), ...flatten(main.hint!["interference"], "hint")];
      expect(texts.length).toBeGreaterThan(20);
      for (const [path, text] of texts) for (const word of FORBIDDEN) expect([path, word.test(text)]).toEqual([path, false]);
    });
  }

  it("say briefly what the tool shows where the user meets it: the description, the list and the empty result", () => {
    const de_ = tIn("de");
    const en_ = tIn("en");
    expect(de_("main.analysis.kind.interference")).toBe("Überlappung finden");
    expect(en_("main.analysis.kind.interference")).toBe("Find overlap");
    // The sentence under the properties: where two bodies take up the same space, the lid example, only a check.
    expect(de_("main.analysis.hint.interference")).toContain("denselben Raum");
    expect(de_("main.analysis.hint.interference")).toContain("0,5 mm zu breit");
    expect(de_("main.analysis.hint.interference")).toContain("Nur eine Prüfung");
    expect(en_("main.analysis.hint.interference")).toContain("same space");
    expect(en_("main.analysis.hint.interference")).toContain("0.5 mm too wide");
    expect(en_("main.analysis.hint.interference")).toContain("Only a check");
    // The list: the place is hatched, the size is listed, an overlap is not always a mistake.
    expect(de_("main.analysis.interference.explain")).toContain("nicht immer ein Fehler");
    expect(en_("main.analysis.interference.explain")).toContain("not always a mistake");
    // The empty result.
    expect(de_("main.analysis.interference.none")).toMatch(/^Keine Überlappung\./);
    expect(en_("main.analysis.interference.none")).toMatch(/^No overlap\./);
  });
});
