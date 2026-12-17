// The shell step: its register entry, the thickness form, the step as a document value, the document rules, the commands `shell.create`
// and `shell.edit`, the dialog command, what a click on the previewed body stands for, and the words of a refused preview. The faces are only
// references: nothing here works out geometry (the engine's own tests do: engine/tests/unit/features/shell_test.cpp).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyFaceRef, HalfCubeDocument, ShellFeature } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { ShellCommand } from "../../../app/src/steps/shell/command.ts";
import { shellFeature, withShell } from "../../../app/src/steps/shell/feature.ts";
import { defaultForm, formOfFeature, readForm } from "../../../app/src/steps/shell/form.ts";
import { failureText, invalidWords, messageReserve } from "../../../app/src/steps/shell/messages.ts";
import { openFaceOf, shownOfOpenFaces, type ShownBody } from "../../../app/src/steps/shell/pick.ts";
import { MIN_SHELL_MM, SHELL_GLYPH, SHELL_RANK } from "../../../app/src/steps/shell/spec.ts";
import { defaultDraft, hostOf } from "../../../app/src/steps/shell/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const top: BodyFaceRef = { body: "b1", face: "f3:end" };
const bottom: BodyFaceRef = { body: "b1", face: "f2:start" };
const shells = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is ShellFeature => f.type === "shell");

describe("the register", () => {
  it("is a button of the group Ändern after the chamfer, with its symbol and its commands", () => {
    const d = descriptorOf("shell")!;
    expect(d.toolbar).toMatchObject({ group: "modify", rank: SHELL_RANK, button: true, repeatable: true });
    expect(SHELL_RANK).toBe(30);
    expect(d.glyph).toBe(SHELL_GLYPH);
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts at 10 mm", () => {
    expect(readForm(defaultForm(ctx), ctx)).toEqual({ ok: true, thickness: mmQ(10) });
  });

  it("names why the wall does not read: not a number, 0, below the thinnest wall the engine builds", () => {
    const form = defaultForm(ctx);
    expect(readForm({ ...form, text: "abc" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notANumber" } } });
    expect(readForm({ ...form, text: "0" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notPositive" } } });
    expect(readForm({ ...form, text: "-2" }, ctx)).toMatchObject({ ok: false, error: { kind: "parse", parse: { error: "notPositive" } } });
    expect(readForm({ ...form, text: "0.0005" }, ctx)).toEqual({ ok: false, error: { kind: "tooThin" } });
    expect(readForm({ ...form, text: String(MIN_SHELL_MM) }, ctx)).toEqual({ ok: true, thickness: mmQ(0.001) });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const step = shellFeature({ id: "f9", name: "X", body: "b1", openFaces: [top], thickness: mmQ(38.1), side: "both" }, { component: "root" });
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = formOfFeature(step, inch);
    expect(readForm(form, inch)).toEqual({ ok: true, thickness: mmQ(38.1) });
    expect(readForm({ ...form, text: "1" }, inch)).toEqual({ ok: true, thickness: mmQ(25.4) });
  });
});

describe("the step as a document value", () => {
  const base = { id: "f9", name: "Schale1", body: "b1", openFaces: [top, bottom], thickness: mmQ(2), side: "inside" as const };

  it("stores the body, the open faces, the wall and the side, and makes no body", () => {
    expect(shellFeature(base, { component: "root" })).toEqual({ component: "root", id: "f9", type: "shell", name: "Schale1", body: "b1", openFaces: [top, bottom], thickness: mmQ(2), side: "inside" });
    const doc = faceJoinDocument();
    const added = withShell(doc, shellFeature(base, { component: "root" }));
    expect(last(added).id).toBe("f9");
    expect(added.components).toEqual(doc.components);
    expect(stepProblems(added, "shell")).toEqual([]);
    // Replaced in place, not added twice.
    const changed = withShell(added, shellFeature({ ...base, side: "outside" }, { component: "root" }));
    expect(shells(changed)).toMatchObject([{ side: "outside" }]);
  });

  it("takes a closed hollow body (no open face), and refuses faces of another body, a face twice and a wall thinner than the engine builds", () => {
    const doc = faceJoinDocument();
    expect(stepProblems(withShell(doc, shellFeature({ ...base, openFaces: [] }, { component: "root" })), "shell")).toEqual([]);
    expect(stepProblems(withShell(doc, shellFeature({ ...base, openFaces: [{ body: "b2", face: "f1:end" }] }, { component: "root" })), "shell").join(" ")).toContain("but the step changes body \"b1\"");
    expect(stepProblems(withShell(doc, shellFeature({ ...base, openFaces: [top, top] }, { component: "root" })), "shell").join(" ")).toContain("a second time");
    const thin = stepProblems(withShell(doc, shellFeature({ ...base, thickness: mmQ(0.0005) }, { component: "root" })), "shell").join(" ");
    expect(thin).toContain("thickness.value (f9) is 0.0005 mm; a shell needs a wall of at least 0.001 mm.");
    expect(stepProblems(withShell(doc, shellFeature({ ...base, body: "b9" }, { component: "root" })), "shell")).not.toEqual([]);
  });
});

describe("the commands", () => {
  it("create a shell of 10 mm into the body as one undo step; the body stays the same", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const bodies = store.getSnapshot().components;
    const r = okResult<{ feature: string; body: string }>(await commands.run("shell.create", { body: "b1", openFaces: [top] }));
    expect(last(store.getSnapshot())).toEqual({ component: "root", id: r.feature, type: "shell", name: "Schale1", body: "b1", openFaces: [top], thickness: mmQ(10), side: "inside" });
    expect(r.body).toBe("b1");
    expect(store.getSnapshot().components).toEqual(bodies);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("make a closed hollow body without open faces, and take the wall and the side as given", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(await commands.run("shell.create", { body: "b1" }));
    expect(last(store.getSnapshot())).toMatchObject({ openFaces: [], side: "inside" });
    okResult(await commands.run("shell.create", { body: "b1", openFaces: [top, bottom], thickness: "1.5", side: "both" }));
    expect(last(store.getSnapshot())).toMatchObject({ openFaces: [top, bottom], thickness: mmQ(1.5), side: "both" });
  });

  it("refuse values and references that cannot be a shell, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("shell.create", { body: "b1", openFaces: [top], ...params })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ thickness: "0" }, "notPositive");
    await issue({ thickness: "0.0005" }, "tooThin");
    await issue({ openFaces: [top, top] }, "duplicate");
    await issue({ openFaces: [top, { body: "b2", face: "f1:end" }] }, "oneBody");
    expect(await commands.run("shell.create", { openFaces: [top] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("shell.create", { body: "b1", side: "around" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("shell.create", { body: "b9" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const problem: Problem = { code: "shell_too_thick", message: "Shell f4: the face f3:end curves with a radius of 2 mm ... (test)", refs: ["f3:end"], values: { radius: 2, thickness: 3 } };
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "shell" ? problem : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("shell.create", { body: "b1", openFaces: [top], thickness: "3" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "shell_too_thick" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step; another body drops the open faces of the old one", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("shell.create", { body: "b1", openFaces: [top] }));
    const depth = undoDepth(store);
    okResult(await commands.run("shell.edit", { feature: made.feature, thickness: "4", side: "outside", openFaces: [bottom] }));
    expect(shells(store.getSnapshot())).toMatchObject([{ id: made.feature, thickness: mmQ(4), side: "outside", openFaces: [bottom], body: "b1" }]);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("shell.edit", { feature: made.feature, openFaces: [] }));
    expect(shells(store.getSnapshot())).toMatchObject([{ openFaces: [] }]);
    expect(await commands.run("shell.edit", { feature: "f99", thickness: "1" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("shell.edit", { feature: made.feature, thickness: "0.0001" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    // A fixed seed: the same twenty inputs on every run (four of them a shell).
    let seed = 20261204;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = {
        body: pick(["b1", "b1", "b1", "b9"]),
        openFaces: pick([[top], [bottom], [top, bottom], [], [top, top], [top, { body: "b2", face: "f1:end" }]]),
        thickness: pick(["1", "2", "0", "0.0005", "abc", "3.5", "0.5 mm", ""]),
        side: pick(["inside", "outside", "both", "up"]),
      };
      const answer = await commands.run("shell.create", params);
      made += answer.ok ? 1 : 0;
      // A refusal always carries its code.
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes).toHaveLength(20);
    expect(codes.every((code) => code.length > 0)).toBe(true);
    expect(codes).toContain("ok");
    expect(codes.some((code) => code !== "ok")).toBe(true);
    // Whatever came out of it is a valid document.
    expect(stepProblems(store.getSnapshot(), "shell")).toEqual([]);
    expect(shells(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make() {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Schale${n}` });
    const command = new ShellCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }

  it("opens without a body, cannot confirm until one is chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", body: null, openFaces: [], side: "inside", form: { text: "10" }, invalid: { kind: "noBody" } });
    await command.confirm();
    expect(shells(store.getSnapshot())).toHaveLength(0);
    // The first click on a face opens it and chooses its body.
    expect(command.toggleFace(top)).toBe("added");
    expect(command.getState()).toMatchObject({ body: "b1", openFaces: [top], invalid: null });
    command.setSide("both");
    command.setText("2");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(shells(store.getSnapshot())).toMatchObject([{ name: "Schale1", body: "b1", openFaces: [top], side: "both", thickness: mmQ(2) }]);
  });

  it("hollows out a body chosen beforehand closed, and keeps it when its faces are cleared", async () => {
    const { command, store } = make();
    command.begin({ body: "b1" });
    expect(command.getState()).toMatchObject({ body: "b1", openFaces: [], invalid: null });
    expect(command.toggleFace(bottom)).toBe("added");
    command.setFaces([]);
    expect(command.getState()).toMatchObject({ body: "b1", openFaces: [] });
    await command.confirm();
    expect(shells(store.getSnapshot())).toMatchObject([{ body: "b1", openFaces: [] }]);
  });

  it("closes an open face with a second click; a face of another body takes over only while nothing is open", () => {
    const { command } = make();
    command.begin({ openFaces: [top] });
    expect(command.getState().body).toBe("b1");
    expect(command.toggleFace({ body: "b2", face: "f1:end" })).toBe("otherBody");
    expect(command.toggleFace(bottom)).toBe("added");
    expect(command.toggleFace(top)).toBe("removed");
    expect(command.getState().openFaces).toEqual([bottom]);
    expect(command.toggleFace(bottom)).toBe("removed");
    expect(command.toggleFace({ body: "b2", face: "f1:end" })).toBe("switched");
    expect(command.getState()).toMatchObject({ body: "b2", openFaces: [{ body: "b2", face: "f1:end" }] });
    // Choosing the body in its field drops the open faces of another one.
    command.setBody("b1");
    expect(command.getState()).toMatchObject({ body: "b1", openFaces: [] });
    command.cancel();
  });

  it("shows a wall that does not read once it was used, and does not commit it; 0 by hand makes no step", async () => {
    const { command, store } = make();
    command.begin({ openFaces: [top] });
    command.setText("0.0005");
    expect(command.getState().error).toEqual({ kind: "tooThin" });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    command.setText("0");
    expect(command.getState().error).toMatchObject({ kind: "parse", parse: { error: "notPositive" } });
    await command.confirm();
    expect(shells(store.getSnapshot())).toHaveLength(0);
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(shells(store.getSnapshot())).toHaveLength(0);
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    command.begin({ openFaces: [top] });
    command.setText("5");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place; repick clears its open faces and keeps the body", async () => {
    const { command, store } = make();
    command.begin({ openFaces: [top] });
    command.setText("3");
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, body: "b1", openFaces: [top], side: "inside", form: { text: "3" } });
    command.setText("4");
    await command.confirm();
    expect(shells(store.getSnapshot())).toMatchObject([{ id, thickness: mmQ(4) }]);
    command.edit(id, { repick: true });
    expect(command.getState()).toMatchObject({ body: "b1", openFaces: [], invalid: null });
    command.cancel();
    expect(shells(store.getSnapshot())).toMatchObject([{ id, openFaces: [top] }]);
  });

  it("keeps the values of a draft that the start gives", () => {
    expect(defaultDraft()).toEqual({ body: null, openFaces: [], thickness: mmQ(10), side: "inside" });
    expect(defaultDraft({ body: "b2", openFaces: [top] })).toMatchObject({ body: "b1", openFaces: [top] });
    expect(defaultDraft({ body: "b2" })).toMatchObject({ body: "b2", openFaces: [] });
  });
});

describe("a click on the previewed body", () => {
  const face = (name: string, n: number): ShownBody["faces"][number] => ({ name, surface: "plane", triangleStart: 2 * n, triangleCount: 2 });
  // The shell f9 previewed on b1: the outside keeps the body's names, the cavity is f9:inner:..., the rim of a prism opening f9:rim:...
  const shown: ShownBody[] = [
    {
      id: "b1",
      faces: [
        face("f2:side:l1", 0),
        face("f9:inner:f2:side:l1", 1),
        face("f9:rim:f2:end:l1", 2),
        face("f3:end", 3),
        face("f12:end", 4),
        { ...face("f3:side:x", 5), refName: "f2:side:l2" },
      ],
    },
  ];
  const timeline = [...faceJoinDocument().timeline, { id: "f9", type: "shell" }, { id: "f12", type: "extrude" }] as HalfCubeDocument["timeline"];
  const at = (faceId: number) => openFaceOf({ kind: "face", bodyId: "b1", faceId }, shown, { featureId: "f9", timeline });

  it("is a face of the body before the step: the outside by its name, an inner wall by the face it follows", () => {
    expect(at(0)).toEqual({ face: { body: "b1", face: "f2:side:l1" } });
    expect(at(1)).toEqual({ face: { body: "b1", face: "f2:side:l1" } });
    expect(at(3)).toEqual({ face: { body: "b1", face: "f3:end" } });
    // The shorter reference name, as every new reference stores it.
    expect(at(5)).toEqual({ face: { body: "b1", face: "f2:side:l2" } });
  });

  it("is refused for a rim the step made, a face of a later step, and anything that is no face", () => {
    expect(at(2)).toEqual({ refusal: "madeByStep" });
    expect(at(4)).toEqual({ refusal: "madeLater" });
    expect(at(9)).toEqual({ refusal: "notFace" });
    expect(openFaceOf({ kind: "edge", bodyId: "b1", edgeId: 0 }, shown, { featureId: "f9", timeline })).toEqual({ refusal: "notFace" });
    // A new step stands at the end: no step comes after it.
    expect(openFaceOf({ kind: "face", bodyId: "b1", faceId: 4 }, shown, { featureId: "f99", timeline })).toEqual({ face: { body: "b1", face: "f12:end" } });
  });

  it("marks what the shown body has of the open faces: the ring an opening left, nothing of an opening that is gone", () => {
    expect(shownOfOpenFaces([{ body: "b1", face: "f3:end" }, { body: "b1", face: "f2:start" }, { body: "b1", face: "f2:side:l2" }], shown)).toEqual([
      { kind: "face", bodyId: "b1", faceId: 3 },
      { kind: "face", bodyId: "b1", faceId: 5 },
    ]);
  });
});

describe("the words", () => {
  const tooThick: Problem = { code: "shell_too_thick", message: "Shell f9: the face f2:lateral:p1 curves with a radius of 2 mm (test)", refs: ["f2:lateral:p1"], values: { radius: 2, thickness: 3 } };

  it("say a wall thicker than a rounding with the smallest radius and the wall, in both languages, with no placeholder left", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const text = problemText(t, tooThick, undefined, { decimalComma: language === "de" });
      // Both are lengths in the document unit (texts.ts LENGTH_VALUES), not bare numbers.
      expect(text).toContain("2 mm");
      expect(text).toContain("3 mm");
      expect(text).not.toMatch(/[{}]/);
      for (const code of ["shell_failed", "shell_splits"]) expect(problemText(t, { code, message: "(test)", refs: ["f2:end"] } as Problem)).not.toMatch(/[{}]/);
    }
  });

  it("fold the failure under the dialog with its code and the engine's own sentence for the copy", () => {
    const t = makeState("de").t;
    const notice = failureText(t, { kind: "preview", problem: tooThick }, faceJoinDocument(), true);
    expect(notice.code).toBe("HC-SHELL-SHELL_TOO_THICK");
    expect(notice.headline).toBe("Vorschau nicht möglich");
    expect(JSON.stringify(notice.details)).toContain("radius of 2 mm");
    expect(failureText(t, { kind: "engine", error: new Error("gone") }, faceJoinDocument(), true).code).toBe("HC-SHELL-ENGINE");
  });

  it("reserve room for every message, and say why OK is off", () => {
    for (const language of ["de", "en"] as const) {
      const t = makeState(language).t;
      const reserve = messageReserve(t, language === "de");
      expect(reserve).toContain(t("steps.shell.closedTip"));
      expect(reserve).toContain(t("steps.shell.facesLost"));
      expect(reserve.every((s) => s.length > 0 && !/[{}]/.test(s))).toBe(true);
      // Every text of the namespace that the message line can say (the rule of tests/unit/steps/message-reserve.test.ts: hints, refusals, errors,
      // what was lost), its placeholders standing for any text; the hint over the view is said there, not in the line.
      const texts = catalogues[language].steps.shell as Record<string, string>;
      const messageKey = /^(hint[A-Za-z]*|invalid[A-Za-z]+|error[A-Za-z]+|problem[A-Za-z]+|[a-z]+Lost|[a-z]+Ambiguous|[a-z]+Unsuitable[A-Za-z]*|[a-z]+NotPlanar|[a-z]+InPlane|notBefore|pending|ready)$/;
      const keys = Object.keys(texts).filter((key) => messageKey.test(key) && !key.endsWith("Title"));
      expect(keys.sort()).toEqual(["errorPositive", "errorTooThin", "facesAmbiguous", "facesLost", "facesUnsuitable", "invalidNoBody"]);
      for (const key of keys) {
        const pattern = new RegExp(texts[key]!.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+"), "s");
        expect(reserve.some((text) => pattern.test(text)) ? key : `${key} has no room`).toBe(key);
      }
      expect(invalidWords(t, { kind: "noBody" })).toBe(t("steps.shell.invalidNoBody"));
      expect(invalidWords(t, null)).toBeNull();
    }
  });
});
