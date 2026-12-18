// Turns the raw recordings of tests/e2e/specs/manual-clips.spec.ts into the clips of the manual and of the hover help in the program.
//
//   node scripts/docs-html/clips.mjs [--raw <folder>] [--out <folder>] [--lang de|en] [--only id,id] [--ffmpeg <path>]
//   node scripts/docs-html/clips.mjs --check [--out <folder>]
//
// Input  (default _build/clips-raw/<lang>/): <id>.webm, the whole window as the page's screencast records it, and <id>.json, the crop
//         rectangle in CSS pixels of the 1280 x 800 window, the seconds to skip and keep and the frame rate.
// Output (default docs/handbuch/<lang>/clips/): <id>.webm, VP9 in WebM, no sound, 640 x 360, 25 fps (15 for a calm scene), and clips.json, the
//         list of the clips of that language with their size, so the program and the manual build know which clips exist.
// Size: the aim is about 50 kB per clip, the hard limit is 120 kB. A clip over the limit is encoded again with a higher crf (a coarser picture);
//         when even the coarsest setting stays over the limit, the run fails and names the clip: shorten the scene instead.
// --check reads nothing but the finished clips: every file is within the limit and both languages have the same clips. No ffmpeg needed.
//
// ffmpeg is the build Playwright brings (LGPL-2.1, found through Playwright's own registry, installed with `npx playwright install ffmpeg`).
// It is a build tool only: it runs on the machine that makes the clips and is never shipped; the clips are plain files.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");

/** The clip format. */
export const CLIP = { width: 640, height: 360, aim: 50_000, limit: 120_000, crfs: [34, 36, 38, 40, 42, 44] };
export const LANGUAGES = ["de", "en"];

/** The ffmpeg of Playwright's registry (or the one named by --ffmpeg or HALFCUBE_FFMPEG); throws with the install command when there is none. */
export function findFfmpeg(explicit) {
  const named = explicit ?? process.env.HALFCUBE_FFMPEG;
  if (named) {
    if (!existsSync(named)) throw new Error(`ffmpeg not found at ${named}`);
    return named;
  }
  const require = createRequire(join(repoRoot, "package.json"));
  const core = require("playwright-core/lib/coreBundle");
  const path = core.registry.registry.findExecutable("ffmpeg")?.executablePath();
  if (!path || !existsSync(path)) throw new Error("Playwright's ffmpeg is not installed. Run: npx playwright install ffmpeg");
  return path;
}

/** The ffmpeg arguments for one clip at one crf. Exported for the unit test. */
export function ffmpegArguments(meta, input, output, crf) {
  const { x, y, width, height } = meta.crop;
  if (Math.abs(width / height - 16 / 9) > 0.02) throw new Error(`${meta.id}: the crop ${width}x${height} is not 16:9`);
  const filter = `crop=${width}:${height}:${x}:${y},scale=${CLIP.width}:${CLIP.height}:flags=bicubic`;
  return [
    "-y", "-v", "error",
    "-ss", String(meta.from), "-t", String(meta.seconds), "-i", input,
    "-vf", filter,
    "-an", ...(meta.fps === 25 ? [] : ["-r", String(meta.fps)]),
    "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", String(crf), "-pix_fmt", "yuv420p", "-row-mt", "1", "-deadline", "good", "-cpu-used", "1",
    "-g", String(meta.fps * 5), "-aspect", `${CLIP.width}:${CLIP.height}`,
    // Same input, same file: no encoder version, no date, no path in the container.
    "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:v", "+bitexact",
    output,
  ];
}

function encode(ffmpeg, meta, input, output) {
  let size = 0;
  for (const crf of CLIP.crfs) {
    const temporary = output.replace(/\.webm$/, ".part.webm");
    const run = spawnSync(ffmpeg, ffmpegArguments(meta, input, temporary, crf), { encoding: "utf8" });
    if (run.status !== 0) throw new Error(`${meta.id} (${meta.lang}): ffmpeg failed\n${(run.stderr ?? "").slice(-1500)}`);
    size = statSync(temporary).size;
    if (size <= CLIP.limit || crf === CLIP.crfs.at(-1)) {
      renameSync(temporary, output);
      return { crf, size };
    }
    rmSync(temporary, { force: true });
  }
  return { crf: CLIP.crfs.at(-1), size };
}

/** Reads the index of a language's clips (an empty one when there is none yet). */
function readIndex(file, lang) {
  if (!existsSync(file)) return { format: 1, lang, clips: [] };
  return JSON.parse(readFileSync(file, "utf8"));
}

/** Encodes the raw recordings of `lang`. Returns the lines of the report; throws at the end when a clip stays over the limit. */
export function buildLanguage({ lang, rawRoot, outRoot, ffmpeg, only }) {
  const rawFolder = join(rawRoot, lang);
  const outFolder = join(outRoot, lang, "clips");
  if (!existsSync(rawFolder)) throw new Error(`No raw recordings for ${lang} in ${rawFolder}. Record them first (tests/e2e/specs/manual-clips.spec.ts).`);
  mkdirSync(outFolder, { recursive: true });
  const indexFile = join(outFolder, "clips.json");
  const index = readIndex(indexFile, lang);
  const report = [];
  const tooBig = [];
  const ids = readdirSync(rawFolder).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  for (const id of ids) {
    if (only.length > 0 && !only.includes(id)) continue;
    const meta = JSON.parse(readFileSync(join(rawFolder, `${id}.json`), "utf8"));
    const input = join(rawFolder, `${id}.webm`);
    if (!existsSync(input)) throw new Error(`${id} (${lang}): ${input} is missing`);
    const output = join(outFolder, `${id}.webm`);
    const { crf, size } = encode(ffmpeg, meta, input, output);
    const entry = { id, file: `${id}.webm`, bytes: size, seconds: Math.round(meta.seconds * 10) / 10, width: CLIP.width, height: CLIP.height, fps: meta.fps, crf };
    index.clips = [...index.clips.filter((c) => c.id !== id), entry].sort((a, b) => (a.id < b.id ? -1 : 1));
    const note = size > CLIP.limit ? "  OVER THE LIMIT" : size > CLIP.aim * 1.6 ? "  (more than the aim)" : "";
    report.push(`${lang} ${id.padEnd(16)} ${(size / 1000).toFixed(0).padStart(4)} kB  crf ${crf}  ${entry.seconds} s  ${meta.fps} fps${note}`);
    if (size > CLIP.limit) tooBig.push(`${lang}/${id}: ${size} bytes (limit ${CLIP.limit})`);
  }
  writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`);
  if (tooBig.length > 0) throw new Error(`Clips over ${CLIP.limit / 1000} kB even at crf ${CLIP.crfs.at(-1)}: shorten the scene.\n${tooBig.join("\n")}\n${report.join("\n")}`);
  return report;
}

/** The problems of the finished clips: a file over the limit, a file missing from the index, a clip that only one language has. */
export function checkClips(outRoot) {
  const problems = [];
  const sets = {};
  for (const lang of LANGUAGES) {
    const folder = join(outRoot, lang, "clips");
    sets[lang] = new Set();
    if (!existsSync(folder)) continue;
    const index = readIndex(join(folder, "clips.json"), lang);
    for (const file of readdirSync(folder).filter((f) => f.endsWith(".webm"))) {
      const id = file.slice(0, -5);
      sets[lang].add(id);
      const size = statSync(join(folder, file)).size;
      if (size > CLIP.limit) problems.push(`${lang}/clips/${file}: ${size} bytes, over the limit of ${CLIP.limit}`);
      const entry = index.clips.find((c) => c.id === id);
      if (!entry) problems.push(`${lang}/clips/${file} is not in clips.json`);
      else if (entry.bytes !== size) problems.push(`${lang}/clips/${file}: clips.json says ${entry.bytes} bytes, the file has ${size}`);
    }
    for (const entry of index.clips) if (!sets[lang].has(entry.id)) problems.push(`${lang}/clips/clips.json lists ${entry.id}, but the file is missing`);
  }
  for (const lang of LANGUAGES) {
    const other = LANGUAGES.find((l) => l !== lang);
    for (const id of sets[lang]) if (!sets[other].has(id)) problems.push(`The clip ${id} exists in ${lang} but not in ${other}`);
  }
  return problems;
}

function parseArguments(argv) {
  const options = { only: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--check") options.check = true;
    else if (["--raw", "--out", "--lang", "--only", "--ffmpeg"].includes(arg)) {
      if (argv[i + 1] === undefined) throw new Error(`${arg} needs a value.`);
      options[arg.slice(2)] = argv[i + 1];
      i += 1;
    } else throw new Error(`Unknown option ${arg}.`);
  }
  if (options.only !== undefined && typeof options.only === "string") options.only = options.only.split(",").filter(Boolean);
  return options;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const o = parseArguments(process.argv.slice(2));
    const outRoot = resolve(o.out ?? join(repoRoot, "docs", "handbuch"));
    if (o.check) {
      const problems = checkClips(outRoot);
      if (problems.length > 0) throw new Error(problems.join("\n"));
      console.log("The clips are within the limit and both languages have the same ones.");
    } else {
      const languages = o.lang ? [o.lang] : LANGUAGES;
      if (o.lang && !LANGUAGES.includes(o.lang)) throw new Error(`--lang ${o.lang}: de or en.`);
      const ffmpeg = findFfmpeg(o.ffmpeg);
      const rawRoot = resolve(o.raw ?? join(repoRoot, "_build", "clips-raw"));
      for (const lang of languages) for (const line of buildLanguage({ lang, rawRoot, outRoot, ffmpeg, only: o.only })) console.log(line);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
