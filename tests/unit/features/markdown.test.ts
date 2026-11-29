import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { features } from "../../../app/src/features/data.ts";
import { featuresFileName, renderFeatures } from "../../../scripts/features/render.ts";

const dir = new URL("../../../docs/funktionen/", import.meta.url);

describe("feature overview Markdown", () => {
  for (const language of ["de", "en"] as const) {
    it(`${featuresFileName[language]} matches funktionen.json (run "npm run features" after a change)`, () => {
      const committed = readFileSync(new URL(featuresFileName[language], dir), "utf8");
      expect(committed).toBe(renderFeatures(features, language));
    });
  }

  it("uses the language's key names", () => {
    expect(renderFeatures(features, "de")).toContain("<kbd>Strg+Z</kbd>");
    expect(renderFeatures(features, "en")).toContain("<kbd>Ctrl+Z</kbd>");
  });
});
