// The clips inside the text of the HTML manual.
//
// In the Markdown a clip is a marker on a line of its own, a blank line before and after, normally right under the heading of the tool's section:
//
//   ## 4.6 Line
//
//   <!--clip:line-->
//
// The marker is an HTML comment, so the PDF (which prints the same Markdown) shows nothing: it keeps its still pictures. The HTML build turns
// the marker into a figure with the recording docs/handbuch/<lang>/clips/<id>.webm (see README.md, "Clips in the text"). A marker without
// its file stops the build.
import { escapeHtml } from "../docs-pdf/render.mjs";

/** A clip marker as it stands in the Markdown (one per line). */
export const CLIP_MARKER_LINE = /^<!--clip:([A-Za-z0-9][A-Za-z0-9-]*)-->[ \t]*$/;
/** Any use of the marker word, so that a marker that is not alone on its line is found and refused. */
const CLIP_MARKER_ANY = /<!--\s*clip:/;
/** The marker in the HTML the renderer made of the Markdown. */
const CLIP_MARKER_HTML = /<!--clip:([A-Za-z0-9][A-Za-z0-9-]*)-->\n?/g;

/** The clips of sketch tools; every other clip shows a body tool. A sketch section (chapters 4 to 8) uses the first group, chapter 9 the second. */
export const SKETCH_CLIPS = ["line", "rectangle", "circle", "arc3p", "dimension", "offset", "trim", "sketch-fillet", "patternRect", "sketch-mirror"];
export const BODY_CLIPS = ["extrude", "revolve", "hole", "pattern", "mirror", "fillet", "chamfer", "shell"];

/** The name of what a clip shows, per language (for the caption and the label of the video). */
export const CLIP_TITLES = {
  line: { de: "Linie zeichnen", en: "Drawing a line" },
  rectangle: { de: "Rechteck zeichnen", en: "Drawing a rectangle" },
  circle: { de: "Kreis zeichnen", en: "Drawing a circle" },
  arc3p: { de: "Bogen über drei Punkte zeichnen", en: "Drawing an arc through three points" },
  dimension: { de: "Skizze bemaßen", en: "Dimensioning a sketch" },
  offset: { de: "Versatz in der Skizze", en: "Offset in a sketch" },
  trim: { de: "Skizze stutzen", en: "Trimming a sketch" },
  "sketch-fillet": { de: "Ecke der Skizze abrunden", en: "Rounding a corner of a sketch" },
  patternRect: { de: "Rechteckige Anordnung in der Skizze", en: "Rectangular pattern in a sketch" },
  "sketch-mirror": { de: "In der Skizze spiegeln", en: "Mirroring in a sketch" },
  extrude: { de: "Extrudieren", en: "Extruding" },
  revolve: { de: "Drehen", en: "Revolving" },
  hole: { de: "Bohrung anlegen", en: "Making a hole" },
  pattern: { de: "Muster anlegen", en: "Making a pattern" },
  mirror: { de: "Körper spiegeln", en: "Mirroring a body" },
  fillet: { de: "Kanten abrunden", en: "Rounding edges" },
  chamfer: { de: "Kanten fasen", en: "Chamfering edges" },
  shell: { de: "Körper aushöhlen (Schale)", en: "Hollowing a body (shell)" },
};

/** The fixed words of the figure, per language. */
const WORDS = {
  de: { caption: "Kurzer Clip", label: "Clip ohne Ton", play: "Clip abspielen", pause: "Clip anhalten" },
  en: { caption: "Short clip", label: "clip without sound", play: "Play clip", pause: "Pause clip" },
};

/**
 * The markers of a Markdown text, outside code blocks, in document order: [{ id, line, chapter }]. `chapter` is the number of the chapter
 * the marker stands in (0 before the first one). Throws for a marker that does not stand alone on its line.
 */
export function findClipMarkers(markdown) {
  const markers = [];
  let chapter = 0;
  let fence = null;
  markdown.replace(/\r\n/g, "\n").split("\n").forEach((text, index) => {
    const opening = /^\s{0,3}(```|~~~)/.exec(text);
    if (opening) {
      if (fence === null) fence = opening[1];
      else if (opening[1] === fence) fence = null;
      return;
    }
    if (fence !== null) return;
    const heading = /^#{1,6}\s+(\d+)(?:\.\d+)*\s/.exec(text);
    if (heading) chapter = Number(heading[1]);
    const marker = CLIP_MARKER_LINE.exec(text);
    if (marker) markers.push({ id: marker[1], line: index + 1, chapter });
    else if (CLIP_MARKER_ANY.test(text)) throw new Error(`Zeile ${index + 1}: Die Clip-Marke muss allein in ihrer Zeile stehen, genau als <!--clip:kennung-->.`);
  });
  return markers;
}

/** The figure for one clip. `entry` (from clips.json) only supplies the picture size; the shape is always 16:9. */
export function clipFigure({ id, lang, entry }) {
  const titles = CLIP_TITLES[id];
  const name = titles ? titles[lang] : id;
  const w = WORDS[lang];
  const width = entry?.width ?? 640;
  const height = entry?.height ?? 360;
  // preload="none" and controls: without the script (manual.js) the clip is a plain video the reader starts by hand; the script takes the
  // controls away, loads the clip when it comes near, plays it only while it is in view, and adds its own button.
  return `<figure class="clip" data-clip="${escapeHtml(id)}" data-state="paused" data-label-play="${escapeHtml(w.play)}" data-label-pause="${escapeHtml(w.pause)}">` +
    `<div class="clip-frame"><video class="clip-video" src="clips/${escapeHtml(id)}.webm" width="${width}" height="${height}" muted loop playsinline preload="none" controls aria-label="${escapeHtml(`${name} (${w.label})`)}"></video>` +
    `<button type="button" class="clip-toggle" hidden aria-label="${escapeHtml(w.play)}"></button></div>` +
    `<figcaption class="clip-caption"><span class="clip-kind">${escapeHtml(w.caption)}:</span> ${escapeHtml(name)}</figcaption></figure>\n`;
}

/**
 * Replaces every marker of the rendered HTML with its figure.
 * @param {string} html
 * @param {{ lang: string, available: Map<string, object> }} options  `available`: clip id -> its entry in clips.json (or {}), for every clip that has a file
 * @returns {{ html: string, used: string[] }}
 */
export function applyClips(html, { lang, available }) {
  const used = [];
  const out = html.replace(CLIP_MARKER_HTML, (_all, id) => {
    if (!available.has(id)) throw new Error(`Clip-Marke <!--clip:${id}--> ohne Datei: docs/handbuch/${lang}/clips/${id}.webm fehlt.`);
    used.push(id);
    return clipFigure({ id, lang, entry: available.get(id) });
  });
  return { html: out, used };
}
