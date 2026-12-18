// The parts collection: the page with all cards and one page per part.
import { general, loft } from "../content/texts.mjs";
import { attributes, escapeHtml } from "../lib/html.mjs";
import { slug } from "../lib/data.mjs";

const LIMIT = { min: 400, max: 3600, step: 100 };
const unit = (c, u) => (u === "in" ? (c.L ? "in" : "Zoll") : u);
const parameterName = (c, name) => c.h(c.data.parts.parameters[name]);

/** Sliders for the sizes of a part. */
export const sliders = (c, parameters) =>
  parameters
    .map(
      (p) =>
        `<label class="sl"><span class="sn">${parameterName(c, p.name)}</span><output class="sv mono"><b data-out>${c.number(p.value)}</b> ${unit(c, p.unit)}</output><input type="range"${attributes({ "data-parameter": p.name, min: p.min, max: p.max, step: 1, value: p.value })}><span class="sr mono"><i>${c.number(p.min)}</i><i>${c.number(p.max)}</i></span></label>`,
    )
    .join("");

/** The 3D view of a part; its picture stands there without scripts or without WebGL. */
export const stage = (c, part, { pad, only }) =>
  `<div class="stage3"${attributes({ "data-part": part.id, "data-geometry": c.asset(`3d/${part.id}.bin`), "data-stands": part.stands, "data-pad": pad, "data-only": only, "data-parameters": JSON.stringify(part.parameters.map(({ name, value, unit: u }) => ({ name, value, unit: u }))) })}><canvas role="img" aria-label="${c.h(loft.turnable, { title: c.t(part.title) })}"></canvas><div class="still">${c.picture(`part-${part.id}`, { alt: c.t(part.title), sizes: "(max-width: 760px) 96vw, 60vw" })}</div><svg class="dims" aria-hidden="true"></svg><div class="labels" aria-hidden="true"><span class="mono" hidden></span></div></div>`;

const card = (c, part) => {
  const words = [...part.title, ...part.text, ...part.parameters.flatMap((p) => c.data.parts.parameters[p.name])].join(" ").toLowerCase();
  const data = { "data-category": part.category, "data-stands": part.stands, "data-width": part.size[0], "data-volume": part.size.reduce((a, b) => a * b), "data-name": c.t(part.title), "data-words": words };
  return `<a class="card" href="${c.link(`part:${part.id}`)}"${attributes(data)}><span class="cp">${c.picture(`part-${part.id}`, { sizes: "(max-width: 760px) 46vw, 400px" })}</span><span class="ct"><b>${c.h(part.title)}</b><span class="mono">${c.millimetres(part.size)}</span><span class="cr">${c.h(loft.sizesToChange, { n: part.parameters.length })}</span></span></a>`;
};

/** A choice of one out of several, with the number of parts behind each. */
const choices = (kind, label, list) =>
  `<h3 id="filter-${kind}">${label}</h3><div class="cats" role="group" aria-labelledby="filter-${kind}">${list.map(([value, text, count], i) => `<button type="button" data-${kind}-filter="${value}"${i ? "" : ' class="on"'} aria-pressed="${!i}"><span>${text}</span><i class="mono">${count}</i></button>`).join("")}</div>`;

/** What has to be said while the published version cannot open the files yet; empty otherwise. */
export function versionNote(c) {
  const { newest } = c.data.releases;
  if (!newest) return c.h(loft.noVersion);
  return c.data.partsNewer ? c.h(loft.tooNew, { channel: newest.name, date: c.date(newest.date) }) : "";
}

function collection(c) {
  const { parts, categories } = c.data.parts;
  const count = (test) => parts.filter(test).length;
  const note = versionNote(c);
  const byCategory = [["", c.h(loft.all), parts.length], ...categories.map(([id, name]) => [id, c.h(name), count((p) => p.category === id)])];
  const byGround = [["", c.h(loft.all), parts.length], ["floor", c.h(loft.floor), count((p) => p.stands === "floor")], ["table", c.h(loft.table), count((p) => p.stands === "table")]];
  return `<section class="ph1"><h1>${escapeHtml(c.data.site.collection)}</h1><div><p>${c.h(loft.text)}</p>${note ? `<p class="warn">${note}</p>` : ""}</div></section>
<section class="shelf"><aside><label class="find">${c.icon("search")}<input type="search" data-search aria-label="${c.h(loft.search)}" placeholder="${c.h(loft.search)}" autocomplete="off" spellcheck="false"></label>${choices("category", c.h(loft.category), byCategory)}${choices("stands", c.h(loft.stands), byGround)}<label class="sl"><span class="sn">${c.h(loft.width)}</span><output class="sv mono"><b data-width-out>${c.number(LIMIT.max)}</b> mm</output><input type="range" data-width${attributes({ ...LIMIT, value: LIMIT.max })}></label><p class="fine">${c.h(loft.submit)}</p></aside>
<div class="res"><div class="bar"><span data-count role="status" data-one="${c.h(loft.one)}" data-many="${c.h(loft.many)}">${c.h(loft.many, { n: parts.length })}</span><span class="seg" role="group" aria-label="${c.h(loft.sort)}">${Object.entries(loft.sorts).map(([value, text], i) => `<button type="button" data-sort-filter="${value}"${i ? "" : ' class="on"'} aria-pressed="${!i}">${c.h(text)}</button>`).join("")}</span></div><div class="cards" data-cards>${parts.map((p) => card(c, p)).join("")}</div><div class="empty" data-empty hidden><p>${c.h(loft.none)}</p><button class="btn line" type="button" data-reset><span>${c.h(loft.reset)}</span></button></div></div></section>`;
}

export const loftPage = (site) => {
  const folder = slug(site.collection);
  return { key: "loft", path: [`de/${folder}.html`, `en/${folder}.html`], title: ["{loft}", "{loft}"], description: loft.about, scripts: ["loft.js"], body: collection };
};

/** Up to four other parts of the same kind, starting behind this one. */
export function alike(parts, part) {
  const same = parts.filter((p) => p.category === part.category);
  const at = same.indexOf(part);
  return [...same.slice(at + 1), ...same.slice(0, at)].slice(0, 4);
}

function partBody(part) {
  return (c) => {
    const note = versionNote(c);
    const facts =
      c.fact(c.h(loft.outer), c.millimetres(part.size), { class: "mono", "data-outer": true }) +
      c.fact(c.h(loft.built), `${part.steps} ${c.h(general.steps)}, ${part.sketches} ${c.h(general.sketches)}, ${part.bodies} ${c.h(general.bodies)}`) +
      c.fact(c.h(loft.origin), c.h(part.stands === "floor" ? loft.originFloor : loft.originTable)) +
      (c.L ? c.fact(c.h(loft.names), part.parameters.map((p) => `<span lang="de">${escapeHtml(p.name)}</span>`).join(", ")) : "") +
      c.fact(c.h(loft.by), escapeHtml(c.data.brand.name)) +
      c.fact(c.h(loft.licence), c.h(loft.cc0));
    const report = `${c.data.site.repository}/issues/new?title=${encodeURIComponent(`${c.data.site.collection}: ${c.t(part.title)}`)}`;
    return `<section class="det"><div class="dv solid"><a class="txt back" href="${c.link("loft")}">${c.icon("left")}${escapeHtml(c.data.site.collection)}</a>${stage(c, part, { pad: 1.2 })}<div class="mode seg" role="group" aria-label="${c.h(loft.views)}" data-cuts>${loft.cuts.map(([value, text]) => `<button type="button" data-cut="${String(value)}"${value === "0" ? ' class="on"' : ""} aria-pressed="${value === "0"}">${c.h(text)}</button>`).join("")}</div><span class="hint">${c.h(loft.turn)}</span></div>
<div class="dp"><h1>${c.h(part.title)}</h1><p>${c.h(part.text)}</p><div class="sls"><div class="slh"><h2>${c.h(loft.sizes)}</h2><button class="txt" type="button" data-reset-sizes>${c.h(loft.resetSizes)}</button></div>${sliders(c, part.parameters)}</div>
<div class="acts"><a class="btn main" href="${c.asset(`parts/${part.id}.hcube`)}" download="${part.slugs[c.L]}.hcube">${c.icon("down")}<span>${c.h(loft.file)}</span><small class="mono">.hcube · ${c.number(part.bytes / 1000, 1)} KB</small></a></div>${note ? `<p class="fine warn">${note}</p>` : ""}<p class="fine">${c.h(loft.keep)}</p><dl class="facts">${facts}</dl><a class="txt report" href="${escapeHtml(report)}">${c.icon("flag")}${c.h(loft.report)}</a></div></section>
<section class="sec"><h2>${c.h(loft.more)}</h2><div class="cards">${alike(c.data.parts.parts, part).map((p) => card(c, p)).join("")}</div></section>`;
  };
}

export const partPages = (site, parts) =>
  parts.map((part) => ({
    key: "part",
    id: `part:${part.id}`,
    path: ["de", "en"].map((lang, i) => `${lang}/${slug(site.collection)}/${part.slugs[i]}.html`),
    title: part.title.map((t) => `${t} · {loft}`),
    description: part.text,
    scripts: ["part.js"],
    body: partBody(part),
  }));
