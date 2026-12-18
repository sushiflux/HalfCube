// Serves the built demo (_build/demo) on this computer, with the headers and the packed files a real server should send: `npm run serve:demo`, then open the
// printed address. Also used by the browser tests. HALFCUBE_DEMO_PORT sets the port; without it the system gives a free one.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { CONTENT_TYPES, demoHeaders } from "./headers.ts";

export const demoFolder = resolve(import.meta.dirname, "..", "..", "_build", "demo");

const PACKED = [
  { encoding: "br", suffix: ".br" },
  { encoding: "gzip", suffix: ".gz" },
] as const;

export async function serveDemo(from: string = demoFolder, port = 0): Promise<{ url: string; server: Server }> {
  const folder = resolve(from);
  const server = createServer((req, res) => {
    let path: string;
    try {
      path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    } catch {
      path = "";
    }
    const file = resolve(join(folder, path.endsWith("/") ? `${path}index.html` : path));
    const type = CONTENT_TYPES[extname(file)];
    if (!file.startsWith(folder + sep) || !type || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404, { ...demoHeaders, "Content-Type": "text/plain" }).end("Not found");
      return;
    }
    const accepted = String(req.headers["accept-encoding"] ?? "");
    const packed = PACKED.find((p) => accepted.includes(p.encoding) && existsSync(file + p.suffix));
    res.writeHead(200, {
      ...demoHeaders,
      "Content-Type": type,
      Vary: "Accept-Encoding",
      // Files with a checksum in their name never change.
      "Cache-Control": /[/\\](?:assets|engine)[/\\]/.test(file) ? "public, max-age=31536000, immutable" : "no-cache",
      ...(packed ? { "Content-Encoding": packed.encoding } : {}),
    });
    if (req.method === "HEAD") res.end();
    else createReadStream(packed ? file + packed.suffix : file).pipe(res);
  });
  await new Promise<void>((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, server };
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!existsSync(join(demoFolder, "index.html"))) throw new Error("_build/demo is missing; run `npm run build:demo` first.");
  const { url } = await serveDemo(demoFolder, Number(process.env.HALFCUBE_DEMO_PORT ?? 0));
  console.log(`Demo: ${url}`);
}
