// What every page needs: menu, light and dark, the remembered language, the thin scroll bar; and on the start page the cut and the six close-ups.
const root = document.documentElement;
const $ = (q) => document.querySelector(q);
const all = (q) => [...document.querySelectorAll(q)];
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const remember = (key, value) => {
  try {
    localStorage.setItem(`halfcube-${key}`, value);
  } catch {
    // storage is switched off: the choice holds for this page only
  }
};

// ---------- light and dark, language ----------
const themeButtons = all("[data-theme-button]");
// the links to the demo hand over the light or dark view, as the language they already carry
const demoLinks = all('a[href*="demo/index.html"]');
function handOverTheme() {
  for (const a of demoLinks) a.setAttribute("href", `${a.getAttribute("href").split("&mode=")[0]}&mode=${root.dataset.theme}`);
}
handOverTheme();
function nameTheme() {
  for (const b of themeButtons) {
    const label = root.dataset.theme === "dark" ? b.dataset.light : b.dataset.dark;
    b.setAttribute("aria-label", label);
    b.title = label;
  }
}
nameTheme();
for (const b of themeButtons) {
  b.addEventListener("click", () => {
    root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
    remember("theme", root.dataset.theme);
    nameTheme();
    handOverTheme();
  });
}
for (const link of all("[data-language]")) {
  link.addEventListener("click", () => {
    remember("language", link.dataset.language);
    link.hash = location.hash; // the same place in the other language
  });
}

// ---------- menu on narrow windows ----------
const menu = $("[data-menu]");
const drawer = $(".drawer");
const openMenu = (open) => {
  drawer.hidden = !open;
  menu.setAttribute("aria-expanded", open);
};
menu?.addEventListener("click", () => openMenu(drawer.hidden));
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !drawer || drawer.hidden) return;
  openMenu(false);
  menu.focus();
});

// ---------- the start page: the cut between sketch and body ----------
const hero = $(".hero");
if (hero) {
  const grip = $(".grip");
  let x = 100;
  let held = false;
  let since = 0;
  const rest = innerWidth <= 1000 ? 52 : 63;
  const set = (value) => {
    x = Math.max(0, Math.min(100, value));
    hero.style.setProperty("--x", `${x}%`);
    grip.setAttribute("aria-valuenow", Math.round(x));
  };
  const open = (time) => {
    if (!since) return;
    const f = Math.max(0, Math.min(1, (time - since) / 1500));
    set(100 + (rest - 100) * (1 - (1 - f) ** 3));
    if (f < 1) requestAnimationFrame(open);
    else since = 0;
  };
  const follow = (e) => {
    const b = hero.getBoundingClientRect();
    since = 0;
    set(((e.clientX - b.left) / b.width) * 100);
  };
  if (calm) set(rest);
  else {
    set(100);
    setTimeout(() => {
      if (held || x !== 100) return;
      since = performance.now();
      requestAnimationFrame(open);
    }, 450);
  }
  hero.addEventListener("pointerdown", (e) => {
    if (e.button || e.target.closest(".say") || (e.pointerType === "touch" && !e.target.closest(".grip"))) return;
    held = true;
    follow(e);
    hero.setPointerCapture(e.pointerId);
  });
  hero.addEventListener("pointermove", (e) => {
    if (held) follow(e);
  });
  for (const name of ["pointerup", "pointercancel"]) hero.addEventListener(name, () => (held = false));
  grip.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -2, ArrowDown: -2, ArrowRight: 2, ArrowUp: 2, Home: -100, End: 100 }[e.key];
    if (!step) return;
    e.preventDefault();
    since = 0;
    set(x + step);
  });
}

// ---------- the start page: six close-ups ----------
const tabs = all("[data-tab]");
const panels = all("[data-panel]");
function choose(tab) {
  for (const b of tabs) {
    b.setAttribute("aria-selected", b === tab);
    b.tabIndex = b === tab ? 0 : -1;
  }
  for (const p of panels) p.hidden = p.dataset.panel !== tab.dataset.tab;
}
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => choose(tab));
  tab.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = tabs[(i + step + tabs.length) % tabs.length];
    choose(next);
    next.focus();
  });
});

// ---------- thin scroll bar over the content ----------
const thumb = document.createElement("div");
thumb.className = "thumb";
thumb.setAttribute("aria-hidden", "true");
document.body.append(thumb);
let hide = 0;
let grabbed = null;
const range = () => root.scrollHeight - innerHeight;
function place() {
  const share = innerHeight / root.scrollHeight;
  thumb.hidden = share > 0.995;
  if (thumb.hidden) return;
  const height = Math.max(40, share * innerHeight);
  thumb.style.height = `${height}px`;
  thumb.style.transform = `translateY(${(scrollY / range()) * (innerHeight - height)}px)`;
}
function showThumb() {
  place();
  thumb.classList.add("on");
  clearTimeout(hide);
  hide = setTimeout(() => thumb.classList.remove("on"), 900);
}
addEventListener("scroll", showThumb, { passive: true });
addEventListener("resize", place);
new ResizeObserver(place).observe(document.body);
thumb.addEventListener("pointerdown", (e) => {
  grabbed = [e.clientY, scrollY];
  thumb.setPointerCapture(e.pointerId);
  e.preventDefault();
});
thumb.addEventListener("pointermove", (e) => {
  if (grabbed) scrollTo({ top: grabbed[1] + ((e.clientY - grabbed[0]) / (innerHeight - thumb.offsetHeight)) * range(), behavior: "instant" });
});
for (const name of ["pointerup", "pointercancel"]) thumb.addEventListener(name, () => (grabbed = null));
place();
