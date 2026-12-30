// The response headers of the browser demo: the program's own policy (config/security.ts) with one addition, the permission to compile WebAssembly.
// 'wasm-unsafe-eval' does not allow code from strings. The server has to send them with every file of the demo, the worker script included.
import { contentSecurityPolicy, responseHeaders } from "../security.ts";

export const demoContentSecurityPolicy = contentSecurityPolicy.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'");

export const demoHeaders = { ...responseHeaders, "Content-Security-Policy": demoContentSecurityPolicy } as const;

/** The same policy for the page itself, in case the server sends none; a page cannot set frame-ancestors. */
export const demoMetaPolicy = demoContentSecurityPolicy.replace(" frame-ancestors 'none';", "");

/** What the server has to call the file types of the demo; a browser refuses a script with another type. */
export const CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};
