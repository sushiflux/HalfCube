// The player outside React: the time comes from the clock (slow frames are left out, never stretched), repeating, waiting for the loops, whose camera it is, that
// it puts everything back, and that it never writes into the document.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { repoRoot } from "../../../config/build-info.ts";
import { AnimationPlayer, animationTargetOf, type AnimatedView, type AnimationInput, type Picture } from "../../../app/src/animation/index.ts";
import { invertPlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Animation, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { sceneIdOf } from "../../../app/src/viewport/scene-id.ts";
import { fakeAssemblyLink } from "../assembly/joint-scene.ts";
import { fourBar, turned } from "../assembly/linkage.ts";
import { aboutZ, animationOf, sceneOf, TestClock, TestTarget, viewFrom, xyz, type Scene } from "./scene.ts";

const views = [viewFrom("v1", xyz(0, -100, 0)), viewFrom("v2", xyz(100, 0, 0))];
const plain = sceneOf({ parts: [{ id: "frame", placement: turned(0), fixed: true }, { id: "box", placement: turned(0, [0, 200, 0]) }], joints: [] });
const scene: Scene = { ...plain, doc: { ...plain.doc, views } };
const go = { kind: "place" as const, part: "box", offset: xyz(100), turn: aboutZ(0) };
const move = animationOf([go]);
const film = animationOf([go, { kind: "view", view: "v2" }, { kind: "fade", target: "box", hidden: true }], { startView: views[0]!.pose });

let clock: TestClock;
let target: TestTarget;
let player: AnimationPlayer;
const withAnimations = (s: Scene, animations: readonly Animation[]): HalfCubeDocument => ({ ...s.doc, animations: [...animations] });
const inputOf = (animation: Animation = move, over: Partial<AnimationInput> = {}, s: Scene = scene): AnimationInput => ({ doc: withAnimations(s, [animation]), frames: s.frames, boxOf: s.boxOf, animation: animation.id, target, link: null, ...over });
const x = (): number => target.shown?.places.get(sceneIdOf("b-box", "box"))?.move[0] ?? 0;

beforeEach(() => {
  clock = new TestClock();
  target = new TestTarget();
  player = new AnimationPlayer(clock);
});

describe("playing", () => {
  it("takes the time from the clock: slow frames are left out and the time runs true", () => {
    player.update(inputOf());
    const times: number[] = [];
    player.onTime((_, time) => times.push(time));
    player.play();
    clock.tick(100);
    clock.tick(700);
    expect(x()).toBeCloseTo(80);
    expect(times).toEqual([0, 100, 800]);
    clock.tick(5000);
    expect([x(), player.time(), player.get().playing]).toEqual([100, 1000, false]);
    expect(clock.tick()).toBe(false);
  });

  it("plays only a stretch when asked to, also with repeating on", () => {
    player.update(inputOf());
    player.setRepeat(true);
    player.seek(200);
    player.play(600);
    clock.tick(300);
    expect(player.time()).toBe(500);
    clock.tick(500);
    expect([player.time(), player.get().playing]).toEqual([600, false]);
    // The next play is not held back by it.
    player.play();
    clock.tick(300);
    expect([player.time(), player.get().playing]).toEqual([900, true]);
  });

  it("starts again when it stands at the end, and repeats without losing time", () => {
    player.update(inputOf());
    player.toEnd();
    player.play();
    expect(player.time()).toBe(0);
    player.setRepeat(true);
    clock.tick(990);
    clock.tick(30);
    expect([player.time(), player.get().playing]).toEqual([20, true]);
    expect(x()).toBeCloseTo(2);
    clock.tick(3480);
    expect(player.time()).toBe(500);
  });

  it("pauses, goes on, and goes on from where the play head is set", () => {
    player.update(inputOf());
    player.toggle();
    clock.tick(300);
    player.toggle();
    expect(clock.tick(400)).toBe(false);
    expect([player.time(), player.get().playing]).toEqual([300, false]);
    player.play();
    clock.tick(100);
    expect(player.time()).toBe(400);
    player.seek(800);
    clock.tick(50);
    expect(player.time()).toBe(850);
  });

  it("sets the play head anywhere, also behind the end", () => {
    player.update(inputOf());
    player.seek(5000);
    expect([player.time(), x()]).toEqual([5000, 100]);
    player.seek(-3);
    expect(player.time()).toBe(0);
    player.seek(Number.NaN);
    expect(player.time()).toBe(0);
    player.play();
    expect(player.time()).toBe(0);
  });

  it("does not play what has no moves", () => {
    player.update(inputOf(animationOf([])));
    player.play();
    expect(player.get().playing).toBe(false);
  });

  it("goes on over a change of the animation, and stops when it is shorter now", () => {
    player.update(inputOf());
    player.play();
    clock.tick(400);
    player.update(inputOf(animationOf([{ ...go, offset: xyz(200) }])));
    expect(x()).toBeCloseTo(80);
    player.update(inputOf(animationOf([{ ...go, duration: 200 }])));
    clock.tick();
    expect([player.get().playing, player.time(), player.get().end]).toEqual([false, 200, 200]);
  });

  it("tells the window only when something of the state changes, not for every frame", () => {
    player.update(inputOf());
    player.play();
    const told = vi.fn<() => void>();
    player.subscribe(told);
    for (let i = 0; i < 20; i++) clock.tick();
    expect(told).not.toHaveBeenCalled();
  });
});

describe("the view", () => {
  it("is put back when the animation is left, the view changes or the window goes", () => {
    player.update(inputOf());
    player.seek(500);
    expect(target.shown).not.toBeNull();
    let last: Picture | null | undefined;
    player.onTime((picture) => (last = picture));
    player.update(inputOf(move, { animation: null }));
    expect([target.shown, last, player.get().animation]).toEqual([null, null, null]);

    player.update(inputOf());
    player.seek(500);
    const old = target;
    target = new TestTarget();
    player.update(inputOf());
    expect([old.shown, old.turned.size]).toEqual([null, 0]);
    expect(x()).toBeCloseTo(50);
    player.dispose();
    expect([target.shown, target.turned.size]).toEqual([null, 0]);
  });

  it("is drawn again on every update, because new bodies come where the model has them", () => {
    player.update(inputOf());
    player.seek(500);
    const before = target.shows;
    player.update(inputOf());
    expect(target.shows).toBe(before + 1);
  });

  it("starts another animation at its beginning", () => {
    player.update(inputOf());
    player.play();
    clock.tick(300);
    const other = { ...move, id: "z200" };
    player.update(inputOf(other));
    expect([player.time(), player.get().playing, player.get().animation]).toEqual([0, false, "z200"]);
    expect(clock.tick()).toBe(false);
  });
});

describe("the camera", () => {
  it("stays with the user until something is played or the play head is set", () => {
    player.update(inputOf(film));
    expect(target.looks).toHaveLength(0);
    player.seek(1000);
    expect(target.looks).toHaveLength(1);
    expect(target.looks[0]!.eye[0]).toBeCloseTo(100);
  });

  it("is the user's again when they turn the view, and the parts play on", () => {
    player.update(inputOf(film));
    player.play();
    clock.tick(100);
    const looks = target.looks.length;
    target.turn();
    expect(player.get().cameraFree).toBe(true);
    clock.tick(400);
    expect([target.looks.length, x()]).toEqual([looks, 50]);
    player.update(inputOf(film));
    expect(target.looks).toHaveLength(looks);
    player.seek(600);
    expect(target.looks).toHaveLength(looks + 1);
  });
});

describe("the real view as a target", () => {
  const at: Placement = { move: [10, 0, 0], turn: [0, 0, Math.SQRT1_2, Math.SQRT1_2] };
  const calls: Record<string, unknown> = {};
  const listeners = new Set<() => void>();
  const view = {
    scene: {
      setLivePlacements: (p: unknown) => void (calls.places = p),
      setLiveFades: (f: unknown) => void (calls.fades = f),
      on: (_: string, l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    },
    inDocument: { setCameraPose: (_: unknown, animate: boolean) => {
      calls.animate = animate;
      for (const l of listeners) l();
    } },
    getPlaces: () => ({ view: { path: "i1", at, inverse: invertPlacement(at) } }),
  } as unknown as AnimatedView;

  it("gives the places in the coordinates the view works in, and does not take its own camera for the user's", () => {
    const real = animationTargetOf(view);
    const turnedByUser = vi.fn<() => void>();
    const off = real.onTurned(turnedByUser);
    real.show({ places: new Map([[sceneIdOf("b1", "i1"), { move: [10, 5, 0], turn: at.turn }]]), fades: new Map([[sceneIdOf("b1", "i1"), 0.5]]) });
    const place = (calls.places as Map<string, Placement>).get("b1@i1")!;
    [5, 0, 0].forEach((v, i) => expect(place.move[i]).toBeCloseTo(v));
    [0, 0, 0, 1].forEach((v, i) => expect(place.turn[i]).toBeCloseTo(v));
    expect(calls.fades).toEqual(new Map([["b1@i1", 0.5]]));
    real.look({ target: [0, 0, 0], eye: [1, 0, 0], up: [0, 0, 1], projection: "perspective", orthoHeight: 1 });
    expect([calls.animate, turnedByUser.mock.calls.length]).toEqual([false, 0]);
    for (const l of listeners) l();
    expect(turnedByUser).toHaveBeenCalledTimes(1);
    off();
    real.show(null);
    expect([calls.places, calls.fades, listeners.size]).toEqual([null, null, 0]);
  });
});

describe("loops", () => {
  const bars = sceneOf(fourBar(Math.PI / 3));
  const crank = (to: number, more: object = {}) => animationOf([{ kind: "joint", joint: "j1", index: 0, unit: "deg", to, ...more }]);
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 400; i++) await Promise.resolve();
  };
  const linkOf = () => {
    const ready = new Set<() => void>();
    const { link, asked } = fakeAssemblyLink();
    const state = { broken: false };
    const request = ((...args: Parameters<typeof link.request>) => (state.broken ? { id: 1, reply: Promise.reject(new Error("no engine")) } : link.request(...args))) as typeof link.request;
    return { asked, state, ready, link: { request, onReady: (l: () => void) => (ready.add(l), () => void ready.delete(l)) } };
  };

  it("are computed first; play waits for them, and the progress is told in steps", async () => {
    const { link, asked } = linkOf();
    const progress = new Set<number | null>();
    player.subscribe(() => progress.add(player.get().computing));
    player.update(inputOf(crank(90), { link }, bars));
    expect(player.get().computing).toBe(0);
    player.play();
    expect([player.get().waiting, player.get().playing]).toEqual([true, false]);
    await settle();
    expect(asked).toHaveLength(30);
    expect(player.get()).toMatchObject({ waiting: false, playing: true, computing: null, failed: false });
    expect(progress.size).toBeGreaterThan(10);
    expect(progress.size).toBeLessThan(25);
  });

  it("are not computed again for a change that does not touch them, and stop for one that does", async () => {
    const { link, asked } = linkOf();
    player.update(inputOf(crank(90), { link }, bars));
    player.update(inputOf(crank(90), { link }, bars));
    await settle();
    expect(asked).toHaveLength(30);
    const more = crank(90);
    player.update(inputOf({ ...more, moves: [...more.moves, { id: "z9", kind: "text", text: "Text", start: 0, duration: 500 }] }, { link }, bars));
    expect(player.get().computing).toBeNull();
    player.update(inputOf(crank(80), { link }, bars));
    player.update(inputOf(crank(70), { link }, bars));
    await settle();
    // One question of the computation that was given up, and the 30 of the last one.
    expect(asked).toHaveLength(30 + 1 + 30);
    expect(player.get().computing).toBeNull();
  });

  it("play without the engine as far as the answers go, and are computed when it is there again", async () => {
    const { link, asked, state, ready } = linkOf();
    state.broken = true;
    player.update(inputOf(crank(90), { link }, bars));
    player.play();
    await settle();
    expect(player.get()).toMatchObject({ failed: true, computing: null, playing: true });
    state.broken = false;
    for (const l of ready) l();
    await settle();
    expect(asked).toHaveLength(30);
    expect(player.get()).toMatchObject({ failed: false, computing: null });
    player.dispose();
    expect(ready.size).toBe(0);
  });
});

describe("the document", () => {
  const frozen = <T>(value: T): T => {
    if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const v of Object.values(value)) frozen(v);
    }
    return value;
  };

  it("is never written while playing: the store tells of no change and has the same document afterwards", () => {
    const store = new DocumentStore(frozen(structuredClone(withAnimations(scene, [film]))));
    const before = store.getSnapshot();
    const text = JSON.stringify(before);
    const changed = vi.fn<() => void>();
    store.subscribe(changed);
    const feed = (): void => player.update(inputOf(film, { doc: store.getSnapshot() }));
    feed();
    player.setRepeat(true);
    player.play();
    for (let i = 0; i < 300; i++) clock.tick();
    player.seek(700);
    target.turn();
    feed();
    player.toEnd();
    player.pause();
    player.update(inputOf(film, { doc: store.getSnapshot(), animation: null }));
    player.dispose();
    expect(target.shows).toBeGreaterThan(300);
    expect(changed).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(before);
    expect(JSON.stringify(before)).toBe(text);
    expect([store.canUndo, store.isDirty]).toEqual([false, false]);
  });

  it("cannot be written from here: nothing in this folder knows the store or a command", () => {
    const folder = join(repoRoot, "app", "src", "animation");
    const files = readdirSync(folder);
    expect(files.length).toBeGreaterThan(5);
    const imports = files.flatMap((file) => [...readFileSync(join(folder, file), "utf8").matchAll(/from "([^"]+)"/g)].map((m) => `${file}: ${m[1]!}`));
    expect(imports.filter((i) => /\/(store|commands)\b|react/.test(i))).toEqual([]);
  });
});
