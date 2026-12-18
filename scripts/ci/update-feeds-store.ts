// The GitHub side of the update feeds (update-feeds-lib.ts), through the GitHub CLI that every runner has. `gh` reads its token from
// GH_TOKEN itself; it is never an argument. Every command names the repository, so no clone is needed.
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FeedError, type FeedStore, type ReleaseInfo } from "./update-feeds-lib.ts";

/** Runs gh and returns its standard output; throws with its error output when it fails. */
export type GhRunner = (args: string[]) => string;

export const runGh: GhRunner = (args) => {
  const r = spawnSync("gh", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error) throw new FeedError(`gh could not be started: ${r.error.message}`);
  if (r.status !== 0) throw new FeedError(`gh ${args.slice(0, 3).join(" ")} failed (code ${r.status}): ${r.stderr.trim()}`);
  return r.stdout;
};

interface ApiRelease {
  tag_name: string;
  draft: boolean;
  assets: { id: number; name: string; size: number; state: string; digest?: string | null }[];
}

const title = (channel: string): string => `Update feed ${channel} / Update-Feed ${channel}`;
const notes = `This is not a version to install: the update function of the program reads its updates from here. Downloads are in the version releases.

---

Das ist keine Version zum Installieren: Die Update-Funktion des Programms liest hier ihre Updates. Die Downloads stehen in den Releases der Versionen.
`;

export function githubFeedStore(repo: string, workDir: string, gh: GhRunner = runGh): FeedStore {
  mkdirSync(workDir, { recursive: true });
  return {
    releases: () =>
      (JSON.parse(gh(["api", "--paginate", "--slurp", `repos/${repo}/releases?per_page=100`])) as ApiRelease[][]).flat().map(
        (r): ReleaseInfo => ({
          tag: r.tag_name,
          draft: r.draft,
          assets: r.assets.map((a) => ({ id: a.id, name: a.name, size: a.size, state: a.state, digest: a.digest ?? null })),
        }),
      ),
    readText: (asset) => gh(["api", "-H", "Accept: application/octet-stream", `repos/${repo}/releases/assets/${asset.id}`]),
    // A pre-release that is never "latest". No target: the tag goes onto the newest commit of the default branch, and no workflow
    // listens to feed-* tags.
    createFeedRelease: (tag, channel) => {
      gh(["release", "create", tag, "--repo", repo, "--prerelease", "--latest=false", "--title", title(channel), "--notes", notes]);
    },
    download: (tag, name) => {
      gh(["release", "download", tag, "--repo", repo, "--pattern", name, "--dir", workDir, "--clobber"]);
      return join(workDir, name);
    },
    upload: (tag, file) => {
      gh(["release", "upload", tag, file, "--repo", repo]);
    },
    uploadText: (tag, name, text) => {
      const file = join(workDir, name);
      writeFileSync(file, text, "utf8");
      gh(["release", "upload", tag, file, "--repo", repo]);
    },
    rename: (asset, name) => {
      gh(["api", "-X", "PATCH", `repos/${repo}/releases/assets/${asset.id}`, "-f", `name=${name}`]);
    },
    remove: (asset) => {
      gh(["api", "-X", "DELETE", `repos/${repo}/releases/assets/${asset.id}`]);
    },
  };
}
