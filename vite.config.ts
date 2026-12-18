// Vite config of the UI (app/), which runs inside the Electron window (built bundle through app://, dev server through
// HALFCUBE_DEV_URL). The dev server binds 127.0.0.1 only and sends the cross-origin isolation headers.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, type Plugin } from "vite";
import { readBuildInfo, readDevPorts, repoRoot } from "./config/build-info.ts";
import type { Channel } from "./app/src/version.ts";
import { isolationHeaders, manualResponseHeaders } from "./config/security.ts";
import { resolveManualFolder } from "./desktop/src/manual-path.ts";
import { CLIPS_INDEX, clipsIndexOf, isInsideFolder, manualContentType, manualFilePath, parseByteRange, parseManualRequest } from "./desktop/src/manual-serve.ts";
import brandingFile from "./branding/branding.json" with { type: "json" };

const ports = readDevPorts();
const buildInfo = readBuildInfo();

/**
 * The customer changelog of the build's channel, shipped inside the bundle for "Was ist neu": CHANGELOG.nightly.md, CHANGELOG.beta.md
 * or CHANGELOG.md. A dev build reads the nightly file. A file that does not exist (yet) gives an empty text, never a build error.
 */
function changelogFile(channel: Channel): string {
  return channel === "release" ? "CHANGELOG.md" : channel === "beta" ? "CHANGELOG.beta.md" : "CHANGELOG.nightly.md";
}

function readChangelog(channel: Channel): string {
  const file = resolve(repoRoot, changelogFile(channel));
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/** Replaces %PRODUCT_NAME% in index.html, so the product name stays in branding/branding.json only. */
function brandingHtml(): Plugin {
  return {
    name: "branding-html",
    transformIndexHtml: (html) => html.replaceAll("%PRODUCT_NAME%", brandingFile.name),
  };
}

/**
 * The HTML manual under /handbuch/<language>/ on the dev server, as the program's app:// handler serves it (desktop/src/main.ts, serveManual): the window shows
 * the manual in a frame of its own origin. The folder is the build folder of the manual (npm run build:manual) or HALFCUBE_MANUAL_DIR; same checks as there.
 */
function manualFiles(): Plugin {
  return {
    name: "manual-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const raw = (req.url ?? "").split("?")[0] ?? "";
        let path: string;
        try {
          path = decodeURIComponent(raw);
        } catch {
          return next();
        }
        const manual = parseManualRequest(path);
        if (!manual) return next();
        const folder = resolveManualFolder({ packaged: false, resourcesPath: "", repoRoot, env: process.env, exists: existsSync, language: manual.language });
        if (manual.file === CLIPS_INDEX) {
          let names: string[] = [];
          try {
            names = folder.ok ? readdirSync(resolve(folder.dir, "clips")) : [];
          } catch {
            names = [];
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          for (const [name, value] of Object.entries(manualResponseHeaders)) res.setHeader(name, value);
          res.end(req.method === "HEAD" ? undefined : clipsIndexOf(names));
          return;
        }
        const file = folder.ok ? manualFilePath(folder.dir, manual) : null;
        const type = manualContentType(manual.file);
        let real: string | null = null;
        try {
          real = file && folder.ok && type ? realpathSync(file) : null;
          if (real && !isInsideFolder(realpathSync(folder.ok ? folder.dir : ""), real)) real = null;
          if (real && !statSync(real).isFile()) real = null;
        } catch {
          real = null;
        }
        if (!real || !type) {
          res.statusCode = 404;
          res.end("Not found");
          return;
        }
        for (const [name, value] of Object.entries(manualResponseHeaders)) res.setHeader(name, value);
        res.setHeader("Content-Type", type);
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("Accept-Ranges", "bytes");
        // A video asks for parts of its file; answered like the program's own server does.
        const size = statSync(real).size;
        const range = parseByteRange(typeof req.headers.range === "string" ? req.headers.range : null, size);
        if (range === "invalid") {
          res.statusCode = 416;
          res.setHeader("Content-Range", `bytes */${size}`);
          res.end();
          return;
        }
        if (req.method === "HEAD") {
          res.statusCode = 200;
          res.setHeader("Content-Length", String(size));
          res.end();
          return;
        }
        const whole = readFileSync(real);
        if (range === null) {
          res.statusCode = 200;
          res.end(whole);
          return;
        }
        res.statusCode = 206;
        res.setHeader("Content-Range", `bytes ${range.start}-${range.end}/${size}`);
        res.end(whole.subarray(range.start, range.end + 1));
      });
    },
  };
}

export default defineConfig({
  root: resolve(repoRoot, "app"),
  base: "./",
  // app/public is copied unchanged into the build and served by the dev server; it holds the licence texts of the info view
  // (app/public/licenses, generated by scripts/notices/generate.ts).
  publicDir: resolve(repoRoot, "app", "public"),
  plugins: [react(), tailwindcss(), brandingHtml(), manualFiles()],
  define: {
    __BUILD_INFO__: JSON.stringify(buildInfo),
    // The update demo (?updates-demo=..., app/src/updates/demo-bridge.ts) exists in the dev channel only: in every other channel this
    // constant is the literal false and the demo module is dropped from the bundle.
    __HC_UPDATES_DEMO__: JSON.stringify(buildInfo.channel === "dev"),
    __HC_CHANGELOG__: JSON.stringify(readChangelog(buildInfo.channel)),
  },
  build: {
    outDir: resolve(repoRoot, "_build/web"),
    emptyOutDir: true,
    target: "es2023",
    sourcemap: false,
    reportCompressedSize: true,
  },
  // Module workers (viewport/silhouette.worker.ts): they share chunks with the window's bundle instead of carrying a copy.
  worker: { format: "es" },
  server: {
    host: "127.0.0.1",
    port: ports["web-dev"],
    strictPort: true,
    headers: { ...isolationHeaders },
    fs: { allow: [repoRoot] },
  },
});
