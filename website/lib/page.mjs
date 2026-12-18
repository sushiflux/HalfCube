// What a page needs while it is written: texts in its language, links that work from its folder, pictures for both themes, and the frame around every page.
import { posix } from "node:path";
import { icon } from "../client/icons.js";
import * as texts from "../content/texts.mjs";
import { LANGUAGES } from "./data.mjs";
import { DEMO_DIR, DEMO_START, demoNotices } from "./demo.mjs";
import { attributes, escapeHtml, fill } from "./html.mjs";

/**
 * The tools for one page in one language.
 * data: everything from loadAll(); pages: Map of key -> { path: [de, en] }; assets: folder of the assets from the top of the site.
 */
export function makeContext({ data, pages, assets, page, lang }) {
  const L = LANGUAGES.indexOf(lang);
  const names = { product: data.brand.name, loft: data.site.collection };
  const here = posix.dirname(page.path[L]);
  const relative = (path) => posix.relative(here, path) || posix.basename(path);
  // a number stays on the same line as its unit
  const t = (pair, values) => fill(Array.isArray(pair) ? pair[L] : pair, { ...names, ...values }).replace(/(\d) (mm|MB|KB)\b/g, "$1\u00a0$2");
  const number = (n, digits = 0) => Number(n).toLocaleString(L ? "en-GB" : "de-DE", { maximumFractionDigits: digits });
  const asset = (path) => relative(`${assets}/${path}`);
  const c = {
    data,
    page,
    L,
    lang,
    t,
    /** The text ready for HTML. */
    h: (pair, values) => escapeHtml(t(pair, values)),
    number,
    asset,
    icon,
    date: (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(L ? "en-GB" : "de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(" ", "\u00a0"),
    megabytes: (bytes) => `${number(bytes / 1e6)} MB`,
    millimetres: (size) => `${size.map((v) => number(v)).join(" × ")} mm`,
    /** Address of a page, with an optional place in it. */
    link(key, place = "") {
      const target = pages.get(key);
      if (!target) throw new Error(`Die Seite "${key}" gibt es nicht.`);
      return relative(target.path[L]) + (place ? `#${place}` : "");
    },
    manual: (place = "") => `${relative(`handbuch/${lang}/index.html`)}${place ? `#${place}` : ""}`,
    /**
     * The way into the browser demo, made by `anchor(href, text)`; "" while the demo is off. Where the demo cannot be used (phone, narrow window, no mouse)
     * site.css shows a note instead of the link, so the visitor does not end on a page that says it does not work.
     */
    // the address hands the language of this page to the demo; site.js adds the light or dark view
    trial: (anchor) => (data.demo ? `<span class="trial">${anchor(`${relative(`${DEMO_DIR}/${DEMO_START}`)}?lang=${lang}`, c.h(texts.demo.link))}<span class="no">${c.h(texts.demo.needsComputer)}</span></span>` : ""),
    demoNotices: () => relative(`${DEMO_DIR}/${demoNotices(lang)}`),
    otherLanguage: (other) => relative(page.path[LANGUAGES.indexOf(other)]),
    /**
     * A picture. With a light and a dark version both are written and the style sheet shows one; the hidden one is never loaded, because both are lazy.
     * sizes: how wide it is shown, for the browser's choice between the files.
     */
    picture(name, { alt = "", sizes = "100vw", cls = "", first = false } = {}) {
      const one = (key, extra) => {
        const p = data.pictures[key];
        if (!p) throw new Error(`Das Bild "${key}" gibt es nicht.`);
        const file = (w) => asset(`images/${key}-${w}.webp`);
        return `<img${attributes({
          class: [cls, extra].filter(Boolean).join(" ") || undefined,
          src: file(p.widths.at(-1)),
          srcset: p.widths.length > 1 ? p.widths.map((w) => `${file(w)} ${w}w`).join(", ") : undefined,
          sizes: p.widths.length > 1 ? sizes : undefined,
          width: p.width,
          height: p.height,
          loading: "lazy",
          decoding: "async",
          fetchpriority: first ? "high" : undefined,
        })} alt="${escapeHtml(alt)}" draggable="false">`;
      };
      return data.pictures[`${name}-light`] ? one(`${name}-light`, "lt") + one(`${name}-dark`, "dk") : one(name, "");
    },
    screen: (name, options) => c.picture(`screen-${name}-${lang}`, { ...options, cls: "shot" }),
    wordmark: () =>
      ["light", "dark"].map((m) => `<img class="wm ${m === "light" ? "lt" : "dk"}" src="${asset(`wordmark-${m}.svg`)}" width="${data.wordmark[0]}" height="${data.wordmark[1]}" alt="${escapeHtml(names.product)}">`).join(""),
    button: (href, text, { main = true, symbol = "", cls = "", download = false } = {}) =>
      `<a class="btn ${main ? "main" : "line"}${cls ? ` ${cls}` : ""}"${attributes({ href, download: download || undefined })}>${symbol ? icon(symbol) : ""}<span>${text}</span></a>`,
    /** A row of a list of facts. */
    fact: (name, value, options = {}) => `<div><dt>${name}</dt><dd${attributes(options)}>${value}</dd></div>`,
  };
  return c;
}

const heart = (c) => `<span class="credit">${c.h(texts.general.madeWith, { heart: "\u0000" }).replace("\u0000", `<i role="img" aria-label="${c.h(texts.general.love)}">♥</i>`)}</span>`;

function header(c) {
  const { nav } = texts;
  const current = c.page.key === "part" ? "loft" : c.page.group ?? c.page.key;
  const entry = (key, text, href = c.link(key)) => `<a class="nl${current === key ? " on" : ""}" href="${href}"${current === key ? ' aria-current="page"' : ""}>${text}</a>`;
  const links = entry("start", c.h(nav.start)) + entry("functions", c.h(nav.functions)) + entry("loft", escapeHtml(c.data.site.collection)) + entry("manual", c.h(nav.manual), c.manual());
  const language = `<span class="lang seg" role="group" aria-label="${c.h(nav.language)}">${LANGUAGES.map(
    (l) => `<a href="${c.otherLanguage(l)}" hreflang="${l}" lang="${l}" data-language="${l}" aria-label="${l === "de" ? "Deutsch" : "English"}"${l === c.lang ? ' class="on" aria-current="true"' : ""}>${l.toUpperCase()}</a>`,
  ).join("")}</span>`;
  const theme = `<button class="ib" type="button" data-theme-button data-light="${c.h(nav.light)}" data-dark="${c.h(nav.dark)}" aria-label="${c.h(nav.dark)}">${c.icon("sun", "ic dk")}${c.icon("moon", "ic lt")}</button>`;
  return `<header class="hd"><a class="home" href="${c.link("start")}" aria-label="${c.h(nav.home)}">${c.wordmark()}</a><nav aria-label="${c.h(nav.main)}">${links}</nav><div class="hr">${language}${theme}${c.button(c.link("download"), c.h(nav.download), { symbol: "down", cls: "sm" })}</div><button class="ib burger" type="button" data-menu aria-expanded="false" aria-controls="menu" aria-label="${c.h(nav.menu)}">${c.icon("menu")}</button><div class="drawer" id="menu" hidden>${links}${entry("download", c.h(nav.download))}<div class="dt">${language}${theme}</div></div></header>`;
}

function footer(c) {
  const { nav } = texts;
  const links = [
    [c.data.site.repository, nav.source],
    [c.manual(), nav.manual],
    [c.link("changes"), nav.changes],
    [c.link("licences"), nav.licences],
    [c.link("imprint"), nav.imprint],
    [c.link("privacy"), nav.privacy],
  ];
  return `<footer class="ft"><div class="ftl">${c.wordmark()}</div><nav aria-label="${c.h(nav.foot)}">${links.map(([href, text]) => `<a href="${href}">${c.h(text)}</a>`).join("")}</nav>${heart(c)}</footer>`;
}

/** The addresses for search engines and link previews; only with a known address of the site. */
function publicAddresses(c) {
  const base = c.data.site.siteUrl;
  if (!base) return "";
  const address = (i) => `${base}/${c.page.path[i]}`;
  return (
    `<link rel="canonical" href="${address(c.L)}">` +
    LANGUAGES.map((l, i) => `<link rel="alternate" hreflang="${l}" href="${address(i)}">`).join("") +
    `<link rel="alternate" hreflang="x-default" href="${address(1)}">` +
    `<meta property="og:type" content="website"><meta property="og:url" content="${address(c.L)}"><meta property="og:image" content="${base}/${c.data.previewPicture}">`
  );
}

/** The whole HTML file of a page. */
export function renderPage(c) {
  const title = c.t(c.page.title);
  const full = c.page.key === "start" ? title : `${title} · ${c.data.brand.name}`;
  const description = c.t(c.page.description);
  const scripts = ["site.js", ...(c.page.scripts ?? [])].map((s) => `<script type="module" src="${c.asset(s)}"></script>`).join("");
  return `<!doctype html>
<html lang="${c.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(full)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:title" content="${escapeHtml(full)}"><meta property="og:description" content="${escapeHtml(description)}">
${c.data.ownerMissing.length ? '<meta name="robots" content="noindex">' : ""}${publicAddresses(c)}
<script src="${c.asset("theme.js")}"></script>
<link rel="preload" href="${c.asset("fonts/Geist-Variable.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${c.asset("fonts/GeistMono-Variable.woff2")}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${c.asset("site.css")}">
<link rel="icon" href="${c.asset("icon.ico")}" sizes="32x32"><link rel="icon" href="${c.asset("icon-256.png")}" type="image/png" sizes="256x256">
${scripts}
</head>
<body>
<a class="skip" href="#main">${c.h(texts.nav.skip)}</a>
<div class="site p-${c.page.key}">
${header(c)}
<main id="main">
${c.page.body(c)}
</main>
${footer(c)}
</div>
</body>
</html>
`;
}
