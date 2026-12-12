// The security policy of the built program (config/security.ts) allows Web Workers only from the bundle's own scripts (worker-src
// 'self', roadmap 1.4: the silhouette worker, app/src/viewport/silhouette-jobs.ts). In the real program over app://: the bundle's
// worker starts and answers, a worker from a blob: or data: address does not, and the worker script itself carries the policy.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { launchElectron } from "../support/electron-app.ts";
import { webDir } from "../support/paths.ts";

/**
 * File name of the built silhouette worker (Vite adds a content hash), from the bundle the program of this run loads (_build/e2e/web), not
 * from the development build in _build/web, whose hash differs as soon as the worker changed since that build.
 */
function silhouetteWorkerFile(): string {
  const file = readdirSync(join(webDir, "assets")).find((name) => /^silhouette\.worker-[\w-]+\.js$/.test(name));
  if (!file) throw new Error(`The built silhouette worker is missing from ${join(webDir, "assets")} (tests/e2e/support/prepare.ts builds it).`);
  return file;
}

test("workers run only from the bundle's own scripts: blob: and data: workers are refused", async () => {
  test.setTimeout(120_000);
  const workerFile = silhouetteWorkerFile();
  const program = await launchElectron({ language: "en", colorMode: "light" });
  try {
    expect(new URL(program.page.url()).protocol).toBe("app:");
    const result = await program.page.evaluate(async (file) => {
      const violations: string[] = [];
      document.addEventListener("securitypolicyviolation", (e) => violations.push(`${e.effectiveDirective} ${e.blockedURI}`));
      /** Starts a worker and says what happened: it answered, it failed, the constructor threw, or nothing within 3 s. */
      const attempt = (make: () => Worker, message: unknown): Promise<string> =>
        new Promise((resolve) => {
          let worker: Worker;
          try {
            worker = make();
          } catch (e) {
            resolve(`threw ${(e as Error).name}`);
            return;
          }
          const timer = setTimeout(() => {
            worker.terminate();
            resolve("silent");
          }, 3000);
          worker.onmessage = (e: MessageEvent) => {
            clearTimeout(timer);
            worker.terminate();
            resolve(`ran ${typeof e.data === "object" && e.data !== null ? Object.keys(e.data as object).sort().join(",") : String(e.data)}`);
          };
          worker.onerror = (e) => {
            e.preventDefault();
            clearTimeout(timer);
            worker.terminate();
            resolve("error");
          };
          worker.postMessage(message);
        });
      const code = "self.onmessage = () => self.postMessage('escaped');";
      const blobUrl = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      // One triangle: the bundle's worker answers with { id, candidates }.
      const triangle = { id: 1, mesh: { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), indices: new Uint32Array([0, 1, 2]), faceIds: new Uint32Array([0]) } };
      const own = await attempt(() => new Worker(new URL(`assets/${file}`, location.href), { type: "module" }), triangle);
      const blobClassic = await attempt(() => new Worker(blobUrl), null);
      const blobModule = await attempt(() => new Worker(blobUrl, { type: "module" }), null);
      const data = await attempt(() => new Worker(`data:text/javascript,${encodeURIComponent(code)}`), null);
      const shared = await attempt(() => {
        const s = new SharedWorker(blobUrl);
        // Shape a SharedWorker like a Worker for attempt(): its port carries the messages, errors come on the worker itself.
        return Object.assign(s.port, { terminate: () => s.port.close(), set onerror(f: ((e: Event) => void) | null) { s.onerror = f as never; } }) as unknown as Worker;
      }, null);
      const header = (await fetch(new URL(`assets/${file}`, location.href))).headers.get("content-security-policy");
      let evalBlocked = false;
      try {
        // eslint-disable-next-line no-eval
        (0, eval)("1");
      } catch {
        evalBlocked = true;
      }
      await new Promise((r) => setTimeout(r, 100));
      return { own, blobClassic, blobModule, data, shared, header, evalBlocked, violations };
    }, workerFile);
    expect(result.own).toBe("ran candidates,id");
    for (const outcome of [result.blobClassic, result.blobModule, result.data, result.shared]) expect(outcome).not.toMatch(/^ran/);
    expect(result.violations.filter((v) => v.startsWith("worker-src")).length).toBeGreaterThanOrEqual(2);
    expect(result.header).toContain("worker-src 'self'");
    expect(result.header).toContain("script-src 'self'");
    expect(result.evalBlocked).toBe(true);
  } finally {
    await program.close();
  }
});
