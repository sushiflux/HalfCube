// The page with every function, from docs/funktionen/funktionen.json.
import { functions } from "../content/texts.mjs";

function head(c, item) {
  const inner = `<svg class="fi" viewBox="0 0 24 24" aria-hidden="true">${item.symbol ? `<use href="#g-${item.symbol}"/>` : ""}</svg><span class="fn"><span class="fnt"><span>${c.h(item.title)}</span>${(item.keys?.[c.L] ?? []).map((k) => ` <kbd class="mono">${c.h(k)}</kbd>`).join("")}</span><span class="fq"></span></span>`;
  if (!item.note) return `<div class="fe" id="${item.id}" data-entry="${item.id}">${inner}</div>`;
  return `<button type="button" class="fe" id="${item.id}" data-entry="${item.id}" aria-expanded="false" aria-controls="${item.id}-text">${inner}${c.icon("chevron", "ic fv")}</button>`;
}
const note = (c, item) =>
  item.note ? `<div class="fd" id="${item.id}-text" hidden><p>${c.h(item.note)}</p><button type="button" class="txt" data-link="${item.id}" data-done="${c.h(functions.copied)}"><span>${c.h(functions.link)}</span></button></div>` : "";

function row(c, item) {
  const children = item.items.length ? `<ul${item.items.some((x) => x.symbol) ? "" : ' class="plain"'}>${item.items.map((x) => `<li>${head(c, x)}${note(c, x)}</li>`).join("")}</ul>` : "";
  return `<div class="fx">${head(c, item)}<div class="fr">${note(c, item)}${children}</div></div>`;
}

function body(c) {
  const { areas, total, symbols } = c.data.functions;
  const { newest } = c.data.releases;
  const state = !newest ? c.h(functions.unpublished) : c.data.functionsNewer ? c.h(functions.newer, { channel: newest.name, date: c.date(newest.date) }) : "";
  const filters = [["", c.h(functions.all), total], ...areas.map((a) => [a.id, c.h(a.title), a.count])];
  return `<svg class="sprite" aria-hidden="true">${[...symbols].map(([name, inner]) => `<symbol id="g-${name}" viewBox="0 0 24 24">${inner}</symbol>`).join("")}</svg>
<section class="ph1"><h1>${c.h(functions.title)}</h1><p>${c.h(functions.text, { n: c.number(total) })} ${state}</p></section>
<section class="shelf fpage"><aside><label class="find">${c.icon("search")}<input type="search" data-search aria-label="${c.h(functions.search)}" placeholder="${c.h(functions.search)}" autocomplete="off" spellcheck="false"></label><h3 id="filter-area">${c.h(functions.areas)}</h3><div class="cats" role="group" aria-labelledby="filter-area">${filters
    .map(([id, text, count], i) => `<button type="button" data-area-filter="${id}"${i ? "" : ' class="on"'} aria-pressed="${!i}"><span>${text}</span><i class="mono">${count}</i></button>`)
    .join("")}</div></aside>
<div class="res"><div class="bar"><span data-count role="status" data-one="${c.h(functions.one)}" data-hits="${c.h(functions.hits)}" data-many="${c.h(functions.many)}">${c.h(functions.many, { n: c.number(total) })}</span><button class="txt" type="button" data-all data-open="${c.h(functions.open)}" data-close="${c.h(functions.close)}">${c.h(functions.open)}</button></div>
${areas.map((a) => `<section data-area="${a.id}" id="${a.id}"><div class="fgh"><h2>${c.h(a.title)}</h2><span>${c.h(a.summary)}</span></div>${a.items.map((i) => row(c, i)).join("")}</section>`).join("\n")}
<div class="empty" data-empty hidden><p>${c.h(functions.none)}</p><button class="btn line" type="button" data-reset><span>${c.h(functions.reset)}</span></button></div></div></section>`;
}

export const functionsPage = { key: "functions", path: ["de/funktionen.html", "en/functions.html"], title: functions.title, description: ["Alles, was {product} kann, nach Bereichen.", "Everything {product} can do, by area."], scripts: ["functions.js"], body };
