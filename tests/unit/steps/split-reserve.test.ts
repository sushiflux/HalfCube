// The room under the fields of the three split dialogs: every hint, refusal and lost-reference text of a kind's catalogue is in its
// messageReserve, in both languages, with no placeholder left open; and the failure notice has its room too. The same check the shared reserve test
// makes for the older kinds (message-reserve.test.ts), for the split kinds.
import { describe, expect, it } from "vitest";
import { catalogues, makeState, type Translate } from "../../../app/src/i18n/core.ts";
import type { ContentLanguage as Language } from "../../../app/src/i18n/registry.ts";
import { failureReserve } from "../../../app/src/steps/split-common/messages.ts";
import { messageReserve as splitBodyReserve } from "../../../app/src/steps/splitBody/messages.ts";
import { messageReserve as splitFaceReserve } from "../../../app/src/steps/splitFace/messages.ts";
import { messageReserve as splitSilhouetteReserve } from "../../../app/src/steps/splitSilhouette/messages.ts";

/** The keys of a namespace that read as something the message line says (the pattern of message-reserve.test.ts). */
const MESSAGE_KEY = /^(hint[A-Za-z]*|invalid[A-Za-z]+|error[A-Za-z]+|problem[A-Za-z]+|[a-z]+Lost|[a-z]+Ambiguous|[a-z]+Unsuitable[A-Za-z]*|[a-z]+NotPlanar|[a-z]+InPlane|notBefore|pending|ready)$/;

const asPattern = (template: string): RegExp => new RegExp(template.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\{\w+\\\}/g, ".+"), "s");

const CASES: readonly { kind: "splitBody" | "splitFace" | "splitSilhouette"; reserve: (t: Translate) => string[] }[] = [
  { kind: "splitBody", reserve: splitBodyReserve },
  { kind: "splitFace", reserve: splitFaceReserve },
  { kind: "splitSilhouette", reserve: splitSilhouetteReserve },
];

for (const language of ["de", "en"] as Language[]) {
  describe(`split dialogs, ${language}`, () => {
    const { t } = makeState(language);
    for (const { kind, reserve } of CASES) {
      it(`${kind}: every text of its message line is in the room under the fields, with names filled in`, () => {
        const reserved = reserve(t);
        const texts = (catalogues[language].steps as Record<string, Record<string, unknown>>)[kind] ?? {};
        const missing = Object.entries(texts)
          .filter(([key, value]) => typeof value === "string" && MESSAGE_KEY.test(key) && !key.endsWith("Title"))
          .filter(([, value]) => !reserved.some((text) => asPattern(value as string).test(text)))
          .map(([key]) => key);
        expect(missing).toEqual([]);
        for (const text of reserved) expect(text).not.toMatch(/\{\w+\}/);
        expect(failureReserve(t, kind).map((r) => r.code)).toEqual(expect.arrayContaining([expect.stringMatching(/^HC-SPLIT/)]));
      });
    }
  });
}
