// The recording rule of the animation workspace as the window applies it: moving a part again makes the next movement; an existing movement changes only when the
// play head stands inside it or its bar was chosen by the user.
import { describe, expect, it } from "vitest";
import type { Insertion } from "../../../app/src/animation/templates.ts";
import { animationsOf, withAnimations } from "../../../app/src/document/animations.ts";
import type { AnimationMove } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { commandErrorWords } from "../../../app/src/commands/common.ts";
import type { CommandError } from "../../../app/src/commands/registry.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { AnimationController } from "../../../app/src/screens/main/animation/controller.ts";
import type { AnimationEdit } from "../../../app/src/screens/main/animation/edit-model.ts";
import { fakeEngine } from "../commands/helpers.ts";
import { animationBase } from "../../fixtures/engine/animation-cases.ts";

/** The controller on a document with joints and no animation; `now` hands it the document as the window does after every change. */
function window() {
  const model = new HalfCubeModelImpl(fakeEngine().link, withAnimations(animationBase(), []), { names: { sketch: (i) => `S${i}`, extrude: (i) => `E${i}`, body: (i) => `B${i}` } });
  const controller = new AnimationController(model.commands);
  const now = () => controller.setContext({ doc: model.document.getSnapshot(), frames: new Map(), boxOf: () => undefined, target: null, link: null, animating: true, baseName: "Animation" });
  now();
  const open = (value: number): AnimationEdit => ({ kind: "joint", joint: "j10", index: 0, value });
  const record = async (value: number, again = false) => {
    const outcome = await controller.commit(open(value), again);
    now();
    return outcome.kind;
  };
  const moves = () => (animationsOf(model.document.getSnapshot())[0]?.moves ?? []) as Extract<AnimationMove, { kind: "joint" }>[];
  const spans = () => moves().map((m) => [m.start, m.duration, m.to]);
  return { model, controller, now, record, moves, spans, open };
}

describe("moving a part in the animation workspace", () => {
  it("twice in a row makes two movements: open, then close", async () => {
    const w = window();
    expect(await w.record(90)).toBe("added");
    expect(w.controller.get()).toMatchObject({ selected: w.moves()[0]!.id, picked: false, head: 1500 });
    expect(await w.record(0)).toBe("added");
    expect(w.spans()).toEqual([[0, 1500, 90], [1500, 1500, 0]]);
    w.model.document.undo();
    w.now();
    expect(w.spans()).toEqual([[0, 1500, 90]]);
  });

  it("changes the bar the user chose, also a second time, and goes on with a new one after letting go", async () => {
    const w = window();
    await w.record(90);
    await w.record(0);
    const first = w.moves()[0]!.id;
    w.controller.select(first);
    expect(await w.record(60)).toBe("changed");
    expect(await w.record(45)).toBe("changed");
    expect(w.spans()).toEqual([[0, 1500, 45], [1500, 1500, 0]]);
    w.model.document.undo();
    w.now();
    expect(w.spans()).toEqual([[0, 1500, 60], [1500, 1500, 0]]);
    w.controller.select(null);
    w.controller.seek(3000);
    // (Without solved frames the picture has no joint values, so the stored 30 counts as what is there.)
    expect(await w.record(20)).toBe("added");
    expect(w.spans()).toHaveLength(3);
  });

  it("changes the movement the play head stands inside", async () => {
    const w = window();
    await w.record(90);
    w.controller.seek(700);
    expect(await w.record(40)).toBe("changed");
    expect(w.spans()).toEqual([[0, 1500, 40]]);
    // It was changed because the head was in it, not chosen: the next one at its end is a new one.
    expect(w.controller.get()).toMatchObject({ picked: false, head: 1500 });
    expect(await w.record(0)).toBe("added");
  });

  it("fine-tunes the marked movement when asked to (a typed value after a drag, a run of arrow keys)", async () => {
    const w = window();
    await w.record(90);
    expect(await w.record(91, true)).toBe("changed");
    expect(w.spans()).toEqual([[0, 1500, 91]]);
  });

  it("a dragged bar counts as chosen, a ready-made movement does not", async () => {
    const w = window();
    await w.record(90);
    w.controller.pick(w.moves()[0]!.id);
    expect(w.controller.get().picked).toBe(true);
    await w.controller.insert(
      () => ({ moves: [{ kind: "text", text: "Hallo", start: 2000, duration: 1000 }], from: 2000, to: 3000 }),
      () => ({ play: false, rest: 2500, choose: true }),
    );
    w.now();
    expect(w.controller.get().picked).toBe(false);
  });

  it("works a second change out only when the document of the first is here: one animation, one movement after the other", async () => {
    const w = window();
    const first = w.controller.commit(w.open(90));
    const second = w.controller.commit(w.open(0));
    expect((await first).kind).toBe("added");
    // Nothing of the second is written while the window has not handed over the first document.
    expect(w.spans()).toEqual([[0, 1500, 90]]);
    w.now();
    expect((await second).kind).toBe("added");
    w.now();
    expect(animationsOf(w.model.document.getSnapshot())).toHaveLength(1);
    expect(w.spans()).toEqual([[0, 1500, 90], [1500, 1500, 0]]);
  });

  it("builds a second ready-made movement from the document with the first", async () => {
    const w = window();
    const seen: number[] = [];
    const put = () =>
      w.controller.insert(
        (input) => {
          seen.push(input.animation.moves.length);
          const start = input.animation.moves.reduce((end, m) => Math.max(end, m.start + m.duration), 0);
          return { moves: [{ kind: "text", text: "Hallo", start, duration: 1000 }], from: start, to: start + 1000 };
        },
        () => ({ play: false, rest: 0 }),
      );
    const first = put();
    const second = put();
    await first;
    w.now();
    await second;
    w.now();
    expect(seen).toEqual([0, 1]);
    expect(animationsOf(w.model.document.getSnapshot())).toHaveLength(1);
    expect((animationsOf(w.model.document.getSnapshot())[0]?.moves ?? []).map((m) => m.start)).toEqual([0, 1000]);
  });

  it("puts every value of a connection back at one moment, in one undo step", async () => {
    const w = window();
    // The cylindrical joint: its way and its turn, moved in two movements of the same moment.
    const at = (index: number, value: number): AnimationEdit => ({ kind: "joint", joint: "j15", index, value });
    await w.controller.commit(at(0, 40));
    w.now();
    w.controller.seek(0);
    await w.controller.commit(at(1, 60));
    w.now();
    const before = w.spans();
    expect(before).toEqual([[0, 1500, 40], [0, 1500, 60]]);
    expect(await w.controller.rest("j15", [0, 15])).toMatchObject({ kind: "added" });
    w.now();
    expect(w.moves().map((m) => [m.index, m.start, m.to])).toEqual([[0, 0, 40], [1, 0, 60], [0, 1500, 0], [1, 1500, 15]]);
    w.model.document.undo();
    w.now();
    expect(w.spans()).toEqual(before);
    // With the play head inside them, their ends are what changes.
    w.controller.seek(700);
    expect(await w.controller.rest("j15", [0, 15])).toMatchObject({ kind: "changed" });
    w.now();
    expect(w.spans()).toEqual([[0, 1500, 0], [0, 1500, 15]]);
    w.model.document.undo();
    w.now();
    expect(w.spans()).toEqual(before);
    // With one of them chosen (the play head at its end), what moves up to there belongs to the same moment.
    w.controller.select(w.moves()[0]!.id);
    expect(await w.controller.rest("j15", [0, 15])).toMatchObject({ kind: "changed" });
    w.now();
    expect(w.spans()).toEqual([[0, 1500, 0], [0, 1500, 15]]);
  });
});

describe("a refused insertion", () => {
  it("hands on the whole error, so the window says it in the user's language", async () => {
    const w = window();
    const refused: CommandError = { code: "unavailable", message: "animation.create: Not in this workspace.", details: { reason: "workspace" } };
    const controller = new AnimationController({ run: async () => ({ ok: false, error: refused }) } as unknown as ConstructorParameters<typeof AnimationController>[0]);
    controller.setContext({ doc: w.model.document.getSnapshot(), frames: new Map(), boxOf: () => undefined, target: null, link: null, animating: true, baseName: "Animation" });
    const insertion = { moves: [{ kind: "joint", joint: "j10", index: 0, start: 0, duration: 1500, to: 90 }], from: 0, to: 1500 } as unknown as Insertion;
    const outcome = await controller.insert(() => insertion, () => ({ play: false, rest: 0 }));
    expect(outcome).toEqual({ kind: "failed", error: refused });
    const { t } = makeState("de");
    expect(commandErrorWords(t, refused)).toBe(t("main.workspace.locked"));
  });
});
