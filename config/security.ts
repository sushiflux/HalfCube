// Security headers shared by the Electron app:// handler and the Vite dev server.

/**
 * Same-origin isolation (COOP, COEP, CORP) as hardening of the window's own origin: other origins cannot embed its
 * resources or share its browsing context group. Nothing in the program depends on it.
 */
export const isolationHeaders = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
  "Cross-Origin-Resource-Policy": "same-origin",
} as const;

/**
 * Strict policy for built bundles: own origin only, no WebAssembly, no inline scripts or styles. Workers only from the bundle's own
 * scripts (the 3D view finds the outlines of large bodies in one, viewport/silhouette-jobs.ts); never from blob: or data: URLs.
 */
export const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "worker-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join("; ");

export const responseHeaders = {
  ...isolationHeaders,
  "Content-Security-Policy": contentSecurityPolicy,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), bluetooth=()",
} as const;

/**
 * The headers of the manual files (served under /handbuch/ of the same origin, desktop/src/manual-serve.ts): the same policy as the program's own
 * pages, except that the window itself may show the manual in a frame (frame-ancestors 'self' instead of 'none'). Nothing else is loosened; the
 * manual's own pages carry a stricter policy of their own (scripts/docs-html/page.mjs).
 */
export const manualResponseHeaders = {
  ...responseHeaders,
  "Content-Security-Policy": contentSecurityPolicy.replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
} as const;
