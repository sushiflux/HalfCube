// Command line of the job "update-feeds" (.github/workflows/ci.yml): keeps the fixed update feeds feed-nightly, feed-beta and
// feed-release. The rules are in update-feeds-lib.ts.
//
//   node scripts/ci/update-feeds.ts update --tag <version tag> --repo <owner>/<name> --work <folder>
//        after the release of that tag was published: brings every feed up to date (token in GH_TOKEN, contents: write). It can be run
//        again at any time; it then does only what is missing.
//   node scripts/ci/update-feeds.ts verify --tag <version tag> --repo <owner>/<name>
//        reads the feeds through their public address, without a token, with some patience for the download host
//   node scripts/ci/update-feeds.ts prune --repo <owner>/<name> --work <folder>
//        removes packages the feeds no longer name from the three feed releases (off in the workflow unless switched on)
//
// Exit code 1 with the reason on stderr for every failure.
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkPublicFeeds, FeedError, prunePackages, updateAllFeeds } from "./update-feeds-lib.ts";
import { githubFeedStore } from "./update-feeds-store.ts";

const VERIFY_ATTEMPTS = 12;
const VERIFY_PAUSE_MS = 10_000;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { tag: { type: "string" }, repo: { type: "string" }, work: { type: "string" } } });
  const need = (name: "tag" | "repo" | "work"): string => {
    const value = values[name];
    if (!value) throw new FeedError(`Missing --${name}.`);
    return value;
  };
  const repo = need("repo");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new FeedError(`--repo must be <owner>/<name>, not "${repo}".`);
  const branding = JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "branding", "branding.json"), "utf8")) as { name: string };
  const options = {
    packageId: branding.name,
    log: (line: string) => console.log(line),
    warn: (line: string) => console.log(`::warning::${line}`),
  };

  switch (positionals[0]) {
    case "update":
      updateAllFeeds(githubFeedStore(repo, resolve(need("work"))), { ...options, tag: need("tag") });
      return;
    case "prune":
      prunePackages(githubFeedStore(repo, resolve(need("work"))), options);
      return;
    case "verify": {
      let problems: string[] = [];
      for (let attempt = 1; attempt <= VERIFY_ATTEMPTS; attempt++) {
        problems = await checkPublicFeeds(`https://github.com/${repo}/releases/download`, { packageId: branding.name, tag: need("tag") });
        if (problems.length === 0) {
          console.log("The feeds are reachable and list the newest versions.");
          return;
        }
        console.log(`Attempt ${attempt}: ${problems.join("; ")}`);
        if (attempt < VERIFY_ATTEMPTS) await new Promise((done) => setTimeout(done, VERIFY_PAUSE_MS));
      }
      throw new FeedError(problems.join("\n"));
    }
    default:
      throw new FeedError("Usage: update-feeds.ts <update|verify|prune> ...");
  }
}

try {
  await main();
} catch (error) {
  if (!(error instanceof FeedError)) throw error;
  for (const line of error.message.split("\n")) console.error(`::error::${line}`);
  process.exit(1);
}
