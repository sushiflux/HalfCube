// Brings the demonstration of "if" to life: plays the loop while it is in view, steps, the slider and the other two models.
import { icon } from "./icons.js";
import { describe, ease, fill, heights, MODELS, moment, share, still, TEXTS, TIMES } from "./rule-model.js";

function mount(box) {
  const lang = document.documentElement.lang === "en" ? 1 : 0;
  const t = (pair) => pair[lang];
  const $ = (q) => box.querySelector(q);
  const all = (q) => [...box.querySelectorAll(q)];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sketch = $("[data-rule-sketch]");
  const body = $("[data-rule-body]");
  const row = $('[data-row="count"]');
  const play = $("[data-rule-play]");
  const slider = $("[data-rule-size]");
  const steps = all("[data-rule-step]");
  const buttons = all("[data-rule-model]");
  const axes = TEXTS.axes.map(t);
  const shown = new Map();
  const put = (element, html) => {
    if (shown.get(element) === html) return;
    element.innerHTML = html;
    shown.set(element, html);
  };
  let model = MODELS[0];
  let now = 0;
  let playing = false;
  let wanted = !calm; // the visitor has not stopped it
  let byHand = false; // the slider decides, not the loop
  let last = 0;
  let count = 1;
  let lit = 0; // since when the new parts shine
  let sweep = 0; // since when a newly chosen model runs through its sizes
  let frame = 0;
  let widths = [0, 0];

  function paint() {
    const f = byHand ? still(model, Number(slider.value), lang) : moment(now, lang);
    const d = describe(model, f, lang, now);
    const time = performance.now();
    if (f.count !== count) {
      lit = f.count > count && !calm ? time : 0;
      count = f.count;
    }
    const flash = lit ? Math.max(0, 1 - (time - lit) / 1100) : 0;
    if (!flash) lit = 0;
    sketch.innerHTML = model.sketch(widths[0], f, flash);
    body.innerHTML = model.body(widths[1], f, flash, "rule-", axes);
    for (const picture of [sketch, body]) picture.setAttribute("aria-label", d.picture);
    put($('[data-row="size"] i'), d.size);
    row.style.opacity = f.fade;
    row.classList.toggle("off", !f.row);
    row.classList.toggle("edit", d.editing);
    put(row.children[0], d.name);
    put(row.children[1], d.expression);
    put(row.children[2], d.value);
    put($("[data-rule-note]"), d.note);
    $("[data-rule-caption]").textContent = d.caption;
    steps.forEach((b, i) => {
      const current = i === f.step;
      b.setAttribute("aria-current", current ? "step" : "false");
      b.style.setProperty("--p", current ? (playing ? share(now, TIMES[i], TIMES[i + 1]).toFixed(3) : 1) : 0);
    });
    if (!byHand) slider.value = Math.round(f.size);
    slider.style.setProperty("--f", (slider.value - model.min) / (model.max - model.min));
    $("[data-rule-out]").textContent = slider.value;
  }

  /** Shows a model: its parameters in the table, its range at the slider, its name on the tab of the document. */
  function show(next) {
    model = next;
    sweep = 0;
    lit = 0;
    const word = t(model.size);
    const label = fill(t(TEXTS.slide), { w: lang ? word.toLowerCase() : word });
    slider.min = model.min;
    slider.max = model.max;
    slider.value = model.start;
    slider.setAttribute("aria-label", label);
    $("[data-rule-label]").textContent = label;
    $("[data-rule-min]").textContent = model.min;
    $("[data-rule-max]").textContent = model.max;
    $("[data-rule-tab]").textContent = t(model.name);
    put($('[data-row="size"] b'), word);
    all("[data-row=fixed]").forEach((line, i) => {
      const entry = model.rows[i];
      line.classList.toggle("none", !entry);
      put(line.children[0], entry ? t(entry[0]) : "");
      put(line.children[1], entry ? `${String(entry[1])} mm` : "");
      put(line.children[2], entry ? String(entry[1]) : "");
    });
    const start = still(model, model.start, lang);
    describe(model, start, lang);
    count = start.count;
    buttons.forEach((b, i) => {
      b.classList.toggle("on", MODELS[i] === model);
      b.setAttribute("aria-pressed", MODELS[i] === model);
    });
  }

  function label() {
    put(play, icon(playing ? "pause" : "play"));
    play.setAttribute("aria-label", t(playing ? TEXTS.pause : TEXTS.play));
    play.title = t(playing ? TEXTS.pause : TEXTS.play);
  }
  function tick(time) {
    frame = 0;
    if (playing) {
      now = (now + Math.max(0, Math.min(0.1, (time - last) / 1000))) % TIMES[5];
      last = time;
    }
    if (sweep) {
      const x = share(time, sweep, sweep + 3600);
      slider.value = Math.round(model.start + (model.max - model.start) * ease(x));
      if (x === 1) sweep = 0;
    }
    paint();
    if (playing || lit || sweep) frame = requestAnimationFrame(tick);
  }
  function wake() {
    last = performance.now();
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function run(on) {
    playing = on;
    if (on) {
      if (model !== MODELS[0]) show(MODELS[0]);
      byHand = false;
      wake();
    } else paint();
    label();
  }
  function resize() {
    const next = [sketch, body].map((s) => Math.round(s.parentElement.clientWidth));
    if (!next[0] || (next[0] === widths[0] && next[1] === widths[1])) return;
    widths = next;
    [sketch, body].forEach((s, i) => s.setAttribute("viewBox", `0 0 ${next[i]} ${heights(next[i])[i]}`));
    paint();
  }

  show(MODELS[0]);
  if (calm) now = TIMES[3] - 0.05;
  play.hidden = calm;
  label();
  resize();
  new ResizeObserver(resize).observe($(".rv"));
  if (!calm) {
    new IntersectionObserver(
      (entries) => {
        const visible = entries.at(-1).isIntersecting;
        if (visible && wanted && !playing) run(true);
        if (!visible && playing) run(false);
      },
      { threshold: 0.35 },
    ).observe($(".rg"));
  }
  play.addEventListener("click", () => {
    wanted = !playing;
    if (wanted && byHand) now = 0;
    sweep = 0;
    run(wanted);
  });
  steps.forEach((b, i) => {
    b.addEventListener("click", () => {
      if (model !== MODELS[0]) show(MODELS[0]);
      sweep = 0;
      byHand = false;
      now = playing ? TIMES[i] : TIMES[i + 1] - (i === 4 ? 0.45 : 0.05);
      paint();
      if (playing || lit) wake();
    });
  });
  slider.addEventListener("input", () => {
    byHand = true;
    wanted = false;
    playing = false;
    sweep = 0;
    label();
    paint();
    if (lit) wake();
  });
  // another model runs once from small to large, so the rule is seen at work; with reduced motion it stands still at its start
  buttons.forEach((b, i) => {
    b.addEventListener("click", () => {
      wanted = false;
      playing = false;
      byHand = true;
      show(MODELS[i]);
      label();
      paint();
      if (calm) return;
      sweep = performance.now() + 500;
      wake();
    });
  });
}

const box = document.querySelector("#rule");
if (box) mount(box);
