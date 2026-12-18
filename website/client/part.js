// A part in 3D with its sizes: the view, the dimension line of the chosen size, the sliders, and the switch between sketch and body.
import { load, View } from "./viewer.js";

const lang = document.documentElement.lang;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const root = document.documentElement;
const number = (v) => Number(v).toLocaleString(lang === "en" ? "en-GB" : "de-DE", { maximumFractionDigits: 0 });

/**
 * Where a size can be seen on the part: [from, to, text, how far the line stands off]; null when a line would not explain it.
 * The names are the parameter names in the files.
 */
export function dimensionOf(id, p, values, view) {
  const { low, high } = view.box;
  const yaw = (view.yaw * Math.PI) / 180;
  const sx = Math.sin(yaw) < 0 ? -1 : 1;
  const sy = -Math.cos(yaw) < 0 ? -1 : 1;
  const off = 0.07 * Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
  const front = sy < 0 ? low[1] : high[1];
  const left = sx < 0 ? high[0] : low[0];
  const right = sx < 0 ? low[0] : high[0];
  const [mx, my] = [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2];
  const x = values[p.name];
  const text = `${number(x)} ${p.unit === "in" ? (lang === "en" ? "in" : "Zoll") : p.unit}`;
  const seat = values.Sitzhöhe ?? 0;
  const corner = id.startsWith("ecktisch");
  const toRight = id === "ecktisch-rechts";
  const table = corner || id.endsWith("tisch");
  const upright = (from, to) => [[left, front, from], [left, front, to], text, [-sx * off, 0, 0]];
  switch (p.name) {
    case "Breite":
    case "Länge":
      if (corner) return [[low[0], high[1], high[2]], [high[0], high[1], high[2]], text, [0, 0, off]];
      if (table) return [[mx - x / 2, front, high[2]], [mx + x / 2, front, high[2]], text, [0, 0, -off * 1.3]];
      return [[mx - x / 2, front, 0], [mx + x / 2, front, 0], text, [0, sy * off, 0]];
    case "Durchmesser":
      return [[mx - x / 2, my, high[2]], [mx + x / 2, my, high[2]], text, [0, 0, off * 1.6]];
    case "Sitzbreite":
      return [[mx - x / 2, high[1], seat], [mx + x / 2, high[1], seat], text, [0, off, 0]];
    case "Sitzdurchmesser":
      return [[mx - x / 2, my, seat], [mx + x / 2, my, seat], text, [0, 0, off * 1.4]];
    case "Kopfbreite":
      return [[mx - x / 2, low[1], values.Höhe], [mx + x / 2, low[1], values.Höhe], text, [0, 0, off]];
    case "Tiefe": {
      if (!corner) return [[right, my - x / 2, 0], [right, my + x / 2, 0], text, [sx * off, 0, 0]];
      const side = toRight ? low[0] : high[0];
      return [[side, high[1] - x, high[2]], [side, high[1], high[2]], text, [0, 0, off]];
    }
    case "Schenkel": {
      const start = high[1] - values.Tiefe;
      const side = toRight ? high[0] : low[0];
      return [[side, start, high[2]], [side, start - x, high[2]], text, [0, 0, off]];
    }
    case "Schenkeltiefe":
      return toRight ? [[high[0] - x, low[1], 0], [high[0], low[1], 0], text, [0, -off, 0]] : [[low[0], low[1], 0], [low[0] + x, low[1], 0], text, [0, -off, 0]];
    case "Höhe":
    case "Sitzhöhe":
    case "Bildmitte":
    case "Bodenabstand":
      return upright(0, x);
    case "Rückenhöhe":
    case "Armlehnenhöhe":
      return upright(seat, seat + x);
    case "Bildschirmdiagonale": {
      const conference = id === "konferenzbildschirm";
      if (!id.startsWith("monitor") && !conference) return null;
      const ratio = id === "monitor-ultrawide" ? [21, 9] : [16, 9];
      const unit = (x * 25.4) / Math.hypot(...ratio);
      const [w, h] = [(unit * ratio[0]) / 2, unit * ratio[1]];
      const z = conference ? values.Bildmitte - h / 2 : values.Bodenabstand;
      const y = conference ? -90 : id === "monitor" ? -30 : -60;
      return [[-w, y, z], [w, y, z + h], text, [0, 0, 0]];
    }
    default:
      return null;
  }
}

/** Draws one dimension line over the view. */
function drawDimension(stage, view, dimension) {
  const lines = stage.querySelector(".dims");
  const label = stage.querySelector(".labels span");
  let d = null;
  if (dimension) {
    const [from, to, text, off] = dimension;
    const moved = (p) => view.at(p[0] + off[0], p[1] + off[1], p[2] + off[2]);
    const [a, b, p, q] = [view.at(...from), view.at(...to), moved(from), moved(to)];
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length >= 8) {
      const e = [((q[0] - p[0]) / length) * 4, ((q[1] - p[1]) / length) * 4];
      const n = [-e[1], e[0]];
      const tick = (c) => `M${c[0] - n[0] - e[0]} ${c[1] - n[1] - e[1]}L${c[0] + n[0] + e[0]} ${c[1] + n[1] + e[1]}`;
      d = [`M${a}L${p}M${b}L${q}`, `M${p}L${q}`, tick(p) + tick(q)];
      label.textContent = text;
      label.style.left = `${(p[0] + q[0]) / 2}px`;
      label.style.top = `${(p[1] + q[1]) / 2}px`;
    }
  }
  label.hidden = !d;
  lines.innerHTML = d ? `<path class="ex" d="${d[0]}"/><path d="${d[1]}"/><path class="tk" d="${d[2]}"/>` : "";
}

function mount(stage) {
  const { part: id, only } = stage.dataset;
  const parameters = JSON.parse(stage.dataset.parameters);
  const starts = Object.fromEntries(parameters.map((p) => [p.name, p.value]));
  const sliders = [...document.querySelectorAll(`input[data-parameter]`)];
  const values = { ...starts };
  let active = only ?? null;
  let view;
  const write = (slider) => {
    slider.style.setProperty("--f", (slider.value - slider.min) / (slider.max - slider.min));
    const out = slider.closest(".sl").querySelector("[data-out]");
    out.textContent = number(slider.value);
  };
  const apply = () => view?.change(values);
  // the browser may bring back an old position of a slider after going back
  for (const s of sliders) {
    values[s.dataset.parameter] = Number(s.value);
    write(s);
    s.addEventListener("input", () => {
      values[s.dataset.parameter] = Number(s.value);
      active = s.dataset.parameter;
      write(s);
      apply();
    });
    s.addEventListener("focus", () => {
      active = s.dataset.parameter;
      apply();
    });
  }
  document.querySelector("[data-reset-sizes]")?.addEventListener("click", () => {
    Object.assign(values, starts);
    for (const s of sliders) {
      s.value = starts[s.dataset.parameter];
      write(s);
    }
    apply();
  });

  const outer = document.querySelector("[data-outer]");
  const seen = (p) => dimensionOf(id, p, values, view);
  try {
    view = new View(stage.querySelector("canvas"), {
      yaw: /stuhl|sessel/.test(id) ? 148 : -35,
      pitch: stage.dataset.stands === "table" ? 14 : 20,
      pad: innerWidth < 760 ? 1.36 : Number(stage.dataset.pad),
      drag: true,
      dark: () => root.dataset.theme === "dark",
      onFrame(v) {
        const chosen = parameters.find((p) => p.name === active) ?? parameters.find(seen);
        drawDimension(stage, v, chosen ? seen(chosen) : null);
        if (outer) outer.textContent = `${[0, 1, 2].map((k) => number(v.box.high[k] - v.box.low[k])).join(" × ")} mm`;
      },
    });
  } catch {
    stage.classList.add("flat"); // no WebGL 2: the picture of the part stays
    document.querySelector("[data-cuts]")?.setAttribute("hidden", "");
    return;
  }
  load(stage.dataset.geometry).then(
    (model) => {
      view.values = values;
      view.show(model, starts);
      stage.classList.add("ready");
    },
    () => stage.classList.add("flat"),
  );
  new MutationObserver(() => view.ask()).observe(root, { attributeFilter: ["data-theme"] });

  const cuts = [...document.querySelectorAll("[data-cut]")];
  for (const button of cuts) {
    button.addEventListener("click", () => {
      for (const b of cuts) {
        b.classList.toggle("on", b === button);
        b.setAttribute("aria-pressed", b === button);
      }
      const [from, to, start] = [view.cut, Number(button.dataset.cut), performance.now()];
      const step = (time) => {
        const f = calm ? 1 : Math.max(0, Math.min(1, (time - start) / 420));
        view.cut = from + (to - from) * (1 - (1 - f) ** 3);
        view.draw();
        if (f < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
}

// the view starts only when it comes near the window
const stage = document.querySelector("[data-part]");
if (stage) {
  const watch = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watch.disconnect();
      mount(stage);
    },
    { rootMargin: "400px" },
  );
  watch.observe(stage);
}
