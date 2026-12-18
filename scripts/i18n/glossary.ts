// Writes the glossaries of all translated languages again (docs/uebersetzung/glossar.<id>.md): German and English from the interface, the words people filled
// in stay. --check: exit code 1 when one is out of date.
import { translatedLanguages } from "./languages.ts";
import { glossaryPath, updateGlossary } from "./glossary-file.ts";
import { readSource } from "./source.ts";

const check = process.argv.includes("--check");
const source = await readSource();
for (const language of translatedLanguages) {
  if (!updateGlossary(language, source, check)) continue;
  if (check) {
    console.error(`${glossaryPath(language)} is out of date; run "npm run translations:glossary".`);
    process.exitCode = 1;
  } else console.log(`Wrote ${glossaryPath(language)}`);
}
