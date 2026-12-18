// The page with every function: search with marked hits, areas, open and close, a link to each entry. All entries are already in the page.
const $ = (q, from = document) => from.querySelector(q);
const all = (q, from = document) => [...from.querySelectorAll(q)];
const page = $(".fpage");
const search = $("[data-search]");
const count = $("[data-count]");
const toggleAll = $("[data-all]");
const areas = all("[data-area]").map((element) => ({ element, id: element.dataset.area, rows: all(".fx", element) }));
const buttons = all("[data-area-filter]");

/** An entry with its texts as they stand in the page. */
function entryOf(head) {
  const note = $(`[id="${head.dataset.entry}-text"]`);
  return { head, id: head.dataset.entry, title: $(".fnt > span", head), keys: all("kbd", head), piece: $(".fq", head), note, paragraph: note && $("p", note) };
}
const rows = new Map();
const entries = new Map();
for (const area of areas) {
  for (const row of area.rows) {
    const [own, ...children] = all("[data-entry]", row).map(entryOf);
    rows.set(row, { own, children });
    for (const e of [own, ...children]) {
      for (const x of [e.title, e.paragraph, ...e.keys]) if (x) x.dataset.plain = x.textContent;
      e.text = [e.title, e.paragraph, ...e.keys].map((x) => x?.dataset.plain ?? "").join(" ").toLowerCase();
      entries.set(e.id, e);
    }
  }
}

let words = [];
let area = "";
let everything = false;
const isOpen = (e) => e.note && !e.note.hidden;
const matches = (e) => words.every((w) => e.text.includes(w));
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function marked(text) {
  if (!words.length) return escapeHtml(text);
  const hit = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return text.split(hit).map((part, i) => (i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part))).join("");
}
/** A piece of the description around the first hit, only while searching and only for closed entries. */
function piece(e) {
  const text = e.paragraph?.dataset.plain;
  if (!words.length || !text || isOpen(e) || words.every((w) => e.title.dataset.plain.toLowerCase().includes(w))) return "";
  const lower = text.toLowerCase();
  const first = Math.min(...words.map((w) => lower.indexOf(w)).filter((i) => i >= 0));
  if (!Number.isFinite(first)) return "";
  let from = Math.max(0, first - 40);
  let to = Math.min(text.length, first + 80);
  if (from) from = Math.min(first, text.indexOf(" ", from) + 1 || from);
  if (to < text.length) to = Math.max(first + 20, text.lastIndexOf(" ", to));
  return `${from ? "… " : ""}${marked(text.slice(from, to))}${to < text.length ? " …" : ""}`;
}
const write = (e) => {
  for (const x of [e.title, e.paragraph, ...e.keys]) if (x) x.innerHTML = marked(x.dataset.plain);
  e.piece.innerHTML = piece(e);
};
function open(e, yes) {
  if (!e.note) return;
  e.note.hidden = !yes;
  e.head.setAttribute("aria-expanded", yes);
  e.piece.innerHTML = piece(e);
}
const fill = (text, n) => text.replace("{n}", n);

function show() {
  let total = 0;
  const found = {};
  for (const a of areas) {
    let hits = 0;
    let visible = 0;
    for (const row of a.rows) {
      const { own, children } = rows.get(row);
      const ownHit = matches(own);
      let inside = 0;
      for (const c of children) {
        const hit = matches(c);
        c.head.parentElement.hidden = !hit;
        if (hit) inside += 1;
      }
      // a main entry without a hit of its own stays as the heading of its hits
      row.hidden = !ownHit && !inside;
      if (!row.hidden) visible += 1;
      hits += (ownHit ? 1 : 0) + inside;
      for (const e of [own, ...children]) write(e);
    }
    found[a.id] = hits;
    total += hits;
    a.element.hidden = !visible || (area !== "" && area !== a.id);
  }
  const shown = area ? found[area] : total;
  count.textContent = words.length ? (shown === 1 ? count.dataset.one : fill(count.dataset.hits, shown)) : fill(count.dataset.many, shown);
  $("[data-empty]").hidden = shown > 0;
  for (const b of buttons) {
    const id = b.dataset.areaFilter;
    b.classList.toggle("on", id === area);
    b.setAttribute("aria-pressed", id === area);
    $("i", b).textContent = id ? found[id] : total;
  }
}
function save() {
  const address = new URLSearchParams();
  if (search.value.trim()) address.set("q", search.value.trim());
  if (area) address.set("area", area);
  const text = address.toString();
  history.replaceState(null, "", text ? `?${text}` : location.pathname);
}
function setWords() {
  words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
}
function nameAll() {
  toggleAll.textContent = everything ? toggleAll.dataset.close : toggleAll.dataset.open;
}

/** Follows the part of the address behind "#": an area is filtered, an entry is opened and brought into view. */
function follow() {
  let id;
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    return; // a broken address shows the page as it is
  }
  if (areas.some((a) => a.id === id)) {
    area = id;
    show();
    return;
  }
  const entry = entries.get(id);
  if (!entry) return;
  area = "";
  search.value = "";
  setWords();
  open(entry, true);
  show();
  entry.head.scrollIntoView({ block: "center", behavior: "instant" });
  if (entry.note) entry.head.focus({ preventScroll: true });
}

page.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { entry, areaFilter, link } = button.dataset;
  if (entry) open(entries.get(entry), button.getAttribute("aria-expanded") !== "true");
  else if (areaFilter !== undefined) {
    area = areaFilter;
    show();
    save();
    const top = page.offsetTop - 72;
    if (scrollY > top) scrollTo({ top, behavior: "instant" });
  } else if (button === toggleAll) {
    everything = !everything;
    for (const e of entries.values()) open(e, everything);
    nameAll();
  } else if (link) {
    const address = `${location.origin}${location.pathname}#${link}`;
    const label = $("span", button);
    const before = label.textContent;
    try {
      await navigator.clipboard.writeText(address);
      label.textContent = button.dataset.done;
      setTimeout(() => (label.textContent = before), 1600);
    } catch {
      location.hash = link; // no access to the clipboard: the address bar shows the link
    }
  } else if (button.matches("[data-reset]")) {
    search.value = "";
    area = "";
    setWords();
    show();
    save();
    search.focus();
  }
});
let wait = 0;
search.addEventListener("input", () => {
  clearTimeout(wait);
  wait = setTimeout(() => {
    setWords();
    show();
    save();
  }, 90);
});
search.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !search.value) return;
  e.preventDefault();
  search.value = "";
  setWords();
  show();
  save();
});
addEventListener("hashchange", follow);

const address = new URLSearchParams(location.search);
search.value = address.get("q") ?? "";
area = areas.some((a) => a.id === address.get("area")) ? address.get("area") : "";
setWords();
nameAll();
if (words.length || area) show();
follow();
