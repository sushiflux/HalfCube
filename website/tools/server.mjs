// A plain file server for the checks: the built website with the headers of its _headers file, only for this computer. Files that lie next to a packed copy
// (.br, .gz: the browser demo) are sent packed, with the type of the original file, the way a real server should.
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { gzipSync } from "node:zlib";
import { CONTENT_TYPES } from "../../config/demo/headers.ts";
import { readRules, ruleRegex } from "../lib/hosting.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".webm": "video/webm", ...CONTENT_TYPES };
const PACKED_COPIES = [
  { encoding: "br", suffix: ".br" },
  { encoding: "gzip", suffix: ".gz" },
];
const PACKED = new Set([".html", ".css", ".js", ".json", ".svg", ".txt", ".xml"]);

/** Reads a _headers file: [{ match, headers }]. */
export const readHeaders = (text) => readRules(text).map((r) => ({ match: ruleRegex(r.path), headers: r.headers }));

/** A plain file server for a folder, with the headers of its _headers file. Resolves to { address, close }. */
export function serve(folder) {
  const rules = readHeaders(readFileSync(join(folder, "_headers"), "utf8"));
  const packed = new Map();
  const server = createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    for (const r of rules) if (r.match.test(path)) for (const [k, v] of Object.entries(r.headers)) response.setHeader(k, v);
    response.removeHeader("Strict-Transport-Security"); // the test runs without https
    let file = resolve(folder, `.${path}`);
    if (file.startsWith(resolve(folder) + sep) || file === resolve(folder)) if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    const found = file.startsWith(resolve(folder) + sep) && existsSync(file);
    if (!found) file = join(folder, "404.html");
    const type = extname(file);
    response.statusCode = found ? 200 : 404;
    response.setHeader("Content-Type", TYPES[type] ?? "application/octet-stream");
    const accepted = String(request.headers["accept-encoding"] ?? "");
    const copy = PACKED_COPIES.find((p) => accepted.includes(p.encoding) && existsSync(file + p.suffix));
    if (copy) {
      response.setHeader("Content-Encoding", copy.encoding);
      response.setHeader("Vary", "Accept-Encoding");
      response.setHeader("Content-Length", statSync(file + copy.suffix).size);
      if (request.method === "HEAD") response.end();
      else createReadStream(file + copy.suffix).pipe(response);
    } else if (PACKED.has(type)) {
      if (!packed.has(file)) packed.set(file, gzipSync(readFileSync(file)));
      response.setHeader("Content-Encoding", "gzip");
      response.setHeader("Content-Length", packed.get(file).length);
      response.end(packed.get(file));
    } else {
      response.setHeader("Content-Length", statSync(file).size);
      createReadStream(file).pipe(response);
    }
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => done({ address: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }));
  });
}
