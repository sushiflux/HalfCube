// The start page.
import { describe, fill, heights, MODELS, moment, TEXTS, TIMES } from "../client/rule-model.js";
import { early, general, start } from "../content/texts.mjs";
import { escapeHtml } from "../lib/html.mjs";
import { sliders, stage } from "./loft.mjs";

const caption = (c, key) => {
  const [title, steps, bodies] = start.models[key];
  return `<b>${c.h(title)}</b><span class="mono">${c.number(steps)} ${c.h(general.steps)} · ${c.number(bodies)} ${c.h(general.bodies)}</span>`;
};
const heading = (c, title, text) => `<div class="sh"><h2>${c.h(title)}</h2><p>${text}</p></div>`;

function hero(c) {
  const hint = [c.t(general.free), c.data.site.earlyAccess ? c.t(early.label) : ""].filter(Boolean).join(" · ");
  const sizes = "(max-width: 650px) 107vw, (max-width: 1000px) 690px, min(119vh, 72vw)";
  return `<section class="hero"><div class="half body">${c.picture("pc", { sizes, first: true })}</div><div class="half draw">${c.picture("pc-lines", { sizes, first: true })}</div><div class="seam" aria-hidden="true"></div>
<button class="grip" type="button" role="slider" aria-label="${c.h(start.cut)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="63">${c.icon("split")}</button>
<div class="say"><h1>${c.h(start.headline[0])}<br>${c.h(start.headline[1])}</h1><p>${c.h(general.intro)}</p><div class="acts">${c.button(c.link("download"), c.h(general.forWindows), { symbol: "down" })}${c.button(c.link("loft"), c.h(start.seeParts), { main: false })}</div>${c.trial((href, text) => `<a class="txt" href="${href}"><span>${text}</span>${c.icon("right")}</a>`)}<p class="fine">${escapeHtml(hint)}</p></div>
<p class="cap">${caption(c, "pc")}</p></section>`;
}

/** The sketch of the bracket, 60 × 50 × 6 mm. */
const bracket = `<svg class="drawing" viewBox="-20 -8 100 76" role="img" aria-label="L 60 × 50 × 6 mm"><path class="dl" d="M0 62v-9M60 62v-9M0 60h60M-13 0h10M-13 50h10M-11 0v50M64 44h8M64 50h8M70 40v14"/><path class="green" d="M0 50h60v-6H6V0H0z"/><g>${[[0, 50], [60, 50], [60, 44], [6, 44], [6, 0], [0, 0]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1"/>`).join("")}</g><text x="30" y="65.8">60</text><text x="-15" y="26.6">50</text><text x="75.5" y="48.6">6</text></svg>`;

const flow = (c) =>
  `<section class="sec">${heading(c, start.flow, c.h(start.flowText))}<ol class="four">${start.flowSteps
    .map(([title, text], i) => `<li class="${i ? "solid" : "paper"}"><div>${i ? c.picture(`bracket-${i + 1}`, { sizes: "(max-width: 760px) 50vw, 23vw" }) : bracket}</div><b>${c.h(title)}</b><span>${c.h(text)}</span></li>`)
    .join("")}</ol></section>`;

function oneNumber(c) {
  const part = c.data.parts.parts.find((p) => p.id === "sitz-steh-tisch");
  const chosen = part.parameters.filter((p) => ["Breite", "Höhe"].includes(p.name));
  return `<section class="one"><div class="solid">${stage(c, part, { pad: 1.1, only: "Höhe" })}</div><div class="onet"><h2>${c.h(start.one)}</h2><p>${c.h(start.oneText)}</p><div class="sls">${sliders(c, chosen)}</div><a class="txt" href="${c.link("loft")}">${escapeHtml(c.data.site.collection)}${c.icon("right")}</a></div></section>`;
}

/** The demonstration of "if": the window of the program with table, sketch and 3D view. The first picture is part of the page; rule.js continues from it. */
export function rule(c) {
  const t = (key) => c.h(TEXTS[key]);
  const model = MODELS[0];
  const f = moment(TIMES[3] - 0.05, c.L);
  const now = describe(model, f, c.L);
  const width = 640;
  const [h1, h2] = heights(width);
  const row = (kind, name, expression, value) => `<div class="rr" data-row="${kind}"><b>${name}</b><span>${expression}</span><i>${value}</i></div>`;
  const drawing = (name, h, inner) => `<svg viewBox="0 0 ${width} ${h}" data-rule-${name} role="img" aria-label="${escapeHtml(now.picture)}">${inner}</svg>`;
  const word = c.t(model.size);
  const label = fill(c.t(TEXTS.slide), { w: c.L ? word.toLowerCase() : word });
  return `<section class="sec ifr" id="rule"><div class="sh"><h2>${t("head")}</h2><p>${t("sub")} <a class="more" href="${c.manual("s-7-12")}">${t("manual")}</a> ${c.trial((href, text) => `<a class="more" href="${href}">${text}</a>`)}</p></div>
<div class="rg"><div class="rbar">${c.wordmark()}<span>${t("file")}</span><b data-rule-tab>${c.h(model.name)}</b></div>
<div class="rp"><div class="rph"><b>${t("title")}</b><span class="rpx" aria-hidden="true">${c.icon("x")}</span></div><div class="rt"><div class="rr rhd"><span>${t("name")}</span><span>${t("expression")}</span><span>${t("value")}</span></div>${row("size", escapeHtml(word), "d0", now.size)}${model.rows.map(([name, value]) => row("fixed", c.h(name), `${String(value)} mm`, value)).join("")}${row("count", now.name, now.expression, now.value)}</div><p class="rm" data-rule-note>${now.note}</p></div>
<div class="rv"><div><div class="rvh">${t("sketch")}</div>${drawing("sketch", h1, model.sketch(width, f, 0))}</div><div><div class="rvh">${t("body")}</div>${drawing("body", h2, model.body(width, f, 0, "rule-", TEXTS.axes.map((a) => a[c.L])))}</div></div></div>
<div class="rc"><button class="ib" type="button" data-rule-play aria-label="${t("play")}">${c.icon("play")}</button><ol role="group" aria-label="${t("steps")}">${TEXTS.step.map((s, i) => `<li><button type="button" data-rule-step="${i}"><i class="mono">${i + 1}</i>${c.h(s)}</button></li>`).join("")}</ol></div>
<div class="rf"><p class="rcap" data-rule-caption>${now.caption}</p><label class="sl"><span class="sn" data-rule-label>${escapeHtml(label)}</span><output class="sv mono"><b data-rule-out>${now.size}</b> mm</output><input type="range" data-rule-size min="${model.min}" max="${model.max}" step="1" value="${now.size}"><span class="sr mono"><i data-rule-min>${model.min}</i><i data-rule-max>${model.max}</i></span></label></div>
<div class="ro"><p>${t("any")}</p><div class="seg" role="group" aria-label="${t("other")}">${MODELS.map((m, i) => `<button type="button" data-rule-model="${i}"${i ? "" : ' class="on"'} aria-pressed="${!i}">${c.h(m.name)}</button>`).join("")}</div></div></section>`;
}

const programWindow = (c) =>
  `<section class="sec">${heading(c, start.window, c.h(start.windowText))}<div class="prog">${c.screen("fenster-ueberblick", { alt: c.t(start.windowPicture), sizes: "(max-width: 1120px) 92vw, 68vw" })}<ol class="legend">${start.areas.map(([name, text], i) => `<li><i class="mono">${i + 1}</i><b>${c.h(name)}</b><span>${c.h(text)}</span></li>`).join("")}</ol></div></section>`;

const closeUps = (c) =>
  `<section class="sec can"><div><h2 id="close-ups">${c.h(start.close)}</h2><div class="pick" role="tablist" aria-orientation="vertical" aria-labelledby="close-ups">${start.closeUps
    .map(([title, text], i) => `<button type="button" role="tab" id="tab-${i}" aria-controls="panel-${i}" data-tab="${i}" aria-selected="${!i}"${i ? ' tabindex="-1"' : ""}><b>${c.h(title)}</b><span>${c.h(text)}</span></button>`)
    .join("")}</div></div><div class="canp solid">${start.closeUps
    .map(([title, , picture], i) => `<div role="tabpanel" id="panel-${i}" aria-labelledby="tab-${i}" data-panel="${i}"${i ? " hidden" : ""}>${c.screen(picture, { alt: c.t(title), sizes: "(max-width: 1120px) 96vw, 58vw" })}</div>`)
    .join("")}</div></section>`;

function functionsBlock(c) {
  const { areas, total } = c.data.functions;
  return `<section class="sec fblock">${heading(c, start.functions, c.h(start.functionsText, { n: c.number(total), a: areas.length }))}<ul class="fa">${areas
    .map((a) => `<li><a class="fah" href="${c.link("functions", a.id)}"><b>${c.h(a.title)}</b><i class="mono">${a.count}</i></a><div>${a.highlights.map((x) => `<a href="${c.link("functions", x.id)}">${c.h(x.title)}</a>`).join("")}</div></li>`)
    .join("")}</ul>${c.button(c.link("functions"), c.h(start.allFunctions)).replace("</a>", `${c.icon("right")}</a>`)}</section>`;
}

const works = (c) =>
  `<section class="sec">${heading(c, start.works, c.h(start.worksText))}<div class="mos">${["console", "printer", "case", "loft"]
    .map((k) => `<figure class="${k}">${c.picture(k, { alt: c.t(start.models[k][0]), sizes: ["printer", "case"].includes(k) ? "(max-width: 760px) 92vw, 38vw" : "(max-width: 760px) 92vw, 54vw" })}<figcaption>${caption(c, k)}</figcaption></figure>`)
    .join("")}</div></section>`;

function end(c) {
  const { newest } = c.data.releases;
  const offer = newest
    ? `<p><span class="mono">${newest.label}</span><br>${c.date(newest.date)} · ${c.megabytes(newest.setup.bytes)}</p>${c.button(c.link("download"), c.h(general.forWindows), { symbol: "down" })}`
    : `<p>${c.h(general.none)}</p>${c.button(c.link("download"), c.h(general.toDownload), { main: false })}`;
  const note = c.data.site.earlyAccess ? `<div class="paper"><h2>${c.h(early.label)}</h2><p>${c.h(early.text)}</p></div>` : `<div class="paper"><h2>${c.h(start.headline[0])} ${c.h(start.headline[1])}</h2><p>${c.h(general.free)}</p></div>`;
  return `<section class="end">${note}<div class="solid"><h2>${c.h(start.tryIt)}</h2>${offer}</div></section>`;
}

export const startPage = {
  key: "start",
  path: ["de/index.html", "en/index.html"],
  title: start.title,
  description: general.intro,
  scripts: ["rule.js", "part.js"],
  body: (c) => [hero, flow, oneNumber, rule, programWindow, closeUps, functionsBlock, works, end].map((section) => section(c)).join("\n"),
};
