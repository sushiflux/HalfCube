// Finds text that has no room in the drawing workspace, which only the real program shows (text-room.mjs opens pages in a browser without it). The program
// is started by the helpers of the end-to-end suite (tests/e2e/text-room), opens every state of the workspace and measures it with the same function as
// text-room.mjs, plus what that one cannot see: tooltips, fields, texts sticking out of their buttons and the sheet itself. German is measured first, so only
// what the longer texts cause is listed.
//
//   npm run check:text-room-drawing                             pseudo, en, es, fr, it and ru at 960 and 1280 pixels
//   npm run check:text-room-drawing -- --lang it                one or more languages, separated by commas
//   npm run check:text-room-drawing -- --width 960,1440         other window widths
//   npm run check:text-room-drawing -- --scene section,detail   only some scenes (names in tests/e2e/text-room/names.ts)
//   npm run check:text-room-drawing -- --keep-german            uses the German measurements of the run before
//   npm run check:text-room-drawing -- --report                 only writes the report again from what was measured
//
// It needs the built engine, as the end-to-end suite does; HALFCUBE_E2E_SKIP_BUILD=1 reuses the bundles of an earlier run. Exit code 1 when a state was not
// opened, and with findings in a translation; the pseudo language only points at risks. Report and pictures: _build/text-room-drawing.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { OUTPUT, rawName, SCENES } from "../../tests/e2e/text-room/names.ts";
import { groupPlaces, placeLine, type PageFinding } from "./text-room-measure.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const out = join(root, ...OUTPUT);
const args = process.argv.slice(2);
const listOf = (name: string, fallback: readonly string[]): string[] => (args.includes(name) ? (args[args.indexOf(name) + 1] ?? "").split(",").filter(Boolean) : [...fallback]);
const languages = listOf("--lang", ["pseudo", "en", "es", "fr", "it", "ru"]).filter((l) => l !== "de");
const widths = listOf("--width", ["960", "1280"]).map(Number);
const scenes = listOf("--scene", SCENES);
const unknown = scenes.filter((s) => !(SCENES as readonly string[]).includes(s));
if (unknown.length > 0 || scenes.length === 0) throw new Error(`Unknown scene: ${unknown.join(", ")}. There are: ${SCENES.join(", ")}.`);

interface Seen {
  found: { reason: string; place: string; text: string }[];
  sizes: Record<string, { size: number; text: string }>;
  shot?: string;
}
interface Raw {
  planned: string[];
  looked: Record<string, Seen>;
  tips: Record<string, number>;
  failed: string | null;
}

const rawFile = (lang: string, width: number, scene: string): string => join(out, "raw", rawName(lang, width, scene));
/** A text on the sheet that is set this much smaller than the German one is named. */
const SMALLER = 0.8;

let runFailed = false;
if (!args.includes("--report")) {
  const measured = args.includes("--keep-german") ? languages : ["de", ...languages];
  // Only what this run measures again is removed, so nothing old can pass for a state that was not opened.
  for (const lang of measured) for (const width of widths) for (const scene of scenes) rmSync(rawFile(lang, width, scene), { force: true });
  mkdirSync(out, { recursive: true });
  const cli = join(root, "node_modules", "@playwright", "test", "cli.js");
  const env = { ...process.env, HALFCUBE_TEXT_ROOM_LANGS: measured.join(","), HALFCUBE_TEXT_ROOM_WIDTHS: widths.join(","), HALFCUBE_TEXT_ROOM_SCENES: scenes.join(",") };
  const result = spawnSync(process.execPath, [cli, "test", "-c", join("tests", "e2e", "text-room", "playwright.config.ts")], { cwd: root, env, stdio: "inherit" });
  runFailed = result.status !== 0;
}

const read = (lang: string, width: number, scene: string): Raw | null => (existsSync(rawFile(lang, width, scene)) ? (JSON.parse(readFileSync(rawFile(lang, width, scene), "utf8")) as Raw) : null);
const key = (f: { place: string; reason: string }): string => `${f.place} ${f.reason}`;

const report: string[] = [];
const summaries: string[] = [];
let bad = runFailed;
for (const lang of languages) {
  const results: (PageFinding & { shot?: string | undefined })[] = [];
  const failed: string[] = [];
  let looked = 0;
  let tooltips = 0;
  let order = 0;
  for (const width of widths) {
    for (const scene of scenes) {
      const german = read("de", width, scene);
      const own = read(lang, width, scene);
      const why = own?.failed ?? german?.failed ?? "not run";
      const planned = own?.planned ?? german?.planned;
      if (!planned) {
        failed.push(`${scene} (${width}): could not be opened: ${why}`);
        continue;
      }
      tooltips += Object.values(own?.tips ?? {}).reduce((a, b) => a + b, 0);
      for (const name of planned) {
        order += 1;
        const now = own?.looked[name], before = german?.looked[name];
        if (!now || !before) {
          failed.push(`${scene}/${name} (${width}): could not be opened${now ? " in German" : ""}: ${why}`);
          continue;
        }
        looked += 1;
        const known = new Set(before.found.map(key));
        const found = now.found.filter((f) => !known.has(key(f)));
        for (const [place, text] of Object.entries(now.sizes)) {
          const german = before.sizes[place];
          if (german && text.size < german.size * SMALLER) found.push({ reason: `set smaller on the sheet (${Math.round((100 * text.size) / german.size)} % of German)`, place, text: text.text });
        }
        for (const f of found) results.push({ order, width, name: `${scene}/${name}`, reason: f.reason, place: f.place, text: f.text, shot: now.shot });
      }
    }
  }
  const lines = groupPlaces(results).map((f) => `${placeLine(f)}${f.shot ? ` -> ${f.shot}` : ""}`);
  const summary = `${looked} states looked at in "${lang}" (${tooltips} tooltips), ${lines.length} places without enough room, ${failed.length} states not opened.`;
  writeFileSync(join(out, `report-${lang}.txt`), `${[...failed, ...lines].join("\n")}\n`);
  report.push(`== ${lang}`, ...failed, ...lines, summary, "");
  summaries.push(summary);
  if (failed.length > 0 || (lang !== "pseudo" && lines.length > 0)) bad = true;
}

// What German has no room for is no matter of translation, but it is not right either.
const inGerman: PageFinding[] = [];
let order = 0;
for (const width of widths) {
  for (const scene of scenes) {
    for (const [name, seen] of Object.entries(read("de", width, scene)?.looked ?? {})) {
      order += 1;
      for (const f of seen.found) inGerman.push({ order, width, name: `${scene}/${name}`, reason: f.reason, place: f.place, text: f.text });
    }
  }
}
report.push("== already so in German (not counted above)", ...groupPlaces(inGerman).map(placeLine));

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "report.txt"), `${report.join("\n")}\n`);
for (const line of report) console.log(line);
console.log(`\n${summaries.join("\n")}\nReport: ${OUTPUT.join("/")}/report.txt`);
process.exitCode = bad ? 1 : 0;
