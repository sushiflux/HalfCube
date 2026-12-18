// Folders of the website build.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const websiteRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const repoRoot = resolve(websiteRoot, "..");
export const defaultOutDir = join(repoRoot, "_build", "website");
