// The app's twins of what the engine refuses with bad_document (engine/src/model/document.cpp, engine/src/features/kind_stub.cpp
// checkProfiles): a step id with a character the engine's names use, and the same region of a sketch twice in one revolve, sweep or
// emboss. The document check names both, the commands refuse the second entry before anything changes, and the dialogs never hold a
// region twice. Also the words of pattern_too_many, which the engine counts in solids for a pattern and a mirror alike.
import { describe, expect, it } from "vitest";
import { distinctProfiles, repeatedProfile } from "../../../app/src/document/kinds/refs.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { Feature, HalfCubeDocument, ProfileRef } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { EmbossCommand } from "../../../app/src/steps/emboss/command.ts";
import { hostOf as embossHost } from "../../../app/src/steps/emboss/start.ts";
import { RevolveCommand } from "../../../app/src/steps/revolve/revolve-command.ts";
import { hostOf as revolveHost } from "../../../app/src/steps/revolve/revolve-start.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { KIND_SAMPLES, STEP } from "../../fixtures/kinds/samples.ts";
import { setup } from "../commands/helpers.ts";

const box: ProfileRef = { sketch: "f1", region: "l1,l2,l3,l4" };
const other: ProfileRef = { sketch: "f1", region: "l1,l2" };

/** The sample document of a kind with the step's own fields changed. */
function changed(type: "revolve" | "sweep" | "emboss" | "loft", change: (step: Feature) => Feature): HalfCubeDocument {
  const doc = KIND_SAMPLES[type]();
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === STEP ? change(f) : f)) };
}

/** The sample document with the step renamed, its body records following. */
function renamed(id: string): HalfCubeDocument {
  const doc = KIND_SAMPLES.revolve();
  return {
    ...doc,
    timeline: doc.timeline.map((f) => (f.id === STEP ? { ...f, id } : f)),
    components: doc.components.map((c) => ({ ...c, bodies: c.bodies.map((b) => (b.createdBy === STEP ? { ...b, createdBy: id } : b)) })),
  };
}

describe("a step id", () => {
  it("holds none of . : @ #, which the engine's names use; the app's own ids pass", () => {
    expect(stepProblems(renamed("f12"))).toEqual([]);
    for (const c of [".", ":", "@", "#"]) {
      const problems = stepProblems(renamed(`f1${c}2`));
      expect(problems).toContainEqual(`document.timeline[2] has the id "f1${c}2" with the character '${c}'; a step id holds none of . : @ # (they are part of the names the engine builds).`);
      expect(documentProblems(renamed(`f1${c}2`))).toEqual(expect.arrayContaining(problems));
    }
  });
});

describe("the same region twice", () => {
  it("is found by the helpers, which keep the first entry", () => {
    expect(repeatedProfile([box, other])).toBe(-1);
    expect(repeatedProfile([box, other, { ...box }])).toBe(2);
    expect(repeatedProfile([box, { sketch: "f3", region: box.region }])).toBe(-1);
    expect(distinctProfiles([box, other, { ...box }, other])).toEqual([box, other]);
  });

  it("is a problem of a revolve, a sweep and an emboss, two regions of one sketch are not", () => {
    for (const type of ["revolve", "sweep", "emboss"] as const) {
      const twice = changed(type, (f) => ({ ...f, profiles: [box, other, box] }) as Feature);
      expect(stepProblems(twice, type)).toEqual([`document.timeline[2].profiles[2] (${STEP}) names the region "${box.region}" of sketch f1 a second time; each region is taken once.`]);
      expect(stepProblems(changed(type, (f) => ({ ...f, profiles: [box, other] }) as Feature), type)).toEqual([]);
    }
  });

  it("in two sections of a loft is no problem: each section is its own list", () => {
    const loft = changed("loft", (f) => ({ ...f, sections: [{ profile: box }, { profile: box }] }) as Feature);
    expect(stepProblems(loft, "loft").filter((p) => p.includes("second time"))).toEqual([]);
  });

  it("is refused by the create commands, which change nothing", async () => {
    const yAxis = { kind: "originAxis", axis: "y" } as const;
    const path = [{ kind: "sketchCurve", sketch: "f1", curve: "l1" }];
    const calls: [string, Record<string, unknown>][] = [
      ["revolve.create", { profiles: [box, box], axis: yAxis }],
      ["sweep.create", { profiles: [box, box], path }],
      ["emboss.create", { profiles: [box, box], faces: [{ body: "b1", face: "f2:end" }] }],
    ];
    for (const [id, params] of calls) {
      const { commands, store } = setup();
      store.commit(faceJoinDocument());
      const before = store.getSnapshot();
      expect(await commands.run(id, params)).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "profiles.1", code: "duplicate" }] } } });
      expect(store.getSnapshot()).toBe(before);
    }
  });

  it("never stands in a dialog: a seed is taken once, a second click takes the region out again", () => {
    const { model, store } = setup();
    store.commit(faceJoinDocument());
    const settings = () => store.getSnapshot().settings;
    const revolve = new RevolveCommand(revolveHost(model, { step: (n) => `Drehung${n}`, body: (n) => `Körper${n}` }), { decimalComma: false, settings });
    revolve.begin({ profiles: [box, box, other] });
    expect(revolve.getState()).toMatchObject({ profiles: [box, other] });
    expect(revolve.toggleProfile(box)).toBe("removed");
    expect(revolve.getState()).toMatchObject({ profiles: [other] });
    revolve.cancel();

    const emboss = new EmbossCommand(embossHost(model, { step: (n) => `Prägung${n}` }), { decimalComma: false, settings });
    emboss.begin([box, box], [{ body: "b1", face: "f2:end" }]);
    expect(emboss.getState()).toMatchObject({ profiles: [box] });
    emboss.setProfiles([box, other, other]);
    expect(emboss.getState()).toMatchObject({ profiles: [box, other] });
    emboss.cancel();
  });
});

describe("pattern_too_many", () => {
  it("speaks of bodies, fits a pattern and a mirror, and names both numbers", () => {
    const problem = { code: "pattern_too_many", message: "", values: { copies: 1200, allowed: 1000 } } as const;
    const de = problemText(makeState("de").t, problem, undefined, { decimalComma: true });
    const en = problemText(makeState("en").t, problem);
    expect(de).toBe("Dieser Schritt würde 1200 Körper erzeugen; erlaubt sind höchstens 1000. Kopiere weniger Objekte oder, bei einem Muster, weniger Stellen.");
    expect(en).toBe("This step would make 1200 bodies; at most 1000 are allowed. Copy fewer objects or, in a pattern, fewer places.");
  });
});

describe("extrude_too_many_touching", () => {
  it("names both numbers and what to do", () => {
    const problem = { code: "extrude_too_many_touching", message: "", values: { regions: 300, allowed: 256 } } as const;
    expect(problemText(makeState("de").t, problem, undefined, { decimalComma: true })).toBe(
      "300 der gewählten Flächen hängen zusammen; eine Extrusion verbindet höchstens 256 aneinandergrenzende Flächen. Verteile sie auf mehrere Extrusionen, oder entferne die Linien dazwischen. Flächen, die sich nicht berühren, zählen dabei nicht.",
    );
    expect(problemText(makeState("en").t, problem)).toBe(
      "300 of the chosen areas hang together; one extrusion joins at most 256 areas that touch each other. Spread them over several extrusions, or remove the lines between them. Areas that do not touch do not count here.",
    );
  });
});
