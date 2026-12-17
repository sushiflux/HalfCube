// The thread step kind (packages 4h and 4h-m, cosmetic and modelled thread) on the app side: its register entry, the table of the standard and the
// size rules, what the view's mesh tells about a cylindrical face, the dialog form, the step as a document value, the document rules and naming
// rule 6, the commands `thread.create` and `thread.edit`, the dialog command as a state machine, and the dialog's words for the three cases of
// thread_not_cylinder and the two problems of a modelled thread.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { HalfCubeDocument, ThreadFeature } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { METRIC_SIZES } from "../../../app/src/steps/hole/standards.ts";
import { ThreadCommand } from "../../../app/src/steps/thread/command.ts";
import { cylinderOfFace, cylinderOfStored, cylinderPick } from "../../../app/src/steps/thread/face-cylinder.ts";
import { threadFeature, withThread, type ThreadValues } from "../../../app/src/steps/thread/feature.ts";
import { threadSetName } from "../../../app/src/document/kinds/thread.ts";
import { finePitches, maxPitch, threadDesignation } from "../../../app/src/steps/common/metric-pitches.ts";
import { chosenOf, defaultForm, formOfFeature, putSize, readForm, readSize, SLOW_TURNS, turnsOf, withPitch, withSizeText } from "../../../app/src/steps/thread/form.ts";
import { ownProblemWords } from "../../../app/src/steps/thread/messages.ts";
import { THREAD_RANK } from "../../../app/src/steps/thread/spec.ts";
import {
  ISO_METRIC_COARSE,
  minorDiameter,
  profileDepth,
  readDesignation,
  sizeByText,
  sizeFits,
  sizeText,
  standardOf,
  suggestSize,
  tapDrill,
  THREAD_STANDARDS,
} from "../../../app/src/steps/thread/standards.ts";
import { hostOf } from "../../../app/src/steps/thread/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const iso = THREAD_STANDARDS.isoMetric;
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const SIDE = { body: "b1", face: "f2:side:l1" };

/**
 * A cylinder face as the engine sends it: radius r about the z axis from z0 to z1, `segments` quads, each vertex with the exact surface normal
 * pointing out of the material (outward for a shaft, towards the axis for the wall of a hole).
 */
function cylinderBody(r: number, z0: number, z1: number, internal: boolean, centre: [number, number] = [0, 0], segments = 24) {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const a = (2 * Math.PI * i) / segments;
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (const z of [z0, z1]) {
      positions.push(centre[0] + r * c, centre[1] + r * s, z);
      normals.push(internal ? -c : c, internal ? -s : s, 0);
    }
  }
  for (let i = 0; i < segments; i += 1) {
    const k = i * 2;
    indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  const triangles = indices.length / 3;
  return {
    id: "b1",
    preview: false,
    faces: [
      { name: "f2:side:c1", surface: "cylinder" as const, triangleStart: 0, triangleCount: triangles },
      { name: "f2:end", surface: "plane" as const, triangleStart: 0, triangleCount: 1 },
    ],
    mesh: {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint32Array(indices),
      triangleFace: new Uint32Array(triangles),
      edgePoints: new Float32Array(0),
    },
  };
}

describe("the register", () => {
  it("has the kind in the menu of the group Erstellen, repeatable, with its commands; it makes no body and changes none", () => {
    const d = descriptorOf("thread")!;
    expect(d.toolbar).toMatchObject({ group: "create", button: false, rank: THREAD_RANK, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
    const step = threadFeature({ id: "f9", name: "Gewinde1", face: SIDE, standard: "isoMetric", size: "M10", pitch: mmQ(1.5), fit: "6g", internal: false, extent: { full: true } }, { component: "root" });
    expect(d.makesBody(step)).toBe(false);
    expect(d.changesBodies(step)).toEqual([]);
    expect(d.affectedBodies(step)).toEqual(["b1"]);
  });
});

describe("the standard", () => {
  it("has the ISO 261 coarse pitches from M1.6 to M36, smallest first", () => {
    expect(ISO_METRIC_COARSE.map((s) => `${s.name}x${s.pitch}`)).toEqual([
      "M1.6x0.35", "M1.8x0.35", "M2x0.4", "M2.5x0.45", "M3x0.5", "M3.5x0.6", "M4x0.7", "M5x0.8", "M6x1", "M7x1",
      "M8x1.25", "M10x1.5", "M12x1.75", "M14x2", "M16x2", "M18x2.5", "M20x2.5", "M22x2.5", "M24x3", "M27x3", "M30x3.5", "M33x3.5", "M36x4",
    ]);
    expect(iso.fit).toEqual({ outer: "6g", inner: "6H" });
    expect(standardOf("isoMetric")).toBe(iso);
    expect(standardOf("toString")).toBeUndefined();
  });

  it("works with the ISO 68-1 basic profile: 5/8 H deep, the minor diameter and the tap drill", () => {
    expect(profileDepth(1.5)).toBeCloseTo(0.811899, 6);
    expect(minorDiameter({ diameter: 10, pitch: 1.5 })).toBeCloseTo(8.376202, 6);
    expect(tapDrill({ diameter: 10, pitch: 1.5 })).toBe(8.5);
  });

  it("reads a size from its name in the usual spellings and writes it in the language's", () => {
    for (const text of ["M10", "m10", " M 10 ", "10"]) expect(sizeByText(iso, text)?.name).toBe("M10");
    expect(sizeByText(iso, "M1,6")?.name).toBe("M1.6");
    expect(sizeByText(iso, "M1.6")?.name).toBe("M1.6");
    for (const text of ["M9", "M10x1", "", "abc", "M100"]) expect(sizeByText(iso, text)).toBeUndefined();
    expect(sizeText({ name: "M1.6" }, true)).toBe("M1,6");
    expect(sizeText({ name: "M1.6" }, false)).toBe("M1.6");
  });

  it("has finer pitches than the coarse one for every size, coarsest first", () => {
    for (const s of ISO_METRIC_COARSE) {
      const fine = finePitches(s.name);
      expect([s.name, fine.length > 0]).toEqual([s.name, true]);
      for (const [i, p] of fine.entries()) expect([s.name, p < (i === 0 ? s.pitch : fine[i - 1]!)]).toEqual([s.name, true]);
    }
    // The selection of ISO 262 for screws and nuts is part of it.
    expect([finePitches("M8"), finePitches("M10"), finePitches("M12"), finePitches("M24"), finePitches("M36")]).toEqual([[1, 0.75], [1.25, 1, 0.75], [1.5, 1.25, 1], [2, 1.5, 1], [3, 2, 1.5]]);
    expect(finePitches("M9")).toEqual([]);
  });

  it("writes and reads the designation: the pitch is named unless it is the coarse one", () => {
    expect(threadDesignation("M12", 1.75, 1.75, true)).toBe("M12");
    expect(threadDesignation("M12", 1.25, 1.75, true)).toBe("M12 × 1,25");
    expect(threadDesignation("M1.6", 0.2, 0.35, false)).toBe("M1.6 × 0.2");
    expect(threadDesignation("M50", 1.5, undefined, true)).toBe("M50 × 1,5");
    expect(threadDesignation("M12x1.25", 1.25, undefined, true)).toBe("M12x1,25");
    for (const text of ["M12x1.25", "m12 × 1,25", "12 X 1.25"]) expect(readDesignation(iso, text)).toMatchObject({ size: { name: "M12" }, pitch: 1.25 });
    expect(readDesignation(iso, "M12")).toEqual({ size: expect.objectContaining({ name: "M12" }) as unknown });
    for (const text of ["M12x", "M12x0", "M9x1", "M12x1x2", "M12xa"]) expect(readDesignation(iso, text)).toBeUndefined();
  });

  it("lets a size sit on a face between its minor and its nominal diameter", () => {
    const m10 = sizeByText(iso, "M10")!;
    expect(sizeFits(m10, 10)).toBe(true);
    expect(sizeFits(m10, 8.5)).toBe(true);
    expect(sizeFits(m10, 8.376)).toBe(true);
    expect(sizeFits(m10, 8.3)).toBe(false);
    expect(sizeFits(m10, 10.2)).toBe(false);
  });

  it("suggests the nominal size for a shaft and the size whose tap drill is the hole", () => {
    expect(suggestSize(iso, 10, false).name).toBe("M10");
    expect(suggestSize(iso, 7.9, false).name).toBe("M8");
    expect(suggestSize(iso, 8.5, true).name).toBe("M10");
    expect(suggestSize(iso, 5, true).name).toBe("M6");
    expect(suggestSize(iso, 2.5, true).name).toBe("M3");
    // Nothing fits: the nearest all the same.
    expect(suggestSize(iso, 100, false).name).toBe("M36");
    expect(suggestSize(iso, 30, false).name).toBe("M30");
  });

  it("reaches as far as the hole table and agrees with it on every size both have (nominal diameter and pitch)", () => {
    for (const row of METRIC_SIZES) {
      const size = sizeByText(iso, row.size);
      expect([row.size, size?.diameter, size?.pitch]).toEqual([row.size, row.nominal, row.pitch]);
    }
    // The thread table has the sizes of the hole table and a few of the second choice besides (M1.8, M7, M33), never fewer.
    expect(ISO_METRIC_COARSE.length).toBeGreaterThanOrEqual(METRIC_SIZES.length);
    expect(Math.max(...ISO_METRIC_COARSE.map((s) => s.diameter))).toBe(Math.max(...METRIC_SIZES.map((s) => s.nominal)));
  });
});

describe("what the view tells about a face", () => {
  it("measures a shaft: its diameter, its length along the axis, outside", () => {
    const est = cylinderOfFace(cylinderBody(5, -10, 10, false, [3, -2]), 0)!;
    expect(est.internal).toBe(false);
    expect(est.diameter).toBeCloseTo(10, 4);
    expect(est.length).toBeCloseTo(20, 4);
  });

  it("measures the wall of a hole as inside", () => {
    const est = cylinderOfFace(cylinderBody(4.25, 0, 10, true, [30, 20]), 0)!;
    expect(est.internal).toBe(true);
    expect(est.diameter).toBeCloseTo(8.5, 4);
    expect(est.length).toBeCloseTo(10, 4);
  });

  it("tells nothing about a plane or a face that is not there", () => {
    const body = cylinderBody(5, 0, 10, false);
    expect(cylinderOfFace(body, 1)).toBeNull();
    expect(cylinderOfFace(body, 7)).toBeNull();
  });

  it("turns a pick into the stored face with the view's measure, and finds a stored face again", () => {
    const body = cylinderBody(5, 0, 10, false);
    const lookup = (bodyId: string, faceId: number) => (bodyId === "b1" ? { name: body.faces[faceId]?.name ?? "?" } : undefined);
    expect(cylinderPick({ kind: "face", bodyId: "b1", faceId: 0 }, [body], lookup)).toMatchObject({ face: { body: "b1", face: "f2:side:c1" }, cylinder: { internal: false } });
    expect(cylinderPick({ kind: "face", bodyId: "b1", faceId: 1 }, [body], lookup)).toBeNull();
    expect(cylinderPick({ kind: "body", bodyId: "b1" }, [body], lookup)).toBeNull();
    expect(cylinderPick({ kind: "face", bodyId: "b1", faceId: 0 }, [{ ...body, preview: true }], lookup)).toBeNull();
    expect(cylinderOfStored({ body: "b1", face: "f2:side:c1" }, [body])?.diameter).toBeCloseTo(10, 4);
    expect(cylinderOfStored({ body: "b1", face: "f2:side:c9" }, [body])).toBeNull();
  });
});

describe("the form", () => {
  it("starts over the whole face with the length ready at 10 mm and the offset at 0", () => {
    const form = putSize(defaultForm(ctx), chosenOf("M10")!, ctx);
    expect(form).toMatchObject({ full: true, reversed: false, texts: { size: "M10", length: "10", offset: "0" } });
    expect(readForm(form, ctx)).toEqual({ ok: true, size: { standard: "isoMetric", name: "M10", pitch: mmQ(1.5), diameter: mmQ(10) } });
  });

  it("reads a typed size from the table, and names a size that is empty or not in it", () => {
    const form = defaultForm(ctx);
    expect(readForm(form, ctx)).toEqual({ ok: false, errors: [{ key: "size", reason: "empty" }] });
    form.texts.size = "m1,6";
    expect(readSize(form)).toEqual({ standard: "isoMetric", name: "M1.6", pitch: mmQ(0.35), diameter: mmQ(1.6) });
    form.texts.size = "M9";
    expect(readForm(form, ctx)).toEqual({ ok: false, errors: [{ key: "size", reason: "unknown" }] });
  });

  it("reads length and offset only for a partial thread, and refuses a length of 0 and a negative offset", () => {
    const form = putSize(defaultForm(ctx), chosenOf("M6")!, ctx);
    form.texts.length = "abc";
    expect(readForm(form, ctx).ok).toBe(true);
    form.full = false;
    form.texts.length = "0";
    form.texts.offset = "-1";
    const read = readForm(form, ctx);
    expect(read.ok ? [] : read.errors.map((e) => ("reason" in e ? [e.key, e.reason] : [e.key, e.parse.error]))).toEqual([
      ["length", "notPositive"],
      ["offset", "negative"],
    ]);
    form.texts.length = "12";
    form.texts.offset = "2";
    expect(readForm(form, ctx)).toMatchObject({ ok: true, length: mmQ(12), offset: mmQ(2) });
  });

  it("keeps an existing step's own size while its text is unchanged, also one of no table", () => {
    const feature = threadFeature(
      { id: "f9", name: "X", face: SIDE, standard: "ISO", size: "M6", pitch: mmQ(1), fit: "6g", internal: false, extent: { full: false, length: mmQ(25.4), offset: mmQ(12.7), reversed: true } },
      { component: "root" },
    );
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(feature, inch);
    expect(form).toMatchObject({ full: false, reversed: true, texts: { size: "M6", length: "1", offset: "0.5" } });
    expect(readForm(form, inch)).toEqual({ ok: true, size: { standard: "ISO", name: "M6", pitch: mmQ(1) }, length: mmQ(25.4), offset: mmQ(12.7) });
    expect(readForm(withSizeText(form, "M8"), inch)).toMatchObject({ ok: true, size: { standard: "isoMetric", name: "M8", pitch: mmQ(1.25) } });
  });

  it("takes a fine pitch of the tables; another size starts with its coarse pitch again", () => {
    const fine = withPitch(putSize(defaultForm(ctx), chosenOf("M12")!, ctx), 1.25, ctx);
    expect(readForm(fine, ctx)).toEqual({ ok: true, size: { standard: "isoMetric", name: "M12", pitch: mmQ(1.25), diameter: mmQ(12) } });
    expect(readForm(withSizeText(fine, "M14"), ctx)).toMatchObject({ ok: true, size: { name: "M14", pitch: mmQ(2) } });
  });

  it("a pitch of one's own starts with the pitch there was, stays with another size, and is read in the unit of the document", () => {
    const own = withPitch(withPitch(putSize(defaultForm(ctx), chosenOf("M12")!, ctx), 1.5, ctx), "custom", ctx);
    expect(own).toMatchObject({ customPitch: true, texts: { pitch: "1.5" } });
    own.texts.pitch = "1.3";
    expect(readForm(own, ctx)).toMatchObject({ ok: true, size: { name: "M12", pitch: mmQ(1.3) } });
    expect(readForm(withSizeText(own, "M14"), ctx)).toMatchObject({ ok: true, size: { name: "M14", pitch: mmQ(1.3) } });
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    own.texts.pitch = "0.05";
    const read = readForm(own, inch);
    expect(read.ok && read.size.pitch.value).toBeCloseTo(1.27, 9);
  });

  it("refuses a pitch that is empty, 0, or leaves no core, and names the largest one", () => {
    const own = withPitch(putSize(defaultForm(ctx), chosenOf("M12")!, ctx), "custom", ctx);
    const error = (text: string) => {
      own.texts.pitch = text;
      const read = readForm(own, ctx);
      return read.ok ? null : read.errors.map((e) => ("reason" in e ? [e.key, e.reason] : [e.key, e.parse.error]));
    };
    expect(error("")).toEqual([["pitch", "empty"]]);
    expect(error("0")).toEqual([["pitch", "notPositive"]]);
    expect(error("-1")).toEqual([["pitch", "notPositive"]]);
    expect(error("10")).toEqual([["pitch", "tooLarge"]]);
    expect(error("9.97")).toBeNull();
    expect(maxPitch(12)).toBeCloseTo(9.977, 3);
  });

  it.each([
    ["a fine pitch", mmQ(1.25), { tablePitch: 1.25, customPitch: false }],
    ["the coarse pitch", mmQ(1.75), { tablePitch: 1.75, customPitch: false }],
    ["a pitch of no table", mmQ(1.123456), { customPitch: true, texts: { pitch: "1.123" } }],
    ["a formula", { value: 1.5, unit: "mm" as const, expression: "p / 2" }, { customPitch: true, texts: { pitch: "p / 2" } }],
    ["a pitch that is too large for a new thread", mmQ(11), { customPitch: true, texts: { pitch: "11" } }],
  ])("an existing step keeps %s exactly", (_, pitch, shown) => {
    const feature = threadFeature({ id: "f9", name: "X", face: SIDE, standard: "isoMetric", size: "M12", pitch, diameter: mmQ(12), fit: "6g", internal: false, extent: { full: true } }, { component: "root" });
    const form = formOfFeature(feature, ctx);
    expect(form).toMatchObject(shown);
    expect(readForm(form, ctx)).toEqual({ ok: true, size: { standard: "isoMetric", name: "M12", pitch, diameter: mmQ(12) } });
  });
});

describe("the step as a document value", () => {
  const values: ThreadValues = { id: "f9", name: "Gewinde9", face: SIDE, standard: "isoMetric", size: "M10", pitch: mmQ(1.5), fit: "6g", diameter: mmQ(10), internal: false, extent: { full: true } };

  it("stores length, offset and reversed only for a partial thread, an offset of 0 and reversed false not at all", () => {
    const full = threadFeature(values, { component: "root" });
    expect(full).toMatchObject({ type: "thread", full: true, modelled: false, internal: false, diameter: mmQ(10), component: "root" });
    for (const key of ["length", "offset", "reversed"]) expect(full).not.toHaveProperty(key);
    const part = threadFeature({ ...values, extent: { full: false, length: mmQ(8), offset: mmQ(0), reversed: false } }, { component: "root" });
    expect(part).toMatchObject({ full: false, length: mmQ(8) });
    expect(part).not.toHaveProperty("offset");
    expect(part).not.toHaveProperty("reversed");
    expect(threadFeature({ ...values, extent: { full: false, length: mmQ(8), offset: mmQ(2), reversed: true } }, { component: "root" })).toMatchObject({ offset: mmQ(2), reversed: true });
  });

  it("keeps what an existing step has besides the values, a modelled thread too", () => {
    expect(threadFeature(values, { component: "c2", suppressed: true, modelled: true })).toMatchObject({ component: "c2", suppressed: true, modelled: true });
  });

  it("takes modelled from the values when they say it, over what the step had", () => {
    expect(threadFeature({ ...values, modelled: true }, { component: "root" })).toMatchObject({ modelled: true });
    expect(threadFeature({ ...values, modelled: false }, { component: "root", modelled: true })).toMatchObject({ modelled: false });
  });

  it("names the faces of a modelled thread's groove only as a set (naming rule 6)", () => {
    const threads = new Set(["f5"]);
    expect(threadSetName("f5:flank+#3", threads)).toBe("f5:flank+");
    expect(threadSetName("f5:flank-#3#1", threads)).toBe("f5:flank-");
    expect(threadSetName("f5:root", threads)).toBe("f5:root");
    expect(threadSetName("f5:start#2", threads)).toBe("f5:start");
    // Not a groove face: another step's face, an edge-like name, the open side (gone after the cut), the face the thread lies on.
    expect(threadSetName("f6:flank+#3", threads)).toBeNull();
    expect(threadSetName("f5:edge:f5:root|f2:side:c1", threads)).toBeNull();
    expect(threadSetName("f5:open#1", threads)).toBeNull();
    expect(threadSetName("f2:side:c1#4", threads)).toBeNull();
  });

  it("appends a new step and replaces an existing one in place", () => {
    const added = withThread(faceJoinDocument(), threadFeature(values, { component: "root" }));
    expect(last(added).id).toBe("f9");
    const again = withThread(added, threadFeature({ ...values, size: "M12" }, { component: "root" }));
    expect(again.timeline.filter((f) => f.id === "f9")).toHaveLength(1);
    expect((last(again) as ThreadFeature).size).toBe("M12");
  });

  it("is held against the rules: no empty size, nothing about the extent of a full thread, a length for a partial one", () => {
    const doc = faceJoinDocument();
    const check = (f: ThreadFeature) => stepProblems(withThread(doc, f), "thread").join(" ");
    expect(check(threadFeature(values, { component: "root" }))).toBe("");
    expect(check(threadFeature({ ...values, size: "" }, { component: "root" }))).toContain("size");
    expect(check({ ...threadFeature(values, { component: "root" }), length: mmQ(3) })).toContain("full");
    const part = threadFeature({ ...values, extent: { full: false, length: mmQ(8) } }, { component: "root" });
    const noLength: ThreadFeature = { ...part };
    delete noLength.length;
    expect(check(noLength)).toContain("length");
    expect(check({ ...part, offset: mmQ(-1) })).toContain("offset");
    expect(check(threadFeature({ ...values, face: { body: "b9", face: "f2:side:l1" } }, { component: "root" }))).toContain("b9");
  });
});

describe("the commands", () => {
  it("create a thread over the whole face as one undo step, with the side named and the size M10 when the view does not have the face", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("thread.create", { body: "b1", face: "f2:side:l1", internal: false }));
    expect(last(store.getSnapshot())).toMatchObject({
      id: r.feature,
      type: "thread",
      name: "Gewinde1",
      face: SIDE,
      standard: "isoMetric",
      size: "M10",
      pitch: mmQ(1.5),
      diameter: mmQ(10),
      fit: "6g",
      full: true,
      modelled: false,
      internal: false,
    });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take every value of the call: an inner partial thread with size, length, offset and reversed", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("thread.create", { body: "b1", face: "f2:side:l1", internal: true, size: "M6", length: "12", offset: "1.5", reversed: true }));
    expect(last(store.getSnapshot())).toMatchObject({ size: "M6", pitch: mmQ(1), fit: "6H", internal: true, full: false, length: mmQ(12), offset: mmQ(1.5), reversed: true });
  });

  it("refuse a missing face or side, a size of no table, a full thread with a length and a negative offset, without changing the document", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const face = { body: "b1", face: "f2:side:l1", internal: false };
    expect(await commands.run("thread.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "body", code: "required" }] } } });
    expect(await commands.run("thread.create", { body: "b1", face: "f2:side:l1" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "internal" }] } } });
    expect(await commands.run("thread.create", { ...face, body: "b9" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await commands.run("thread.create", { ...face, size: "M9" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "size", code: "unknownSize" }] } } });
    expect(await commands.run("thread.create", { ...face, full: true, length: "5" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("thread.create", { ...face, full: false })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "length" }] } } });
    expect(await commands.run("thread.create", { ...face, length: "5", offset: "-1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("take a fine or any other pitch, by itself or behind the size, and keep it when editing something else", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const at = { body: "b1", face: "f2:side:l1", internal: false };
    const made = okResult<{ feature: string }>(await commands.run("thread.create", { ...at, size: "M12x1.25" }));
    expect(last(store.getSnapshot())).toMatchObject({ size: "M12", pitch: mmQ(1.25), diameter: mmQ(12) });
    okResult(await commands.run("thread.edit", { feature: made.feature, modelled: true }));
    expect(last(store.getSnapshot())).toMatchObject({ size: "M12", pitch: mmQ(1.25), modelled: true });
    okResult(await commands.run("thread.edit", { feature: made.feature, pitch: "1.3" }));
    expect(last(store.getSnapshot())).toMatchObject({ size: "M12", pitch: { value: 1.3, unit: "mm" } });
    // Another size starts with its coarse pitch.
    okResult(await commands.run("thread.edit", { feature: made.feature, size: "M14" }));
    expect(last(store.getSnapshot())).toMatchObject({ size: "M14", pitch: mmQ(2) });
    const before = store.getSnapshot();
    for (const wrong of [{ pitch: "12" }, { size: "M12x1.25", pitch: "1.5" }, { pitch: "0" }]) expect(await commands.run("thread.edit", { feature: made.feature, ...wrong })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "thread" ? { code: "thread_not_cylinder", message: "not a cylinder (test)", refs: ["b1"] } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("thread.create", { body: "b1", face: "f2:end", internal: false })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "thread_not_cylinder" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, keeps what the call leaves out, and goes back to the whole face", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("thread.create", { body: "b1", face: "f2:side:l1", internal: true, length: "8" }));
    const depth = undoDepth(store);
    okResult(await commands.run("thread.edit", { feature: made.feature, size: "M12", offset: "2" }));
    expect(last(store.getSnapshot())).toMatchObject({ id: made.feature, size: "M12", pitch: mmQ(1.75), fit: "6H", length: mmQ(8), offset: mmQ(2), internal: true });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("thread.edit", { feature: made.feature, full: true }));
    expect(last(store.getSnapshot())).toMatchObject({ full: true, size: "M12" });
    expect(last(store.getSnapshot())).not.toHaveProperty("length");
    expect(await commands.run("thread.edit", { feature: "f99", size: "M8" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("create and edit take modelled; edit keeps it when the call leaves it out", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("thread.create", { body: "b1", face: "f2:side:l1", internal: false, modelled: true }));
    expect(last(store.getSnapshot())).toMatchObject({ id: made.feature, modelled: true });
    okResult(await commands.run("thread.edit", { feature: made.feature, size: "M12" }));
    expect(last(store.getSnapshot())).toMatchObject({ size: "M12", modelled: true });
    okResult(await commands.run("thread.edit", { feature: made.feature, modelled: false }));
    expect(last(store.getSnapshot())).toMatchObject({ modelled: false });
  });

  it("edit is not available without a thread", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    expect(await commands.run("thread.edit", { feature: "f3" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });
});

describe("the dialog command, modelled", () => {
  it("makes a modelled thread with the check, and an edited step opens with it and can go back to cosmetic", async () => {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Gewinde${n}` });
    const command = new ThreadCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    command.begin(SIDE, { diameter: 10, internal: false, length: 20 });
    expect(command.getState().form.modelled).toBe(false);
    command.setModelled(true);
    expect(command.getState().applied).toMatchObject({ modelled: true });
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    expect(last(store.getSnapshot())).toMatchObject({ type: "thread", modelled: true });
    command.edit(id, null);
    expect(command.getState().form.modelled).toBe(true);
    command.setModelled(false);
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ id, modelled: false });
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Gewinde${n}` });
    const command = new ThreadCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const hole = { diameter: 5, internal: true, length: 10 };
  const shaft = { diameter: 16, internal: false, length: 20 };

  it("opens without a face, cannot confirm until one is chosen, then takes side and size from it and commits once", async () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", face: null, invalid: { kind: "noFace" }, form: { full: true, texts: { size: "M10" } } });
    await command.confirm();
    expect(store.getSnapshot()).toBe(before);
    command.setFace(SIDE, hole);
    expect(command.getState()).toMatchObject({ face: SIDE, internal: true, invalid: null, form: { texts: { size: "M6" } } });
    const depth = undoDepth(store);
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(last(store.getSnapshot())).toMatchObject({ type: "thread", name: "Gewinde1", size: "M6", pitch: mmQ(1), fit: "6H", internal: true, full: true });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("keeps a typed size when another face is chosen, and the side follows the face", async () => {
    const { command, store } = make();
    command.begin(SIDE, hole);
    command.setText("size", "M8");
    command.setFace({ body: "b1", face: "f2:side:l2" }, shaft);
    expect(command.getState()).toMatchObject({ internal: false, form: { texts: { size: "M8" } } });
    command.setFull(false);
    command.setText("length", "6");
    command.setReversed(true);
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ face: { body: "b1", face: "f2:side:l2" }, size: "M8", fit: "6g", internal: false, full: false, length: mmQ(6), reversed: true, modelled: false });
    expect(last(store.getSnapshot())).not.toHaveProperty("offset");
  });

  it("keeps a chosen pitch when a face is chosen, commits it, and opens the step with it again", async () => {
    const { command, store } = make();
    command.begin();
    command.setText("size", "M12");
    command.setPitch(1.25);
    command.setFace(SIDE, { diameter: 12, internal: false, length: 20 });
    expect(command.getState()).toMatchObject({ applied: { size: "M12", pitch: mmQ(1.25) } });
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id, null);
    expect(command.getState()).toMatchObject({ form: { tablePitch: 1.25, customPitch: false } });
    command.setPitch("custom");
    command.setText("pitch", "20");
    expect(command.getState()).toMatchObject({ applied: null, errors: [{ key: "pitch", reason: "tooLarge" }] });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    command.setText("pitch", "1.1");
    await command.confirm();
    expect(last(store.getSnapshot())).toMatchObject({ id, size: "M12", pitch: mmQ(1.1) });
    command.edit(id, null);
    expect(command.getState()).toMatchObject({ form: { customPitch: true, texts: { pitch: "1.1" } } });
  });

  it("shows a field that does not read once it was used, and does not commit it", async () => {
    const { command, store } = make();
    command.begin(SIDE, shaft);
    command.setText("size", "M9");
    expect(command.getState().errors).toEqual([{ key: "size", reason: "unknown" }]);
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot().timeline.some((f) => f.type === "thread")).toBe(false);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin(SIDE, shaft);
    command.setFull(false);
    command.setText("length", "9");
    command.setText("offset", "1");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id, null);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, face: SIDE, internal: false, sizeTyped: true, form: { full: false, texts: { size: "M16", length: "9", offset: "1" } } });
    command.setText("size", "M14");
    await command.confirm();
    expect(store.getSnapshot().timeline.filter((f) => f.type === "thread")).toHaveLength(1);
    expect(last(store.getSnapshot())).toMatchObject({ size: "M14", pitch: mmQ(2), length: mmQ(9), offset: mmQ(1) });
    expect(() => command.edit("f1")).toThrow("no thread step");
    expect(command.getState().phase).toBe("idle");
  });
});

describe("the turns of a thread and the hint from 30 turns", () => {
  it("is length / pitch, over the whole face the face's length; unknown without either", () => {
    expect(turnsOf(1.5, 99, null)).toBeCloseTo(66, 12);
    expect(turnsOf(1.5, null, 45)).toBeCloseTo(30, 12);
    expect(turnsOf(1.5, 6, 45)).toBeCloseTo(4, 12);
    expect(turnsOf(1.5, null, null)).toBeNull();
    expect(turnsOf(0, 10, null)).toBeNull();
    expect(SLOW_TURNS).toBe(30);
  });
});

describe("the dialog's words for the problems of a modelled thread", () => {
  const doc = faceJoinDocument();
  it("says what does not fit and how many turns are too many, in both languages", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const comma = language === "de";
      const misfit = ownProblemWords(t, { code: "thread_size_mismatch", message: "(test)", values: { faceDiameter: 9.5, minorDiameter: 10.106, majorDiameter: 12 } }, doc, comma)!;
      expect(misfit).toContain(comma ? "9,5" : "9.5");
      expect(misfit).toContain("12");
      expect(ownProblemWords(t, { code: "thread_too_long", message: "(test)", values: { turns: 106.7 } }, doc, comma)).toContain("107");
      const coarse = ownProblemWords(t, { code: "thread_size_mismatch", message: "(test)", values: { pitch: 11.5, majorDiameter: 12, allowed: maxPitch(12) } }, doc, comma)!;
      expect(coarse).toContain(comma ? "11,5 mm" : "11.5 mm");
      // The largest pitch is rounded down, so the number named is one the engine takes.
      expect(coarse).toContain(comma ? "9,97" : "9.97");
      expect(coarse).not.toContain(comma ? "9,98" : "9.98");
    }
  });
});

describe("the dialog's words for thread_not_cylinder", () => {
  const problem = (values?: Record<string, number>): Problem => ({ code: "thread_not_cylinder", message: "(test)", refs: ["b1", "f2:end"], ...(values ? { values } : {}) });
  const doc = faceJoinDocument();

  it("tells the three cases apart by the values, in both languages", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const comma = language === "de";
      expect(ownProblemWords(t, problem(), doc, comma)).toBe(t("model.problem.thread_not_cylinder"));
      expect(ownProblemWords(t, problem({ internal: 1 }), doc, comma)).toBe(t("model.problem.thread_not_cylinder_inner"));
      expect(ownProblemWords(t, problem({ internal: 0 }), doc, comma)).toBe(t("model.problem.thread_not_cylinder_outer"));
      const offset = ownProblemWords(t, problem({ faceLength: 12.5, offset: 20 }), doc, comma)!;
      expect(offset).toContain(comma ? "12,5" : "12.5");
      expect(offset).toContain("20");
      expect(offset).not.toBe(t("model.problem.thread_not_cylinder"));
      expect(ownProblemWords(t, { ...problem(), code: "reference_lost" }, doc, comma)).toBeNull();
    }
  });
});
