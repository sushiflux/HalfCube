// Makes the pictures of the program on the website from the pictures of the manual (docs/handbuch/<lang>/bilder/*.png).
//
//   node website/tools/pictures.mjs          write website/assets/images/screen-*.webp and their entries in website/content/pictures.json
//   node website/tools/pictures.mjs --check  only say which pictures are older than the manual
//
// Run it again after the manual got new pictures. The scaling happens in a headless Edge (no window), so no picture tool has to be installed.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { repoRoot, websiteRoot } from "../lib/paths.mjs";

/** Picture of the manual -> the widths the website needs. */
export const SCREENS = {
  "fenster-ueberblick": [1000, 2000],
  "mass-bereiche": [700, 1200],
  "dialog-abrunden": [700, 1400],
  "analyse-schnitt": [700, 1500],
  "messen-bemassung": [700, 1500],
  stueckliste: [700, 1500],
  "export-dialog": [700, 1500],
  "installation-willkommen": [700, 1200],
};

const indexFile = join(websiteRoot, "content", "pictures.json");
const sourceOf = (name, lang) => join(repoRoot, "docs", "handbuch", lang, "bilder", `${name}.png`);
const digest = (data) => createHash("sha256").update(data).digest("hex");

/** Names of the pictures whose source in the manual has changed since they were made. */
export function outdatedScreens(index = JSON.parse(readFileSync(indexFile, "utf8"))) {
  const old = [];
  for (const name of Object.keys(SCREENS)) {
    for (const lang of ["de", "en"]) {
      const key = `screen-${name}-${lang}`;
      if (index[key]?.source !== digest(readFileSync(sourceOf(name, lang)))) old.push(key);
    }
  }
  return old;
}

async function make() {
  const { chromium } = await import("playwright-core");
  const index = JSON.parse(readFileSync(indexFile, "utf8"));
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    for (const [name, widths] of Object.entries(SCREENS)) {
      for (const lang of ["de", "en"]) {
        const data = readFileSync(sourceOf(name, lang));
        const made = await page.evaluate(
          async ({ png, widths: wanted }) => {
            const blob = await (await fetch(`data:image/png;base64,${png}`)).blob();
            const full = await createImageBitmap(blob);
            const out = [];
            for (const width of [...new Set(wanted.map((w) => Math.min(w, full.width)))]) {
              const height = Math.round((full.height * width) / full.width);
              const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
              const canvas = new OffscreenCanvas(width, height);
              canvas.getContext("2d").drawImage(bitmap, 0, 0);
              const webp = new Uint8Array(await (await canvas.convertToBlob({ type: "image/webp", quality: 0.82 })).arrayBuffer());
              let text = "";
              for (let i = 0; i < webp.length; i += 8192) text += String.fromCharCode(...webp.subarray(i, i + 8192));
              out.push({ width, height, data: btoa(text) });
            }
            return out;
          },
          { png: data.toString("base64"), widths },
        );
        const key = `screen-${name}-${lang}`;
        for (const m of made) writeFileSync(join(websiteRoot, "assets", "images", `${key}-${m.width}.webp`), Buffer.from(m.data, "base64"));
        const largest = made.at(-1);
        index[key] = { width: largest.width, height: largest.height, widths: made.map((m) => m.width), source: digest(data) };
      }
    }
  } finally {
    await browser.close();
  }
  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(indexFile, `${JSON.stringify(sorted, null, 1)}\n`);
  return Object.keys(SCREENS).length * 2;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--check")) {
    const old = outdatedScreens();
    console.log(old.length === 0 ? "Alle Bilder sind auf dem Stand des Handbuchs." : `Älter als das Handbuch: ${old.join(", ")}`);
    process.exitCode = old.length === 0 ? 0 : 1;
  } else console.log(`${await make()} Bilder geschrieben.`);
}
