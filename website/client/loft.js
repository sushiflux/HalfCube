// The parts collection: search, filters and order over the cards that are already in the page. The choice stands in the address, so it can be shared and survives going back.
const $ = (q) => document.querySelector(q);
const all = (q) => [...document.querySelectorAll(q)];
const lang = document.documentElement.lang;
const list = $("[data-cards]");
const cards = all("[data-cards] > .card");
const empty = $("[data-empty]");
const count = $("[data-count]");
const search = $("[data-search]");
const width = $("[data-width]");
const widest = Number(width.max);
const state = { q: "", category: "", stands: "", sort: "", width: widest };

function read() {
  const address = new URLSearchParams(location.search);
  for (const key of ["q", "category", "stands", "sort"]) state[key] = address.get(key) ?? "";
  const w = Number(address.get("width"));
  state.width = w >= Number(width.min) && w <= widest ? w : widest;
  search.value = state.q;
  width.value = state.width;
}
function write() {
  const address = new URLSearchParams();
  for (const key of ["q", "category", "stands", "sort"]) if (state[key]) address.set(key, state[key]);
  if (state.width < widest) address.set("width", state.width);
  const text = address.toString();
  history.replaceState(null, "", text ? `?${text}` : location.pathname);
}
const order = {
  "": () => 0,
  name: (a, b) => a.dataset.name.localeCompare(b.dataset.name, lang),
  size: (a, b) => b.dataset.volume - a.dataset.volume,
};
function show() {
  const words = state.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (c) =>
    (!state.category || c.dataset.category === state.category) &&
    (!state.stands || c.dataset.stands === state.stands) &&
    (state.width >= widest || Number(c.dataset.width) <= state.width) &&
    words.every((w) => c.dataset.words.includes(w));
  let shown = 0;
  for (const c of [...cards].sort(order[state.sort] ?? order[""])) {
    c.hidden = !fits(c);
    if (!c.hidden) shown += 1;
    list.append(c);
  }
  empty.hidden = shown > 0;
  count.textContent = shown === 1 ? count.dataset.one : count.dataset.many.replace("{n}", shown);
  for (const key of ["category", "stands", "sort"]) {
    for (const b of all(`[data-${key}-filter]`)) {
      const on = b.dataset[`${key}Filter`] === state[key];
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on);
    }
  }
  $("[data-width-out]").textContent = state.width.toLocaleString(lang === "en" ? "en-GB" : "de-DE");
  width.style.setProperty("--f", (state.width - width.min) / (widest - width.min));
}
const update = (change) => {
  Object.assign(state, change);
  write();
  show();
};
for (const key of ["category", "stands", "sort"]) for (const b of all(`[data-${key}-filter]`)) b.addEventListener("click", () => update({ [key]: b.dataset[`${key}Filter`] }));
search.addEventListener("input", () => update({ q: search.value }));
width.addEventListener("input", () => update({ width: Number(width.value) }));
$("[data-reset]").addEventListener("click", () => {
  search.value = "";
  width.value = widest;
  update({ q: "", category: "", stands: "", sort: "", width: widest });
  search.focus();
});
read();
show();
