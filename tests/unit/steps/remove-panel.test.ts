// The remove dialog as the frame draws it: the check box per body that can be taken out (named by its name, never by an id), what a body that
// a step after the remove uses says, the failures of a preview and of OK with their code, the word of the engine's body_ended in both languages,
// and English. Static markup of the real panel over a made-up state (a frame that gets an invalid field set throws, so rendering also checks the field list).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { i18n } from "../../../app/src/i18n/runtime.ts";
import type { RemoveCommand, RemoveState } from "../../../app/src/steps/remove/command.ts";
import { RemovePanel } from "../../../app/src/steps/remove/Dialog.tsx";
import { removeFeature, withRemove } from "../../../app/src/steps/remove/feature.ts";
import { twoBodies } from "../model/crash-fixture.ts";

const doc = twoBodies();
const base: RemoveState = { phase: "dialog", mode: "create", featureId: "f5", name: "Entfernen1", bodies: ["b1"], invalid: null, pending: false, confirming: false, failure: null };

const command = new Proxy({}, { get: () => () => undefined }) as unknown as RemoveCommand;
const html = (state: RemoveState, over: HalfCubeDocument = doc) => renderToStaticMarkup(createElement(RemovePanel, { command, state, doc: over }));
/** The message line as the user sees it (the reserved copies of every other message are invisible and not part of it). */
const hintOf = (markup: string): string => /data-testid="remove-hint"[^>]*>([^<]*)</.exec(markup)?.[1] ?? "";
/** The test ids of the body check boxes in the order of the page. */
const boxes = (markup: string) => [...markup.matchAll(/data-testid="(remove-body-[^"]+)"/g)].map((m) => m[1]).filter((id) => id !== "remove-body-list");

describe("the remove dialog", () => {
  beforeAll(() => i18n.setLanguage("de"));
  afterAll(() => i18n.setLanguage("de"));

  it("lists the bodies a remove here can take, each with its name, the chosen ones ticked", () => {
    const out = html(base);
    expect(boxes(out)).toEqual(["remove-body-b1", "remove-body-b2"]);
    expect(out).toContain("Körper2");
    expect(out).not.toContain(">b2<");
    expect(out).toContain('data-testid="remove-dialog"');
    expect(out.match(/checked/g)?.length).toBeGreaterThanOrEqual(1);
  });

  it("does not list a body that an earlier step already took out, in a new step, and lists it for the step that took it", () => {
    const taken = withRemove(doc, removeFeature({ id: "f5", name: "Entfernen1", bodies: ["b1"] }, { component: "root" }));
    expect(boxes(html({ ...base, featureId: "f6", bodies: [] }, taken))).toEqual(["remove-body-b2"]);
    // The step itself offers its own body again while it is edited.
    expect(boxes(html({ ...base, mode: "edit", featureId: "f5", bodies: ["b1"] }, taken))).toEqual(["remove-body-b1", "remove-body-b2"]);
  });

  it("says the tip while all is well, and nothing is scolded while no body is chosen yet", () => {
    expect(hintOf(html(base))).toContain("nicht mehr im Ergebnis");
    const empty = html({ ...base, bodies: [], invalid: { kind: "noBodies" } });
    expect(hintOf(empty)).toContain("nicht mehr im Ergebnis");
    expect(empty).not.toContain('data-invalid="true"');
  });

  it("says why OK is off for a body that is not there or that a later step needs, with the names", () => {
    const later = html({ ...base, invalid: { kind: "bodyInUse", body: "b2", steps: ["f4"] } });
    expect(hintOf(later)).toContain("Körper2");
    expect(hintOf(later)).toContain("Extrusion2");
    expect(later).toContain('data-invalid="true"');
    const gone = html({ ...base, invalid: { kind: "notOffered", body: "b1" } });
    expect(hintOf(gone)).toContain("Körper1");
    expect(hintOf(gone)).toContain("nicht da");
  });

  it("says the failure of a preview and of OK with the code of the engine's problem", () => {
    const preview = html({ ...base, failure: { kind: "preview", problem: { code: "body_ended", message: "english", refs: ["b1", "f5"] } } });
    expect(preview).toContain("Vorschau nicht möglich");
    expect(preview).toContain("HC-REMOVE-BODY_ENDED");
    expect(preview).toContain("Körper1");
    const rejected = html({ ...base, failure: { kind: "rejected", problem: { code: "upstream_failed", message: "english", refs: ["f4"] } } });
    expect(rejected).toContain("Entfernen nicht übernommen");
    const engine = html({ ...base, failure: { kind: "engine", error: new Error("The engine ended unexpectedly.") } });
    expect(engine).toContain("HC-REMOVE-ENGINE");
  });

  it("renders in English too", () => {
    i18n.setLanguage("en");
    try {
      const out = html({ ...base, invalid: { kind: "bodyInUse", body: "b2", steps: ["f4"] } });
      expect(out).toContain("Remove");
      expect(hintOf(out)).toContain("Körper2");
      const failed = html({ ...base, failure: { kind: "preview", problem: { code: "body_ended", message: "english", refs: ["b1", "f5"] } } });
      expect(failed).toContain("HC-REMOVE-BODY_ENDED");
    } finally {
      i18n.setLanguage("de");
    }
  });
});
