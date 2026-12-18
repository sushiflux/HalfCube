// A small stand-in for the finished browser demo (npm run build:demo), so the website tests do not need the real one: the same layout, tiny files, packed copies.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { brotliCompressSync, gzipSync } from "node:zlib";

const PAGE = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><title>Demo</title><script type="module" crossorigin src="./assets/demo-abc123.js"></script><link rel="stylesheet" crossorigin href="./assets/demo-abc123.css"></head><body><div id="root"></div></body></html>`;

/** `channel` is the one the stand-in says it was built for, as the bundler bakes it into the script (config/build-info.ts). */
export function writeDemoFixture(folder: string, channel = "release"): void {
  const file = (path: string, text: string | Uint8Array, packed = true) => {
    mkdirSync(join(folder, path, ".."), { recursive: true });
    writeFileSync(join(folder, path), text);
    if (!packed) return;
    writeFileSync(`${join(folder, path)}.gz`, gzipSync(text));
    writeFileSync(`${join(folder, path)}.br`, brotliCompressSync(text));
  };
  file("index.html", PAGE);
  for (const lang of ["de", "en"]) file(`notices-${lang}.html`, `<!doctype html><html lang="${lang}"><head><meta charset="UTF-8"><title>Licences</title></head><body><a href="index.html">Demo</a></body></html>`);
  file("assets/demo-abc123.js", `export const demo = 1;const build={id:\`v2026.12.1.1.1000\`,channel:\`${channel}\`};\n`);
  file("assets/demo-abc123.css", "body { margin: 0; }\n");
  file("engine/halfcube-engine-1111111111.mjs", "export default 1;\n");
  file("engine/halfcube-engine-2222222222.wasm", new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]));
  file("licenses/boost.txt", "Boost licence\n");
}
