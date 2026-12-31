// Vite config of the browser demo: `npm run build:demo` writes a folder of static files to _build/demo. The page is the program's own interface
// (app/src/demo/main.tsx); the engine is the WebAssembly build of engine/scripts/build-wasm.ps1 -Demo.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import noscript from "./app/src/demo/noscript.json" with { type: "json" };
import brandingFile from "./branding/branding.json" with { type: "json" };
import { readBuildInfo, repoRoot } from "./config/build-info.ts";
import { demoMetaPolicy } from "./config/demo/headers.ts";
import { demoItems, noticesPage } from "./config/demo/notices.ts";

const buildInfo = readBuildInfo();
const outDir = resolve(repoRoot, process.env.HALFCUBE_DEMO_OUT ?? "_build/demo");
/** HALFCUBE_DEMO_ENGINE: another engine folder (the browser tests use the engine with test commands). */
const engineDir = resolve(repoRoot, process.env.HALFCUBE_DEMO_ENGINE ?? "engine/_build/wasm-demo");
/** The licence texts of the compiler's runtime lie in the folder of the demo engine only. */
const runtimeLicences = resolve(repoRoot, "engine/_build/wasm-demo/licenses");

const VIRTUAL = "virtual:demo-engine";

function engineFile(name: string): { bytes: Buffer; url: string } {
  const path = join(engineDir, name);
  if (!existsSync(path)) throw new Error(`${path} is missing; build the engine with engine/scripts/build-wasm.ps1 -Demo first.`);
  const bytes = readFileSync(path);
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 10);
  return { bytes, url: `engine/${name.replace(/\.(\w+)$/, `-${hash}.$1`)}` };
}

/** The program's styles leave the demo's folder out (index.css); the demo needs its own class names too. */
function demoStyles(): Plugin {
  const line = '@source not "./demo";';
  return {
    name: "demo-styles",
    enforce: "pre",
    transform(code, id) {
      if (!id.replaceAll("\\", "/").endsWith("/app/src/index.css")) return undefined;
      if (!code.includes(line)) throw new Error(`app/src/index.css no longer has the line ${line}`);
      return { code: code.replace(line, ""), map: null };
    },
  };
}

/** Puts the engine, the licences and the packed copies beside the page. */
function demoFiles(): Plugin {
  const script = engineFile("halfcube-engine.mjs");
  const wasm = engineFile("halfcube-engine.wasm");
  return {
    name: "demo-files",
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : undefined),
    load: (id) =>
      id === `\0${VIRTUAL}`
        ? `export const engineModuleUrl = ${JSON.stringify(script.url)};\nexport const engineWasmUrl = ${JSON.stringify(wasm.url)};\nexport const engineBytes = ${wasm.bytes.byteLength};\n`
        : undefined,
    transformIndexHtml: {
      order: "post",
      handler: (html) => ({
        html: html.replaceAll("%PRODUCT_NAME%", brandingFile.name).replace("%NOSCRIPT%", `${noscript.en} ${noscript.de}`),
        tags: [{ tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: demoMetaPolicy }, injectTo: "head-prepend" }],
      }),
    },
    writeBundle() {
      for (const folder of ["engine", "licenses"]) mkdirSync(join(outDir, folder), { recursive: true });
      renameSync(join(outDir, "demo.html"), join(outDir, "index.html"));
      for (const { bytes, url } of [script, wasm]) writeFileSync(join(outDir, url), bytes);
      for (const language of ["de", "en"] as const) writeFileSync(join(outDir, `notices-${language}.html`), noticesPage(language, buildInfo.id));
      copyFileSync(resolve(repoRoot, "config/demo/notices.css"), join(outDir, "notices.css"));
      copyFileSync(resolve(repoRoot, "branding/icons/icon-32.png"), join(outDir, "notices-icon.png"));
      for (const { textFile } of demoItems(buildInfo.id)) {
        if (textFile === null) continue;
        const own = resolve(repoRoot, "app/public", textFile);
        copyFileSync(existsSync(own) ? own : join(runtimeLicences, textFile.replace("licenses/", "")), join(outDir, textFile));
      }
      pack();
    },
  };
}

/** Packed copies beside the files, for servers that send them as they are; packing 30 MB at every visit would be slow. */
function pack(): void {
  const quick = process.env.HALFCUBE_DEMO_QUICK === "1";
  for (const entry of readdirSync(outDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || ![".html", ".css", ".js", ".mjs", ".wasm", ".txt"].includes(extname(entry.name))) continue;
    const path = join(entry.parentPath, entry.name);
    const bytes = readFileSync(path);
    writeFileSync(`${path}.gz`, gzipSync(bytes, { level: quick ? 1 : 9 }));
    const params = { [constants.BROTLI_PARAM_QUALITY]: quick ? 4 : 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.byteLength };
    writeFileSync(`${path}.br`, brotliCompressSync(bytes, { params }));
  }
}

export default defineConfig({
  root: resolve(repoRoot, "app"),
  // Relative addresses: the folder works under any path of a website.
  base: "./",
  // Only the licence texts of what the demo contains are copied (demoFiles), not the folder of the desktop program.
  publicDir: false,
  plugins: [demoStyles(), react(), tailwindcss(), demoFiles()],
  define: {
    __BUILD_INFO__: JSON.stringify(buildInfo),
    __HC_UPDATES_DEMO__: "false",
    __HC_CHANGELOG__: JSON.stringify(""),
  },
  build: {
    outDir,
    emptyOutDir: true,
    target: "es2023",
    sourcemap: false,
    reportCompressedSize: false,
    rolldownOptions: { input: resolve(repoRoot, "app/demo.html") },
  },
  worker: { format: "es" },
});
