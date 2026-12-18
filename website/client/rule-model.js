// The demonstration of "if" in formulas, without the page around it: the texts, the formula (read and calculated for real), the three models and
// their drawings, and what is to be seen at every moment of the loop. The numbers are the examples of the manual, section 7.12.
// Used by the build (the first picture is part of the page) and by rule.js in the browser.

/** Where the five steps start, in seconds, and the end of the loop. */
export const TIMES = [0, 1.2, 5, 8.2, 13, 16];

export const TEXTS = {
  head: ["Eine Regel, und das Regal baut sich um", "One rule, and the shelf rebuilds itself"],
  sub: [
    "Maße können in {product} Regeln folgen. Die Formel ist auf Deutsch und Englisch dieselbe: if(Bedingung; dann; sonst).",
    "Sizes in {product} can follow rules. The formula is the same in German and English: if(condition; then; else).",
  ],
  manual: ["Schritt für Schritt im Handbuch", "Step by step in the manual"],
  title: ["Parameter ändern", "Change parameters"],
  file: ["Datei", "File"],
  name: ["Name", "Name"],
  expression: ["Ausdruck", "Expression"],
  value: ["Wert", "Value"],
  sketch: ["Skizze", "Sketch"],
  body: ["3D-Ansicht", "3D view"],
  play: ["Vorführung abspielen", "Play the demonstration"],
  pause: ["Vorführung anhalten", "Pause the demonstration"],
  steps: ["Schritte der Vorführung", "Steps of the demonstration"],
  step: [["Maße", "Sizes"], ["Regel", "Rule"], ["Breiter", "Wider"], ["Zweite Regel", "Second rule"], ["Zurück", "Back"]],
  captions: [
    ["Die Maße sind schon da: Breite, Höhe, Rand und Steg.", "The sizes are already there: width, height, frame and divider."],
    ["Ein neuer Wert „Fächer“ bekommt eine Regel: ab 200 mm zwei Fächer, sonst eins.", "A new value “Compartments” gets a rule: two compartments from 200 mm, otherwise one."],
    ["In der Skizze wird aus 100 mm Breite 200 mm. Das Regal wird breiter, und ein Fach kommt dazu.", "In the sketch the width goes from 100 mm to 200 mm. The shelf gets wider, and a compartment is added."],
    ["Eine zweite Regel kommt davor: ab 300 mm drei Fächer.", "A second rule goes in front: three compartments from 300 mm."],
    ["Zurück auf 100 mm, und es ist wieder ein Fach.", "Back to 100 mm, and it is one compartment again."],
  ],
  slide: ["{w} selbst ändern", "Change the {w}"],
  any: ["Das geht mit jedem Maß und jedem Modell.", "This works with every size and every model."],
  other: ["Ein anderes Modell zeigen", "Show another model"],
  axes: [["R", "R"], ["H", "Bk"], ["O", "T"]],
  before: ["Vier Werte, mit denen Skizze und Körper rechnen.", "Four values the sketch and the body use."],
  typing: ["Enter übernimmt die Formel.", "Enter applies the formula."],
  is: ["{w} = {b} mm.", "{w} = {b} mm."],
  ask: ["Mindestens {x} mm?", "At least {x} mm?"],
  no: ["Nein.", "No."],
  yes: ["Ja, also {n}.", "Yes, so {n}."],
  none: ["Nein, also {n}.", "No, so {n}."],
};

export const fill = (text, values) => Object.entries(values).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), text);
const escapeHtml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------- the formula ----------

/** Reads a number, a number with mm, or if(name >= number mm; a; b), nested at will. Every node knows its place in the text. Throws when the text is not complete. */
export function read(text) {
  let i = 0;
  const gap = () => {
    while (text[i] === " ") i += 1;
  };
  const want = (c) => {
    gap();
    if (!text.startsWith(c, i)) throw new Error(`expected ${c} at ${i}`);
    i += c.length;
  };
  const number = () => {
    gap();
    const start = i;
    const m = /^\d+(\.\d+)?/.exec(text.slice(i));
    if (!m) throw new Error(`expected a number at ${i}`);
    i += m[0].length;
    const unit = /^ ?mm/.exec(text.slice(i));
    if (unit) i += unit[0].length;
    return { value: Number(m[0]), start, end: i };
  };
  const any = () => {
    gap();
    const start = i;
    if (!text.startsWith("if(", i)) return number();
    i += 3;
    gap();
    const from = i;
    const name = /^\p{L}+/u.exec(text.slice(i));
    if (!name) throw new Error(`expected a name at ${i}`);
    i += name[0].length;
    gap();
    const op = /^(>=|<=|<>|>|<|=)/.exec(text.slice(i));
    if (!op) throw new Error(`expected a comparison at ${i}`);
    i += op[0].length;
    const right = number();
    const to = i;
    want(";");
    const yes = any();
    want(";");
    const no = any();
    want(")");
    return { name: name[0], op: op[0], right, from, to, yes, no, start, end: i };
  };
  const out = any();
  gap();
  if (i < text.length) throw new Error(`text left at ${i}`);
  return out;
}

const COMPARE = { ">=": (a, b) => a >= b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, "<": (a, b) => a < b, "=": (a, b) => a === b, "<>": (a, b) => a !== b };

/** The result and the way to it: the conditions that were asked, and the place of the part that applies. */
export function run(tree, values) {
  const asked = [];
  let node = tree;
  while (node.op) {
    const ok = COMPARE[node.op](values[node.name], node.right.value);
    asked.push({ start: node.from, end: node.to, ok, limit: node.right.value });
    node = ok ? node.yes : node.no;
  }
  return { value: node.value, start: node.start, end: node.end, asked };
}

/** The text of a formula as HTML that never breaks between a number and its unit. */
export const formulaHtml = (s) =>
  escapeHtml(s)
    .replace(/(\d) mm/g, "$1&nbsp;mm")
    .replace(/ ((?:&gt;|&lt;|=)+) /g, "&nbsp;$1&nbsp;");

/** The formula with its asked conditions and the part that applies marked. */
export function marked(text, result) {
  const parts = [...result.asked.map((a) => ({ start: a.start, end: a.end, cls: a.ok ? "y" : "n" })), { start: result.start, end: result.end, cls: "take" }].sort((a, b) => a.start - b.start);
  let out = "";
  let at = 0;
  for (const p of parts) {
    out += `${formulaHtml(text.slice(at, p.start))}<span class="${p.cls}">${formulaHtml(text.slice(p.start, p.end))}</span>`;
    at = p.end;
  }
  return out + formulaHtml(text.slice(at));
}

// ---------- the sizes of the three models ----------

const SHELF = { height: 100, frame: 10, divider: 5, depth: 30, widest: 340 };
const LID = { width: 60, margin: 10, hole: 2.5, thickness: 3, longest: 240 };
const FLANGE = { hole: 3, edge: 12, thickness: 10, widest: 210 };

/** Left and right edge of every compartment of the shelf. */
export function compartments(width, count) {
  const inner = (width - 2 * SHELF.frame - (count - 1) * SHELF.divider) / count;
  return Array.from({ length: count }, (_, i) => [SHELF.frame + i * (inner + SHELF.divider), SHELF.frame + i * (inner + SHELF.divider) + inner]);
}
/** Centres of the screw holes of the lid. */
export const screwHoles = (length, count) => Array.from({ length: count }, (_, i) => [LID.margin + (i * (length - 2 * LID.margin)) / (count - 1), LID.width / 2]);
/** Centres of the holes of the flange around the origin. */
export function flangeHoles(diameter, count) {
  const r = diameter / 2 - FLANGE.edge;
  return Array.from({ length: count }, (_, i) => [Math.cos((i / count) * 2 * Math.PI) * r, Math.sin((i / count) * 2 * Math.PI) * r]);
}

// ---------- the drawings, in pixels, from the sizes ----------

const n1 = (v) => v.toFixed(1);
const points = (list) => list.map((p) => `${n1(p[0])} ${n1(p[1])}`).join("L");
const shape = (cls, list, extra = "") => `<path class="${cls}" d="M${points(list)}Z"${extra}/>`;
const opacity = (v) => ` opacity="${v.toFixed(2)}"`;
const dots = (list) => list.map((p) => `<circle class="pt" cx="${n1(p[0])}" cy="${n1(p[1])}" r="3.6"/>`).join("");
const ring = (x, y, r) => `M${n1(x - r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0Z`;
const ellipse = (cls, p, r, squash, extra = "") => `<ellipse class="${cls}" cx="${n1(p[0])}" cy="${n1(p[1])}" rx="${n1(r)}" ry="${n1(r * squash)}"${extra}/>`;

const TURN = (20 * Math.PI) / 180;
const CT = Math.cos(TURN);
const ST = Math.sin(TURN);
/** The 3D view keeps room for a body this deep, so its height suits all three models. */
const ROOM = 80;
const LIFT = SHELF.height * CT + ROOM * CT * ST;

/** Heights of the sketch and of the 3D view for a width. site.css reserves the same heights (.rv svg) before the script runs. */
export const heights = (width) => [
  Math.round((SHELF.height * (width - 66)) / SHELF.widest + 62),
  Math.round(((LIFT + SHELF.widest * ST * ST) * (width - 48)) / (SHELF.widest * CT + ROOM * ST) + 30),
];

/** The sketch: paper, axes, the lines of the model and its dimensions. o: scale k, place of the origin, lines(X, Z), across and up (the dimensions). */
function plan(width, f, o) {
  const h = heights(width)[0];
  const { k, ox, oz } = o;
  const X = (x) => ox + x * k;
  const Z = (z) => oz - z * k;
  let out = "";
  for (let i = -Math.ceil(ox / k / 10); X(i * 10) < width; i += 1) out += `<path class="g${i % 5 ? "" : " m"}" d="M${n1(X(i * 10))} 0V${h}"/>`;
  for (let i = -Math.ceil((h - oz) / k / 10); Z(i * 10) > 0; i += 1) out += `<path class="g${i % 5 ? "" : " m"}" d="M0 ${n1(Z(i * 10))}H${width}"/>`;
  out += `<path class="ax" d="M0 ${n1(oz)}H${width}"/><path class="az" d="M${n1(ox)} 0V${h}"/>${o.lines(X, Z)}`;
  const [from, to, level] = o.across;
  const base = Z(level);
  const y = h - 20;
  const x1 = X(from);
  const x2 = X(to);
  const mid = (x1 + x2) / 2;
  const word = o.sign + Math.round(f.size);
  const half = word.length * 4.6 + 6;
  const arrow = (x, yy, dx, dy) => `M${n1(x + dx * 8 - dy * 3.2)} ${n1(yy + dy * 8 - dx * 3.2)}L${n1(x)} ${n1(yy)}L${n1(x + dx * 8 + dy * 3.2)} ${n1(yy + dy * 8 + dx * 3.2)}Z`;
  out += `<path class="dm" d="M${n1(x1)} ${n1(base + 5)}V${y + 5}M${n1(x2)} ${n1(base + 5)}V${y + 5}M${n1(x1)} ${y}H${n1(mid - half)}M${n1(mid + half)} ${y}H${n1(x2)}"/>`;
  out += `<path class="da" d="${arrow(x1, y, 1, 0)}${arrow(x2, y, -1, 0)}"/>`;
  if (o.up) {
    const u = X(0);
    const top = Z(o.up);
    const m = Z(o.up / 2);
    out += `<path class="dm" d="M${n1(u - 5)} ${n1(top)}H${n1(u - 29)}M${n1(u - 5)} ${n1(oz)}H${n1(u - 29)}M${n1(u - 24)} ${n1(top)}V${n1(m - 10)}M${n1(u - 24)} ${n1(m + 10)}V${n1(oz)}"/>`;
    out += `<path class="da" d="${arrow(u - 24, top, 0, 1)}${arrow(u - 24, oz, 0, -1)}"/><text x="${n1(u - 24)}" y="${n1(m + 5)}">${o.up}</text>`;
  }
  if (f.field === null) return `${out}<text x="${n1(mid)}" y="${y + 5}">${word}</text>`;
  const caret = f.selected ? "" : '<tspan class="ca">|</tspan>';
  const selection = f.selected ? `<rect class="fs" x="${n1(mid - 31)}" y="${y - 9}" width="28" height="18"/>` : "";
  return `${out}<rect class="fb" x="${n1(mid - 41)}" y="${y - 14}" width="82" height="28" rx="4"/>${selection}<text class="ft2" x="${n1(mid - 30)}" y="${y + 5}">${f.field}${caret}</text><text class="fu" x="${n1(mid + 24)}" y="${y + 5}">mm</text>`;
}

/** The 3D view as in the program: floor with grid and origin axes, the body, the axis navigator in the corner. o: scale k, place of the origin, tilt, solid(at, squash). */
function room(width, o, axes) {
  const cp = Math.cos(o.tilt);
  const sp = Math.sin(o.tilt);
  const at = (x, y, z) => [o.x + (x * CT + y * ST) * o.k, o.y - (z * cp + (y * CT - x * ST) * sp) * o.k];
  const far = 900;
  let out = "";
  for (let i = -18; i <= 30; i += 1) {
    out += `<path class="g${i % 5 ? "" : " m"}" d="M${points([at(i * 20, -far, 0), at(i * 20, far, 0)])}M${points([at(-far, i * 20, 0), at(far, i * 20, 0)])}"/>`;
  }
  out += `<path class="ax" d="M${points([at(-far, 0, 0), at(far, 0, 0)])}"/><path class="ay" d="M${points([at(0, -far, 0), at(0, far, 0)])}"/>${o.solid(at, sp)}`;
  const g = width < 420 ? 0.72 : 1;
  const nx = width - 40 * g;
  const ny = 40 * g;
  const arm = 25 * g;
  const ends = [["x", CT, -ST * 0.42, axes[0]], ["y", ST, CT * 0.42, axes[1]], ["z", 0, 0.9, axes[2]]];
  for (const [axis, ax, ay] of ends) {
    out += `<path class="n${axis}" d="M${nx} ${ny}l${n1(ax * arm)} ${n1(-ay * arm)}"/><circle class="n${axis} r" cx="${n1(nx - ax * arm)}" cy="${n1(ny + ay * arm)}" r="${5 * g}"/>`;
  }
  for (const [axis, ax, ay, letter] of ends) {
    const x = nx + ax * arm;
    const y = ny - ay * arm;
    out += `<circle class="n${axis} d" cx="${n1(x)}" cy="${n1(y)}" r="${9.5 * g}"/><text class="nt${g < 1 ? " small" : ""}" x="${n1(x)}" y="${n1(y + 4 * g)}">${letter}</text>`;
  }
  return out;
}

/** A round hole seen from above: the wall of the hole, and through it the ground. */
const holeSeen = (id, p, r, squash, depth) => `<clipPath id="${id}">${ellipse("", p, r, squash)}</clipPath>${ellipse("ri", p, r, squash)}<g clip-path="url(#${id})">${ellipse("in", [p[0], p[1] + depth], r, squash)}</g>`;

const shelf = {
  id: "shelf",
  name: ["Regal", "Shelf"],
  min: 80,
  max: SHELF.widest,
  start: 100,
  size: ["Breite", "Width"],
  rows: [[["Höhe", "Height"], SHELF.height], [["Rand", "Frame"], SHELF.frame], [["Steg", "Divider"], SHELF.divider]],
  count: ["Fächer", "Compartments"],
  formula: (size) => `if(${size} >= 300 mm; 3; if(${size} >= 200 mm; 2; 1))`,
  caption: ["Dieselbe Formel rechnet mit, während du ziehst.", "The same formula keeps calculating while you drag."],
  picture: ["Regal, {b} mm breit, Fächer: {n}", "Shelf, {b} mm wide, compartments: {n}"],
  sketch(width, f, flash) {
    const H = SHELF.height;
    const cells = compartments(f.size, f.count);
    return plan(width, f, {
      k: (width - 66) / SHELF.widest,
      ox: 46,
      oz: heights(width)[0] - 44,
      sign: "",
      across: [0, f.size, 0],
      up: H,
      lines(X, Z) {
        const box = (a, b, low, high) => [[X(a), Z(low)], [X(b), Z(low)], [X(b), Z(high)], [X(a), Z(high)]];
        const outer = box(0, f.size, 0, H);
        const [low, high] = [SHELF.frame, H - SHELF.frame];
        let out = `<path class="sk" data-holes="${cells.length}" fill-rule="evenodd" d="M${points(outer)}Z${cells.map((c) => `M${points(box(c[0], c[1], low, high))}Z`).join("")}"/>`;
        if (flash > 0) for (const c of cells.slice(1)) out += shape("new", box(c[0] - SHELF.divider, c[0], low, high), opacity(flash));
        return out + dots(outer);
      },
    });
  },
  body(width, f, flash, id, axes) {
    const b = f.size;
    const H = SHELF.height;
    const D = SHELF.depth;
    const [low, high] = [SHELF.frame, H - SHELF.frame];
    const cells = compartments(b, f.count);
    const k = (width - 48) / (SHELF.widest * CT + ROOM * ST);
    const solid = (at) => {
      const front = (c) => [at(c[0], 0, low), at(c[1], 0, low), at(c[1], 0, high), at(c[0], 0, high)];
      let out = shape("sdw", [at(0, 0, 0), at(b, 0, 0), at(b + 26, D * 0.3, 0), at(b + 26, D * 1.6, 0), at(b, D, 0), at(0, D, 0)]);
      out += shape("to", [at(0, 0, H), at(b, 0, H), at(b, D, H), at(0, D, H)]) + shape("ri", [at(b, 0, 0), at(b, D, 0), at(b, D, H), at(b, 0, H)]);
      cells.forEach((c, i) => {
        const floor = shape("fl", [at(c[0], 0, low), at(c[1], 0, low), at(c[1], D, low), at(c[0], D, low)]);
        const side = shape("ri", [at(c[0], 0, low), at(c[0], D, low), at(c[0], D, high), at(c[0], 0, high)]);
        out += `<clipPath id="${id}${i}"><path d="M${points(front(c))}Z"/></clipPath><g clip-path="url(#${id}${i})">${shape("in", front(c))}${floor}${side}</g>`;
      });
      out += `<path class="vfr" fill-rule="evenodd" d="M${points([at(0, 0, 0), at(b, 0, 0), at(b, 0, H), at(0, 0, H)])}Z${cells.map((c) => `M${points(front(c))}Z`).join("")}"/>`;
      if (flash > 0) for (const c of cells.slice(1)) out += shape("new", front([c[0] - SHELF.divider, c[0]]), opacity(flash));
      return out;
    };
    return room(width, { k, x: 24, y: 15 + LIFT * k, tilt: TURN, solid }, axes);
  },
};

const lid = {
  id: "lid",
  name: ["Deckel", "Lid"],
  min: 80,
  max: LID.longest,
  start: 100,
  size: ["Länge", "Length"],
  rows: [[["Rand", "Frame"], LID.margin]],
  count: ["Schrauben", "Screws"],
  formula: (size) => `if(${size} >= 200 mm; 4; if(${size} >= 120 mm; 3; 2))`,
  caption: ["Ein kurzer Deckel bekommt zwei Schrauben, ab 120 mm drei, ab 200 mm vier.", "A short lid gets two screws, three from 120 mm, four from 200 mm."],
  picture: ["Deckel, {b} mm lang, Schrauben: {n}", "Lid, {b} mm long, screws: {n}"],
  sketch(width, f, flash) {
    const h = heights(width)[0];
    const k = Math.min((width - 90) / LID.longest, (h - 62) / 80);
    const holes = screwHoles(f.size, f.count);
    return plan(width, f, {
      k,
      ox: Math.max(46, (width - LID.longest * k) / 2),
      oz: h - 44,
      sign: "",
      across: [0, f.size, 0],
      up: LID.width,
      lines(X, Z) {
        const outer = [[X(0), Z(0)], [X(f.size), Z(0)], [X(f.size), Z(LID.width)], [X(0), Z(LID.width)]];
        let out = `<path class="sk" data-holes="${holes.length}" fill-rule="evenodd" d="M${points(outer)}Z${holes.map((p) => ring(X(p[0]), Z(p[1]), LID.hole * k)).join("")}"/>`;
        if (flash > 0) out += holes.map((p) => `<path class="new" d="${ring(X(p[0]), Z(p[1]), 5 * k)}"${opacity(flash)}/>`).join("");
        return out + dots(outer);
      },
    });
  },
  body(width, f, flash, id, axes) {
    const b = f.size;
    const h = heights(width)[1];
    const tilt = (32 * Math.PI) / 180;
    const [cp, sp] = [Math.cos(tilt), Math.sin(tilt)];
    const [W, T] = [LID.width, LID.thickness];
    const k = Math.min((width - 130) / (LID.longest * CT + W * ST), (h - 34) / (T * cp + (W * CT + LID.longest * ST) * sp));
    const solid = (at) => {
      let out = shape("sdw", [at(0, 0, 0), at(b, 0, 0), at(b + 5, 5, 0), at(b + 5, W + 5, 0), at(b, W, 0), at(0, W, 0)]);
      out += shape("vfr", [at(0, 0, 0), at(b, 0, 0), at(b, 0, T), at(0, 0, T)]) + shape("ri", [at(b, 0, 0), at(b, W, 0), at(b, W, T), at(b, 0, T)]);
      out += shape("to", [at(0, 0, T), at(b, 0, T), at(b, W, T), at(0, W, T)]);
      screwHoles(b, f.count).forEach((p, i) => {
        const q = at(p[0], p[1], T);
        out += holeSeen(`${id}${i}`, q, LID.hole * k, sp, T * cp * k);
        if (flash > 0) out += ellipse("new", q, LID.hole * k * 2, sp, opacity(flash));
      });
      return out;
    };
    return room(width, { k, x: (width - (LID.longest * CT + W * ST) * k) / 2, y: h / 2 + ((W * CT - LID.longest * ST) / 2) * sp * k, tilt, solid }, axes);
  },
};

const flange = {
  id: "flange",
  name: ["Flansch", "Flange"],
  min: 50,
  max: FLANGE.widest,
  start: 60,
  size: ["Durchmesser", "Diameter"],
  rows: [],
  count: ["Löcher", "Holes"],
  formula: (size) => `if(${size} >= 150 mm; 8; if(${size} >= 80 mm; 6; 4))`,
  caption: ["Vier Löcher, ab 80 mm Durchmesser sechs, ab 150 mm acht. Immer gleichmäßig verteilt.", "Four holes, six from 80 mm diameter, eight from 150 mm. Always evenly spaced."],
  picture: ["Flansch, {b} mm Durchmesser, Löcher: {n}", "Flange, {b} mm diameter, holes: {n}"],
  sketch(width, f, flash) {
    const k = (heights(width)[0] - 62) / FLANGE.widest;
    const holes = flangeHoles(f.size, f.count);
    return plan(width, f, {
      k,
      ox: width / 2,
      oz: 14 + (FLANGE.widest / 2) * k,
      sign: "Ø ",
      across: [-f.size / 2, f.size / 2, 0],
      lines(X, Z) {
        let out = `<path class="sk" data-holes="${holes.length}" fill-rule="evenodd" d="${ring(X(0), Z(0), (f.size / 2) * k)}${holes.map((p) => ring(X(p[0]), Z(p[1]), FLANGE.hole * k)).join("")}"/>`;
        if (flash > 0) out += holes.map((p) => `<path class="new" d="${ring(X(p[0]), Z(p[1]), 5.5 * k)}"${opacity(flash)}/>`).join("");
        return out + dots([[X(0), Z(0)]]);
      },
    });
  },
  body(width, f, flash, id, axes) {
    const h = heights(width)[1];
    const tilt = (36 * Math.PI) / 180;
    const [cp, sp] = [Math.cos(tilt), Math.sin(tilt)];
    const T = FLANGE.thickness;
    const k = Math.min((width - 130) / FLANGE.widest, (h - 30) / (FLANGE.widest * sp + T * cp));
    const solid = (at) => {
      const r = (f.size / 2) * k;
      const top = at(0, 0, T);
      const d = T * cp * k;
      let out = `<ellipse class="sdw" cx="${n1(top[0] + 10)}" cy="${n1(top[1] + d + 5)}" rx="${n1(r * 1.03)}" ry="${n1(r * sp * 1.04)}"/>`;
      out += `<path class="vfr" d="M${n1(top[0] - r)} ${n1(top[1])}v${n1(d)}a${n1(r)} ${n1(r * sp)} 0 0 0 ${n1(2 * r)} 0v${n1(-d)}Z"/>${ellipse("to", top, r, sp)}`;
      flangeHoles(f.size, f.count).forEach((p, i) => {
        const q = at(p[0], p[1], T);
        out += holeSeen(`${id}${i}`, q, FLANGE.hole * k, sp, d);
        if (flash > 0) out += ellipse("new", q, FLANGE.hole * k * 1.8, sp, opacity(flash));
      });
      return out;
    };
    return room(width, { k, x: width / 2, y: h / 2 + (T / 2) * cp * k, tilt, solid }, axes);
  },
};

export const MODELS = [shelf, lid, flange];

/** What the rule of a model gives for a size. */
export const resultOf = (model, size, lang = 0) => run(read(model.formula(model.size[lang])), { [model.size[lang]]: size });

// ---------- what is to be seen at a time ----------

export const share = (t, from, to) => Math.max(0, Math.min(1, (t - from) / (to - from)));
export const ease = (x) => x * x * (3 - 2 * x);

/**
 * The shelf at second t of the loop: step, size (the width), row (the new line is there), name and text (the formula being typed) with its caret, or
 * formula (the one in force); field and selected: the input at the dimension; fade: how visible the new line is.
 */
export function moment(t, lang) {
  const size = shelf.size[lang];
  const name = shelf.count[lang];
  const first = `if(${size} >= 200 mm; 2; 1)`;
  const front = `if(${size} >= 300 mm; 3; `;
  const typed = (s, from, to) => s.slice(0, Math.round(share(t, from, to) * s.length));
  const f = { step: 0, size: 100, row: t >= TIMES[1], name, text: null, caret: 0, formula: null, field: null, selected: false, fade: 1 };
  while (f.step < 4 && t >= TIMES[f.step + 1]) f.step += 1;
  // the field opens, the number is typed, Enter, the width follows
  const change = (from, to, start) => {
    if (t >= start && t < start + 0.8) {
      f.selected = t < start + 0.25;
      f.field = f.selected ? String(from) : typed(String(to), start + 0.1, start + 0.6);
    }
    if (t >= start + 0.8) f.size = from + (to - from) * ease(share(t, start + 0.8, start + 1.6));
  };
  if (t < 4) {
    f.name = typed(name, 1.25, 1.7);
    f.text = typed(first, 1.9, 3.8);
    f.caret = t < 1.8 ? -1 : f.text.length;
  } else if (t < 8.4) f.formula = first;
  else if (t < 10.1) {
    const before = typed(front, 8.5, 9.8);
    const after = t >= 9.95 ? ")" : "";
    f.text = before + first + after;
    f.caret = after ? f.text.length : before.length;
  } else f.formula = shelf.formula(size);
  change(100, 200, 5.2);
  if (t >= 10.3) change(200, 300, 10.3);
  if (t >= 13.1) change(300, 100, 13.1);
  if (t > 15.6) f.fade = 1 - share(t, 15.6, TIMES[5]);
  return f;
}

/** A model at a size, with its rule in force. */
export const still = (model, size, lang) => ({ step: -1, size, row: true, name: model.count[lang], text: null, caret: 0, formula: model.formula(model.size[lang]), field: null, selected: false, fade: 1 });

/** Everything the page shows for a moment of a model: the parts of the table, the note and the caption as HTML. Adds the count to the moment. */
export function describe(model, f, lang, t = 0) {
  const word = model.size[lang];
  const size = Math.round(f.size);
  const result = f.formula ? run(read(f.formula), { [word]: size }) : null;
  // while the second rule is typed, the first one still applies
  const before = !result && f.row && t > 8 ? run(read(`if(${word} >= 200 mm; 2; 1)`), { [word]: size }) : null;
  f.count = result?.value ?? before?.value ?? 1;
  const editing = f.row && f.text !== null;
  const caret = "<s></s>";
  let expression = "";
  let note = TEXTS.before[lang];
  if (editing) {
    if (f.caret >= 0) expression = formulaHtml(f.text.slice(0, f.caret)) + caret + formulaHtml(f.text.slice(f.caret));
    note = TEXTS.typing[lang];
  } else if (f.row) {
    expression = marked(f.formula, result);
    const answers = result.asked.map((a, i) => {
      const answer = a.ok ? TEXTS.yes : i === result.asked.length - 1 ? TEXTS.none : TEXTS.no;
      return `<span>${fill(TEXTS.ask[lang], { x: a.limit })} ${fill(answer[lang], { n: result.value })}</span>`;
    });
    note = `${fill(TEXTS.is[lang], { w: word, b: size })} ${answers.join(" ")}`;
  }
  return {
    size: String(size),
    name: f.row ? f.name + (editing && f.caret === -1 ? caret : "") : "",
    expression,
    value: result ? String(result.value) : "",
    note,
    caption: f.step < 0 ? model.caption[lang] : TEXTS.captions[f.step][lang],
    picture: fill(model.picture[lang], { n: f.count, b: size }),
    editing,
  };
}
