// The page around the manual text: the HTML skeleton, the stylesheet and the small script of the offline HTML manual.
// The text itself (headings, figures, tables, callouts) comes from renderBody of scripts/docs-pdf/render.mjs, so the PDF and the HTML
// manual are made from the same Markdown by the same renderer.
import { escapeHtml } from "../docs-pdf/render.mjs";

/** Fixed words of the page, per language. */
const WORDS = {
  de: { document: "Handbuch", contents: "Inhalt", skip: "Zum Inhalt springen", version: "Version", chapters: "Kapitel", search: "Im Inhalt suchen", none: "Nichts gefunden" },
  en: { document: "Handbook", contents: "Contents", skip: "Skip to content", version: "Version", chapters: "Chapters", search: "Search the contents", none: "Nothing found" },
};

/**
 * The Content-Security-Policy of the page. Nothing may load from anywhere but the manual's own folder: the policy makes
 * "no network request" a property the browser enforces, not only a promise of the build. External links are plain navigation.
 */
export const CONTENT_SECURITY_POLICY =
  "default-src 'none'; img-src 'self'; media-src 'self'; font-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'";

/** The colours of the dark reading mode (the light ones come from theme.json). */
const DARK = {
  bg: "#0d1722", ink: "#dbe6ee", ink2: "#b9c9d6", muted: "#8ea1b1", line: "#26394b", soft: "#111f2d", navy: "#e9f2f9", blue: "#63b3ea",
  cyan: "#4cd1e0", teal: "#47c3cf", accentSoft: "#14283a", codeBg: "#070f17", codeText: "#e6edf3",
  note: "#63b3ea", noteSoft: "#122638", tip: "#3fc59b", tipSoft: "#102b25", warn: "#ff7b7b", warnSoft: "#33191b",
  open: "#f0a542", openSoft: "#332412", decision: "#b49bf2", decisionSoft: "#221b3a",
};

const variables = (c) => `
  --bg: ${c.bg}; --ink: ${c.ink}; --ink-2: ${c.ink2}; --muted: ${c.muted}; --line: ${c.line}; --soft: ${c.soft};
  --navy: ${c.navy}; --blue: ${c.blue}; --cyan: ${c.cyan}; --teal: ${c.teal}; --accent-soft: ${c.accentSoft};
  --code-bg: ${c.codeBg}; --code-text: ${c.codeText};
  --note: ${c.note}; --note-soft: ${c.noteSoft}; --tip: ${c.tip}; --tip-soft: ${c.tipSoft};
  --warn: ${c.warn}; --warn-soft: ${c.warnSoft}; --open: ${c.open}; --open-soft: ${c.openSoft};
  --decision: ${c.decision}; --decision-soft: ${c.decisionSoft};`;

/** The stylesheet (manual.css). Light by default, dark by the system setting, or forced with data-theme on <html> (see manual.js). */
export function manualCss(theme) {
  const light = { ...theme.colors, bg: "#ffffff", ink2: theme.colors.ink2, codeBg: theme.colors.codeBg, codeText: theme.colors.codeText };
  const fontFaces = [theme.fonts.sans, theme.fonts.mono]
    .flatMap(({ family, files }) =>
      Object.entries(files).map(
        ([weight, file]) =>
          `@font-face { font-family: '${family}'; src: url("fonts/${file.replace(/^.*\//, "")}") format('woff2'); font-weight: ${weight}; font-style: normal; font-display: swap; }`,
      ),
    )
    .join("\n");
  return `${fontFaces}
:root {${variables(light)}
  --sans: '${theme.fonts.sans.family}', 'Segoe UI', system-ui, sans-serif;
  --mono: '${theme.fonts.mono.family}', 'Cascadia Mono', Consolas, monospace;
  --side: 19rem;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) {${variables(DARK)}
  color-scheme: dark; } }
:root[data-theme="dark"] {${variables(DARK)}
  color-scheme: dark;
}
* { box-sizing: border-box; }
/* No smooth scrolling: a link into a manual of half a million pixels must land at once, not travel there. */
html { scroll-padding-top: 1rem; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 16px/1.65 var(--sans); font-feature-settings: "ss01"; overflow-wrap: break-word; }
strong, b { font-weight: 650; }
a { color: var(--blue); text-decoration: none; }
a:hover { text-decoration: underline; }
a:focus-visible, summary:focus-visible { outline: 2px solid var(--cyan); outline-offset: 2px; border-radius: 3px; }
.skip { position: absolute; left: -999px; top: 0; background: var(--bg); color: var(--ink); padding: .5rem 1rem; z-index: 10; }
.skip:focus { left: 0; }
.layout { display: grid; grid-template-columns: var(--side) minmax(0, 1fr); min-height: 100vh; }

/* ---------- Side navigation ---------- */
.side { position: sticky; top: 0; height: 100vh; overflow-y: auto; padding: 1.4rem 1rem 2rem 1.2rem; border-right: 1px solid var(--line); background: var(--soft); font-size: .86rem; line-height: 1.4; }
.brand { margin: 0 0 .15rem; line-height: 1; }
.brand .wm-dark { display: none; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .brand .wm-light { display: none; } :root:not([data-theme="light"]) .brand .wm-dark { display: block; } }
:root[data-theme="dark"] .brand .wm-light { display: none; }
:root[data-theme="dark"] .brand .wm-dark { display: block; }
.brand img { height: 1.7rem; width: auto; display: block; }
.doc-title { margin: .5rem 0 0; font-weight: 650; color: var(--navy); font-size: 1rem; }
.doc-version { margin: .1rem 0 1.1rem; color: var(--muted); font-size: .78rem; }
.toc-chapter { margin: 0; border-top: 1px solid var(--line); }
.toc-chapter > summary { cursor: pointer; list-style: none; padding: .5rem .2rem; font-weight: 650; color: var(--ink); display: flex; gap: .55rem; align-items: baseline; }
.toc-chapter > summary::-webkit-details-marker { display: none; }
.toc-chapter > summary::before { content: ""; flex: none; width: .45rem; height: .45rem; border-right: 2px solid var(--muted); border-bottom: 2px solid var(--muted); transform: rotate(-45deg); transition: transform .12s; align-self: center; margin-right: .1rem; }
.toc-chapter[open] > summary::before { transform: rotate(45deg); }
.toc-no { min-width: 1.4rem; color: var(--blue); font-variant-numeric: tabular-nums; font-weight: 700; }
.toc-chapter ol { list-style: none; margin: 0 0 .5rem; padding: 0; }
.toc-chapter li a { display: flex; gap: .5rem; align-items: baseline; padding: .18rem .3rem .18rem 1.6rem; color: var(--ink-2); border-radius: 4px; }
.toc-chapter li a .toc-no { min-width: 2.3rem; color: var(--teal); font-weight: 600; font-size: .82rem; }
.toc-chapter li a:hover { background: var(--accent-soft); text-decoration: none; }
.toc-chapter li a[aria-current="true"], .toc-chapter > summary a[aria-current="true"] { color: var(--navy); background: var(--accent-soft); font-weight: 650; }
.toc-chapter > summary a { color: inherit; display: flex; gap: .55rem; align-items: baseline; }
.toc-chapter > summary a:hover { text-decoration: none; }

/* ---------- Content ---------- */
.content { max-width: 52rem; width: 100%; padding: 2.2rem 2.4rem 5rem; justify-self: center; }
.content h1.chapter { margin: 3.6rem 0 1.6rem; padding-bottom: .9rem; position: relative; scroll-margin-top: 1rem; }
.content h1.chapter:first-child { margin-top: 0; }
.content h1.chapter::after { content: ""; position: absolute; left: 0; bottom: 0; width: 100%; height: 2px; background: linear-gradient(90deg, var(--blue), var(--cyan) 55%, transparent); }
.content .chapter-no { display: block; font-size: 2.6rem; line-height: 1; font-weight: 700; letter-spacing: -.03em; color: var(--blue); margin-bottom: .1rem; }
.content .chapter-no::after { content: "."; color: var(--cyan); }
.content .chapter-title { display: block; font-size: 1.9rem; line-height: 1.2; font-weight: 700; letter-spacing: -.02em; color: var(--navy); }
.content h2 { font-size: 1.4rem; font-weight: 650; margin: 2.8rem 0 .7rem; color: var(--navy); line-height: 1.3; }
.content h3 { font-size: 1.12rem; font-weight: 650; margin: 1.9rem 0 .4rem; color: var(--ink-2); line-height: 1.35; }
.content h4 { font-size: 1rem; font-weight: 650; margin: 1.4rem 0 .3rem; color: var(--ink-2); }
.content h2 .section-no, .content h3 .section-no { color: var(--teal); margin-right: .45rem; }
.content :is(h1, h2, h3, h4):target { animation: flash 1.6s ease-out; }
@keyframes flash { from { background: var(--accent-soft); box-shadow: 0 0 0 .4rem var(--accent-soft); } to { background: transparent; box-shadow: 0 0 0 .4rem transparent; } }
@media (prefers-reduced-motion: reduce) { .content :is(h1, h2, h3, h4):target { animation: none; } }
.content p { margin: 0 0 1rem; }
.content ul, .content ol { margin: 0 0 1.1rem; padding-left: 1.5rem; }
.content li { margin: .3rem 0; }
.content li::marker { color: var(--teal); font-weight: 700; }
.content hr { border: 0; border-top: 1px solid var(--line); margin: 1.8rem 0; }
.content code { font-family: var(--mono); font-size: .86em; background: var(--accent-soft); color: var(--navy); border-radius: 4px; padding: .08em .35em; overflow-wrap: anywhere; }
.content pre { font-family: var(--mono); background: var(--code-bg); color: var(--code-text); border-radius: 8px; padding: .9rem 1.1rem; font-size: .84rem; line-height: 1.5; overflow-x: auto; border-left: 3px solid var(--cyan); }
.content pre code { background: none; color: inherit; padding: 0; font-size: inherit; overflow-wrap: normal; }
.table-wrap { overflow-x: auto; margin: .4rem 0 1.3rem; border: 1px solid var(--line); border-radius: 8px; }
.content table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: .9rem; line-height: 1.45; }
.content th { text-align: left; font-weight: 650; color: #fff; background: linear-gradient(90deg, #16476e, #1f75ae); padding: .55rem .8rem; white-space: nowrap; }
.content td { border-top: 1px solid var(--line); padding: .5rem .8rem; vertical-align: top; }
.content tbody tr:nth-child(even) td { background: var(--soft); }
.content blockquote { margin: 1.2rem 0 1.4rem; padding: .85rem 1.1rem; border-left: 3px solid var(--blue); background: var(--soft); color: var(--ink-2); border-radius: 0 8px 8px 0; }
.content blockquote > :last-child { margin-bottom: 0; }
.callout-head { display: flex; align-items: center; gap: .5rem; margin-bottom: .35rem; font-size: .74rem; font-weight: 750; text-transform: uppercase; letter-spacing: .14em; }
.callout-icon { width: 1rem; height: 1rem; flex: none; }
.content blockquote.note { background: var(--note-soft); border-color: var(--note); } .content blockquote.note .callout-head { color: var(--note); }
.content blockquote.tip { background: var(--tip-soft); border-color: var(--tip); } .content blockquote.tip .callout-head { color: var(--tip); }
.content blockquote.warn { background: var(--warn-soft); border-color: var(--warn); } .content blockquote.warn .callout-head { color: var(--warn); }
.content blockquote.open { background: var(--open-soft); border-color: var(--open); } .content blockquote.open .callout-head { color: var(--open); }
.content blockquote.decision { background: var(--decision-soft); border-color: var(--decision); } .content blockquote.decision .callout-head { color: var(--decision); }
.content .figure { margin: 1.4rem 0 1.8rem; text-align: center; }
.content .figure img { display: inline-block; max-width: 100%; height: auto; border-radius: 8px; border: 1px solid var(--line); box-shadow: 0 4px 18px rgba(15, 29, 42, .12); background: #fff; }
.content .figure figcaption { margin-top: .55rem; font-size: .86rem; line-height: 1.4; color: var(--ink-2); }
.content .figure .fig-no { font-weight: 650; color: var(--navy); }
/* Clips (clip-figures.mjs): the room is reserved at 16:9 before the file loads, so nothing moves when it arrives. */
.content .clip { margin: 1.4rem auto 1.8rem; max-width: 40rem; }
.clip-frame { position: relative; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 8px; border: 1px solid var(--line); background: var(--soft); box-shadow: 0 4px 18px rgba(15, 29, 42, .12); }
.clip-video { display: block; width: 100%; height: 100%; object-fit: contain; background: #fff; }
.clip-toggle { position: absolute; left: .6rem; bottom: .6rem; width: 2.1rem; height: 2.1rem; padding: 0; border: 2px solid #fff; border-radius: 50%; background: rgba(15, 29, 42, .82); color: #fff; cursor: pointer; opacity: .85; transition: opacity .15s; }
.clip-toggle[hidden] { display: none; }
.clip-toggle:hover, .clip-toggle:focus-visible { opacity: 1; }
.clip-toggle::before { content: ""; position: absolute; left: 50%; top: 50%; }
/* The play triangle by default (the clip waits to come into view), the pause bars while it runs. */
.clip-toggle::before { margin: -.5rem 0 0 -.3rem; border-style: solid; border-width: .5rem 0 .5rem .85rem; border-color: transparent transparent transparent currentColor; }
.clip[data-state="playing"] .clip-toggle::before { width: .8rem; height: .85rem; margin: -.425rem 0 0 -.4rem; border-width: 0 .26rem; border-style: solid; border-color: currentColor; box-sizing: border-box; border-top: 0; border-bottom: 0; }
/* A clip that stands because the reader (or the system's wish for less motion) says so gets the large play sign in the middle. */
.clip[data-state="paused"] .clip-toggle { left: 50%; top: 50%; bottom: auto; width: 3.6rem; height: 3.6rem; margin: -1.8rem 0 0 -1.8rem; opacity: .92; }
.clip[data-state="paused"] .clip-toggle::before { margin: -.8rem 0 0 -.45rem; border-width: .8rem 0 .8rem 1.35rem; }
.clip[data-failed] .clip-toggle { display: none; }
.clip-caption { margin-top: .55rem; font-size: .86rem; line-height: 1.4; color: var(--ink-2); text-align: center; }
.clip-kind { font-weight: 650; color: var(--navy); }
.page-end { margin-top: 4rem; padding-top: 1rem; border-top: 1px solid var(--line); color: var(--muted); font-size: .82rem; display: flex; gap: 1rem; justify-content: space-between; flex-wrap: wrap; }
.page-end .heart { color: var(--cyan); }

@media (max-width: 56rem) {
  .layout { display: block; }
  .side { position: static; height: auto; border-right: 0; border-bottom: 1px solid var(--line); }
  .content { padding: 1.4rem 1.1rem 4rem; }
}

/* ---------- Shown inside the program (address ends in ?embed=1): a narrow panel, the contents only on request (the program sets data-toc) ---------- */
.toc-filter, .toc-none { display: none; }
:root[data-embed] .layout { display: block; }
:root[data-embed] .side { display: none; position: static; height: auto; max-height: 55vh; border-right: 0; border-bottom: 1px solid var(--line); padding: .9rem .9rem 1rem; }
:root[data-embed][data-toc] .side { display: block; }
:root[data-embed] .side .brand, :root[data-embed] .side .doc-title, :root[data-embed] .side .doc-version { display: none; }
:root[data-embed] .toc-filter { display: block; width: 100%; margin: 0 0 .7rem; padding: .5rem .65rem; border: 1px solid var(--line); border-radius: 4px; background: var(--bg); color: var(--ink); font: inherit; font-size: .9rem; }
:root[data-embed] .toc-filter::placeholder { color: var(--muted); opacity: 1; }
:root[data-embed] .toc-filter:focus-visible { outline: 2px solid var(--cyan); outline-offset: 1px; }
:root[data-embed] .toc-none { margin: .4rem .2rem; color: var(--muted); }
:root[data-embed] .toc-none[data-shown] { display: block; }
:root[data-embed] .content { max-width: none; padding: 1.2rem 1.1rem 3rem; }
:root[data-embed] .content .chapter-no { font-size: 1.9rem; }
:root[data-embed] .content .chapter-title { font-size: 1.45rem; }
:root[data-embed] .content h2 { font-size: 1.22rem; margin-top: 2rem; }
:root[data-embed] .page-end { display: none; }
/* Inside the program the page's scrollbar overlays the content and takes no room: the native one is hidden, a slim thumb (manual.js) shows while scrolling and near the right edge. */
:root[data-embed] { scrollbar-width: none; }
:root[data-embed]::-webkit-scrollbar { display: none; }
:root[data-embed] .side { scrollbar-width: thin; scrollbar-color: var(--muted) transparent; }
.ovs { position: fixed; top: 0; right: 0; bottom: 0; width: 14px; z-index: 50; opacity: 0; transition: opacity .2s; pointer-events: none; }
.ovs[data-on] { opacity: 1; pointer-events: auto; }
.ovs-thumb { position: absolute; right: 3px; width: 6px; border-radius: 3px; background: var(--muted); cursor: default; touch-action: none; }
.ovs:hover .ovs-thumb, .ovs[data-drag] .ovs-thumb { width: 8px; right: 2px; }
@media (prefers-reduced-motion: reduce) { .ovs { transition: none; } }
@media print { .side { display: none; } .layout { display: block; } .content { max-width: none; } .clip { display: none; } }
`;
}

/** The script (manual.js): the forced theme from the address (?theme=light or ?theme=dark) and the open chapter of the side navigation. */
export const MANUAL_JS = `(function () {
  var theme = new URLSearchParams(location.search).get('theme');
  if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme;
  if (new URLSearchParams(location.search).get('embed') === '1') document.documentElement.dataset.embed = '';
  var links = Array.prototype.slice.call(document.querySelectorAll('.toc a[href^="#"]'));
  function mark() {
    var id;
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch (e) {
      return; // a broken address shows the page as it is
    }
    if (!id) return;
    // A link to a sub-heading (s-7-12--x) marks its section (s-7-12); a section that is not in the navigation marks its chapter.
    var candidates = [id, id.split('--')[0], 's-' + id.split('--')[0].slice(2).split('-')[0]];
    var hit = null;
    for (var i = 0; i < candidates.length && !hit; i += 1) hit = document.querySelector('.toc a[href="#' + candidates[i] + '"]');
    links.forEach(function (a) { a.removeAttribute('aria-current'); });
    if (!hit) return;
    hit.setAttribute('aria-current', 'true');
    var chapter = hit.closest('details');
    if (chapter) chapter.open = true;
    hit.scrollIntoView({ block: 'nearest' });
  }
  window.addEventListener('hashchange', mark);
  mark();
  // The filter of the contents (shown inside the program only): the sections whose title contains what was typed; the chapters stay open meanwhile.
  var filter = document.querySelector('.toc-filter');
  if (filter) {
    var none = document.querySelector('.toc-none');
    filter.addEventListener('input', function () {
      var term = filter.value.trim().toLowerCase();
      var shown = 0;
      document.querySelectorAll('.toc-chapter').forEach(function (chapter) {
        var hit = 0;
        chapter.querySelectorAll('li').forEach(function (li) {
          var on = term === '' || li.textContent.toLowerCase().indexOf(term) >= 0;
          li.hidden = !on;
          if (on) hit += 1;
        });
        var own = term === '' || chapter.querySelector('summary').textContent.toLowerCase().indexOf(term) >= 0;
        chapter.hidden = term !== '' && hit === 0 && !own;
        if (term !== '' && (hit > 0 || own)) { chapter.open = true; shown += 1; }
        if (term === '') shown += 1;
      });
      if (none) { if (shown === 0) none.setAttribute('data-shown', ''); else none.removeAttribute('data-shown'); }
    });
  }
  // Inside the program: an overlay scrollbar for the page (it takes no room, shows while scrolling and near the right edge, and can be dragged).
  if (document.documentElement.hasAttribute('data-embed')) {
    var track = document.createElement('div');
    track.className = 'ovs';
    var thumb = document.createElement('div');
    thumb.className = 'ovs-thumb';
    track.appendChild(thumb);
    document.body.appendChild(track);
    var root = document.documentElement;
    var hideTimer = 0;
    var drag = null;
    function place() {
      var view = root.clientHeight, total = root.scrollHeight;
      if (total <= view + 1) { thumb.style.display = 'none'; return; }
      thumb.style.display = '';
      var h = Math.max(36, Math.round(view * view / total));
      thumb.style.height = h + 'px';
      thumb.style.top = Math.round((view - h) * (root.scrollTop / (total - view))) + 'px';
    }
    function show() {
      place();
      track.setAttribute('data-on', '');
      clearTimeout(hideTimer);
      hideTimer = setTimeout(function () { if (!drag && !track.matches(':hover')) track.removeAttribute('data-on'); }, 900);
    }
    window.addEventListener('scroll', show, { passive: true });
    window.addEventListener('resize', place);
    document.addEventListener('mousemove', function (e) { if (e.clientX > root.clientWidth - 24) show(); });
    thumb.addEventListener('pointerdown', function (e) {
      thumb.setPointerCapture(e.pointerId);
      drag = { y: e.clientY, top: root.scrollTop };
      track.setAttribute('data-drag', '');
    });
    thumb.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var view = root.clientHeight, total = root.scrollHeight;
      var h = thumb.offsetHeight;
      root.scrollTop = drag.top + (e.clientY - drag.y) * (total - view) / Math.max(1, view - h);
    });
    function drop() { drag = null; track.removeAttribute('data-drag'); show(); }
    thumb.addEventListener('pointerup', drop);
    thumb.addEventListener('pointercancel', drop);
    place();
  }
  // The clips of the tools (clip-figures.mjs): nothing loads until a clip comes near, a clip plays only while it is in view and the page is
  // shown, and it never starts by itself when the reader asked the system for less motion (then its play button starts it).
  var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  Array.prototype.forEach.call(document.querySelectorAll('.clip'), function (figure) {
    var video = figure.querySelector('video');
    var button = figure.querySelector('.clip-toggle');
    if (!video || !button) return;
    video.removeAttribute('controls');
    button.hidden = false;
    var inView = !('IntersectionObserver' in window);
    var pausedByReader = false;
    var startedByReader = false;
    function paint() {
      var paused = video.paused;
      // playing; paused (stands because of the reader or the system's wish for less motion); waiting (will run when in view)
      figure.dataset.state = !paused ? 'playing' : (pausedByReader || (motion.matches && !startedByReader)) ? 'paused' : 'waiting';
      button.setAttribute('aria-label', paused ? figure.dataset.labelPlay : figure.dataset.labelPause);
    }
    function sync() {
      var wanted = inView && !document.hidden && !pausedByReader && (!motion.matches || startedByReader);
      if (wanted && video.paused) {
        var promise = video.play();
        if (promise && promise.catch) promise.catch(function () { paint(); });
      } else if (!wanted && !video.paused) {
        video.pause();
      }
    }
    motion.addEventListener && motion.addEventListener('change', function () { paint(); });
    video.addEventListener('play', paint);
    video.addEventListener('pause', paint);
    video.addEventListener('error', function () { figure.setAttribute('data-failed', ''); });
    button.addEventListener('click', function () {
      if (video.paused) { pausedByReader = false; startedByReader = true; inView = true; } else { pausedByReader = true; }
      sync();
      paint();
    });
    document.addEventListener('visibilitychange', sync);
    if (motion.addEventListener) motion.addEventListener('change', sync);
    paint();
    if (!('IntersectionObserver' in window)) { video.preload = 'metadata'; sync(); return; }
    // Near the screen: fetch the first picture (so a clip that does not run still shows something). In view (at least 40 %): play.
    var near = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { video.preload = 'metadata'; near.disconnect(); }
    }, { rootMargin: '600px 0px' });
    near.observe(figure);
    new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { inView = e.isIntersecting && e.intersectionRatio >= 0.4; });
      sync();
    }, { threshold: [0, 0.4, 1] }).observe(figure);
  });
})();
`;

/**
 * The HTML page.
 * @param {object} p
 * @param {string} p.lang        "de" or "en"
 * @param {object} p.meta        front matter of the Markdown (title, subtitle, copyright)
 * @param {string} p.version     version text of the footer and the side navigation
 * @param {string} p.content     body HTML from renderBody
 * @param {{level: number, id: string, number: string, title: string}[]} p.toc
 * @param {string} p.credit      "Mit ♥ gemacht"
 * @param {string} p.brandName
 */
export function manualPage({ lang, meta, version, content, toc, credit, brandName }) {
  const w = WORDS[lang];
  const chapters = [];
  for (const entry of toc) {
    if (entry.level === 1) chapters.push({ head: entry, sections: [] });
    else chapters.at(-1)?.sections.push(entry);
  }
  const navNumber = (e) => (e.number ? `<span class="toc-no">${escapeHtml(e.number.replace(/^0+(?=\d)/, ""))}</span>` : "");
  const nav = chapters
    .map(
      ({ head, sections }) =>
        `<details class="toc-chapter"><summary><a href="#${head.id}">${navNumber(head)}<span>${head.title}</span></a></summary><ol>${sections
          .map((s) => `<li><a href="#${s.id}">${navNumber(s)}<span>${s.title}</span></a></li>`)
          .join("")}</ol></details>`,
    )
    .join("\n");
  const title = [meta.title ?? brandName, meta.subtitle ?? w.document].join(" · ");
  const heart = escapeHtml(credit).replace("♥", '<span class="heart">♥</span>');
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_SECURITY_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)}</title>
<link rel="stylesheet" href="manual.css">
</head>
<body>
<a class="skip" href="#content">${w.skip}</a>
<div class="layout">
<aside class="side">
<p class="brand"><img class="wm-light" src="assets/wordmark-light.svg" alt="${escapeHtml(brandName)}"><img class="wm-dark" src="assets/wordmark-dark.svg" alt="${escapeHtml(brandName)}"></p>
<p class="doc-title">${escapeHtml(meta.subtitle ?? w.document)}</p>
<p class="doc-version">${w.version} ${escapeHtml(version)}</p>
<input type="search" class="toc-filter" placeholder="${w.search}" aria-label="${w.search}" autocomplete="off" spellcheck="false">
<p class="toc-none" role="status">${w.none}</p>
<nav class="toc" aria-label="${w.contents}">
${nav}
</nav>
</aside>
<main class="content" id="content">
${content}
<footer class="page-end"><span>${escapeHtml(meta.copyright ?? "")}</span><span>${heart}</span></footer>
</main>
</div>
<script src="manual.js"></script>
</body>
</html>
`;
}
