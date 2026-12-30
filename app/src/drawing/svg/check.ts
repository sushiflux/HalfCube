// What an SVG file of a sheet may consist of, and the check of it. The desktop program runs it on bytes the page hands over before it writes or prints them, so it
// is a list of what is allowed, not of what is forbidden: the elements write.ts makes, with their attributes and values, and nothing else. A script, an event
// attribute, a style, a link, an entity, a comment or any text between the elements makes the whole file refused.
// Pure; used by the page and by the main process.

/** The largest SVG file the program writes (96 MiB, as for a picture). */
export const MAX_SVG_BYTES = 96 * 1024 * 1024;

export const svgHead = (width: string, height: string): string =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="0 0 ${width} ${height}">`;

export const SVG_GROUP = '<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">';
export const SVG_TAIL = "</g>\n</svg>\n";

/** A number as num() writes it: no exponent, at most five decimals. */
const N = "-?\\d{1,7}(?:\\.\\d{1,5})?";
/** Path data holds command letters, numbers and spaces only. */
const D = "[MLCQZ0-9 .\\-]*";

const HEAD = new RegExp(`^<\\?xml version="1\\.0" encoding="UTF-8"\\?>\\n<svg xmlns="http://www\\.w3\\.org/2000/svg" width="(${N})mm" height="(${N})mm" viewBox="0 0 \\1 \\2">\\n`);
const RECT = new RegExp(`^<rect width="(${N})" height="(${N})" fill="#fff"/>$`);
const FILL = new RegExp(`^<path fill="#000" stroke="none" d="${D}"/>$`);
const STROKE = new RegExp(`^<path stroke-width="${N}"(?: stroke-linecap="butt")?(?: stroke-linejoin="miter")?(?: stroke-dasharray="${N}(?: ${N})*")? d="${D}"/>$`);
const IMAGE = new RegExp(`^<image x="${N}" y="${N}" width="${N}" height="${N}" preserveAspectRatio="none" href="data:image/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}"/>$`);

/** The paper may be this large at most, in mm. */
const MAX_PAPER_MM = 5000;

const NEWLINE = 0x0a;
const CLOSE = 0x3e;

/** The paper of a sound file in mm. Throws a TypeError that says what is wrong. */
export function checkSheetSvg(bytes: Uint8Array): { readonly width: number; readonly height: number } {
  const refuse = (why: string): never => {
    throw new TypeError(`svg: ${why}.`);
  };
  if (bytes.byteLength > MAX_SVG_BYTES) refuse(`more than ${MAX_SVG_BYTES} bytes`);
  // Printable ASCII and line ends only, so what is looked at here is what any reader of the file sees.
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    if (b !== NEWLINE && (b < 0x20 || b > 0x7e)) refuse("a byte that is no plain text");
  }
  const decoder = new TextDecoder("latin1");
  const text = (from: number, to: number): string => decoder.decode(bytes.subarray(from, to));
  const head = HEAD.exec(text(0, 400));
  if (!head) return refuse("it does not start like the SVG file of a sheet");
  const width = Number(head[1]);
  const height = Number(head[2]);
  if (!(width > 0 && width <= MAX_PAPER_MM && height > 0 && height <= MAX_PAPER_MM)) refuse(`the paper is ${width} x ${height} mm`);

  let at = head[0].length;
  /** The next element with the line end behind it. No allowed element holds a ">" inside. */
  const next = (): string => {
    const close = bytes.indexOf(CLOSE, at);
    if (close < 0 || bytes[close + 1] !== NEWLINE) refuse("an element is not on a line of its own");
    const element = text(at, close + 1);
    at = close + 2;
    return element;
  };
  const rect = RECT.exec(next());
  if (!rect || rect[1] !== head[1] || rect[2] !== head[2]) refuse("the paper is missing");
  if (next() !== SVG_GROUP) refuse("the group of the lines is missing");
  for (;;) {
    const element = next();
    if (element === "</g>") break;
    if (!FILL.test(element) && !STROKE.test(element) && !IMAGE.test(element)) refuse(`an element that is not allowed: ${element.slice(0, 80)}`);
  }
  if (next() !== "</svg>" || at !== bytes.length) refuse("it does not end after the closing tag");
  return { width, height };
}
