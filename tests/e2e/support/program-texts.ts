// The German and English texts of the program as their files have them ({product} not filled in), for the specs that take the figures of the manual. They
// are read from the disk with nothing of the bundler; the other specs ask catalogues.ts, which has every language as the window shows it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { putFiles } from "../../../app/src/i18n/merge.ts";
import type { Messages } from "../../../app/src/i18n/types.ts";
import { repoRoot, type Lang } from "./paths.ts";

function read(language: Lang): Messages {
  const dir = join(repoRoot, "translations", language);
  const names = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) => name.endsWith(".json") && name !== "setup.json");
  return putFiles(names.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as unknown)) as unknown as Messages;
}

export const programTexts: Readonly<Record<Lang, Messages>> = { de: read("de"), en: read("en") };
