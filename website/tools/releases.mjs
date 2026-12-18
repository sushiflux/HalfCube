// Writes the published versions into config/releases.json, so the website offers exactly what is on GitHub.
//
//   node website/tools/releases.mjs            writes the file
//   node website/tools/releases.mjs --check    only compares, fails when a published version is missing
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareVersionIds, releaseProblems } from "../lib/data.mjs";
import { repoRoot, websiteRoot } from "../lib/paths.mjs";

// A pre-release is tagged with its full id and its channel, a full release with the short version alone.
const TAG = /^(?:(v\d+(?:\.\d+){4})-(nightly|beta)|v\d+(?:\.\d+){2})$/;
const ID = /^v\d+(?:\.\d+){4}$/;

/** One release as the GitHub interface describes it -> an entry of releases.json, or null when it has no installer or is not published. */
export function fromGitHub(release, atTag) {
  const tag = TAG.exec(release.tag_name);
  const setup = release.assets?.find((a) => /^HalfCube-Setup-.*\.exe$/.test(a.name));
  const sum = /^sha256:([0-9a-f]{64})$/.exec(setup?.digest ?? "");
  if (release.draft || !tag || !setup || !sum) return null;
  // The id of a full release stands in the second line of its version.txt.
  const version = tag[1] ?? String(atTag("version.txt")).split("\n")[1]?.trim();
  if (!ID.test(version ?? "")) throw new Error(`version.txt im Tag ${release.tag_name} nennt keine vollständige Version.`);
  const constants = JSON.parse(atTag("protocol/engine-protocol.json")).constants;
  return {
    version,
    channel: tag[2] ?? "release",
    date: release.published_at.slice(0, 10),
    tag: release.tag_name,
    setup: { file: setup.name, bytes: setup.size, sha256: sum[1] },
    functions: createHash("sha256").update(atTag("docs/funktionen/funktionen.json")).digest("hex"),
    documentFormat: constants.find((c) => c.name === "documentFormat").value,
  };
}

async function main() {
  const file = join(websiteRoot, "config", "releases.json");
  const { repository } = JSON.parse(readFileSync(join(websiteRoot, "config", "site.json"), "utf8"));
  const response = await fetch(`${repository.replace("https://github.com/", "https://api.github.com/repos/")}/releases?per_page=100`, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub antwortet mit ${response.status}. Die Liste bleibt, wie sie ist.`);
  const atTag = (tag) => (path) => {
    try {
      return execFileSync("git", ["show", `${tag}:${path}`], { cwd: repoRoot, maxBuffer: 1e8, stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      throw new Error(`Das Tag ${tag} fehlt in dieser Kopie. Hol die Tags mit "git fetch --tags".`);
    }
  };
  const releases = (await response.json()).map((r) => fromGitHub(r, atTag(r.tag_name))).filter(Boolean);
  releases.sort((a, b) => compareVersionIds(b.version, a.version));
  const problems = releaseProblems(releases);
  if (problems.length) throw new Error(problems.join("\n"));
  const old = JSON.parse(readFileSync(file, "utf8"));
  if (JSON.stringify(old.releases) === JSON.stringify(releases)) console.log(`config/releases.json ist aktuell (${releases.length}).`);
  else if (process.argv.includes("--check")) throw new Error("config/releases.json ist nicht auf dem Stand von GitHub: node website/tools/releases.mjs ausführen.");
  else {
    writeFileSync(file, `${JSON.stringify({ ...old, releases }, null, 2)}\n`);
    console.log(`config/releases.json: ${releases.length} Versionen.`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
