// Small 3D view of a part (WebGL 2, no library): its real bodies and edges, left of a cut as a sketch, right of it as a body.
// Sizes follow the parameters: every point moves on a straight line between the states the engine calculated for the website.

const loaded = new Map();

/** Two planes of bytes (low, high) back to 16-bit numbers. */
function joinPlanes(bytes, signed) {
  const n = bytes.length / 2;
  const out = signed ? new Int16Array(n) : new Uint16Array(n);
  for (let i = 0; i < n; i += 1) out[i] = bytes[i] | (bytes[n + i] << 8);
  return out;
}

/** Unpacks a geometry file: length of the head (32 bits), the head as JSON, the numbers as gzip. */
export async function unpack(buffer) {
  const length = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  const stream = new Blob([new Uint8Array(buffer, 4 + length)]).stream().pipeThrough(new DecompressionStream("gzip"));
  const all = new Uint8Array(await new Response(stream).arrayBuffer());
  const block = (key) => all.slice(head.blocks[key][0], head.blocks[key][0] + head.blocks[key][1]);
  const points = (key) => {
    const steps = joinPlanes(block(key), true);
    for (let i = 3; i < steps.length; i += 1) steps[i] += steps[i - 3];
    return Float32Array.from(steps, (v) => v / head.q);
  };
  return {
    points: points("p"),
    normals: new Int8Array(block("n")),
    triangles: joinPlanes(block("i"), false),
    edgePoints: points("e"),
    edges: joinPlanes(block("l"), false),
    groups: head.groups,
    parameters: new Map(head.params.map((p) => [p.name, p.at.map((value) => ({ value, points: points(`p:${p.name}:${value}`), edgePoints: points(`e:${p.name}:${value}`) }))])),
  };
}

/** Loads a geometry file once; the same promise for everybody who asks. */
export function load(url) {
  if (!loaded.has(url)) {
    loaded.set(
      url,
      fetch(url).then(async (answer) => {
        if (!answer.ok) throw new Error(`${url}: ${answer.status}`);
        return unpack(await answer.arrayBuffer());
      }),
    );
  }
  return loaded.get(url);
}

/** Adds the change of one parameter to the points: between the two calculated states next to the value. */
export function addChange(out, states, key, value, start) {
  const list = [...states, { value: start }].sort((a, b) => a.value - b.value);
  let i = 0;
  while (i < list.length - 2 && value > list[i + 1].value) i += 1;
  const [a, b] = [list[i], list[i + 1]];
  const f = (value - a.value) / (b.value - a.value);
  for (let k = 0; k < out.length; k += 1) out[k] += (a[key] ? a[key][k] * (1 - f) : 0) + (b[key] ? b[key][k] * f : 0);
}

function boxOf(points) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 1) {
    const k = i % 3;
    if (points[i] < low[k]) low[k] = points[i];
    if (points[i] > high[k]) high[k] = points[i];
  }
  return { low, high };
}

const BODY_VERTEX = `#version 300 es
in vec3 p; in vec3 n; uniform mat4 m; uniform vec4 sh; out vec3 vn; out vec3 vp;
void main() { vec3 q = p; if (sh.w > 0.) q = vec3(q.xy + sh.xy * (q.z - sh.z), sh.z); vn = n; vp = q; gl_Position = m * vec4(q, 1.); }`;
const BODY_FRAGMENT = `#version 300 es
precision highp float; in vec3 vn; in vec3 vp; uniform vec4 c; uniform vec4 k; uniform vec3 eye; uniform float cut; out vec4 o;
void main() {
  if (gl_FragCoord.x < cut) discard;
  if (k.x < .5) { o = vec4(c.rgb * c.a, c.a); return; }
  vec3 N = normalize(vn), V = normalize(eye - vp); if (dot(N, V) < 0.) N = -N;
  vec3 L = normalize(vec3(-.45, -.62, .95)), F = normalize(vec3(.8, -.5, .25));
  float d = max(dot(N, L), 0.), f = max(dot(N, F), 0.), s = pow(max(dot(N, normalize(L + V)), 0.), 40.) * k.z;
  vec3 b = pow(c.rgb, vec3(2.2)); vec3 r = b * (k.y * (.62 + .38 * N.z) + .78 * d + .2 * f) + s; r = r / (r * .12 + 1.);
  o = vec4(pow(r, vec3(1. / 2.2)) * c.a, c.a);
}`;
const LINE_VERTEX = `#version 300 es
in vec2 q; in vec3 a; in vec3 b; uniform mat4 m; uniform vec2 s; uniform float w; uniform float bias;
void main() {
  vec4 P = m * vec4(a, 1.), Q = m * vec4(b, 1.); vec2 d = (Q.xy / Q.w - P.xy / P.w) * s; float l = length(d); d = l > 1e-4 ? d / l : vec2(1., 0.);
  vec4 r = mix(P, Q, q.x); r.xy += (vec2(-d.y, d.x) * q.y + d * (q.x * 2. - 1.) * .5) * w / s * r.w; r.z -= bias * r.w; gl_Position = r;
}`;
const LINE_FRAGMENT = `#version 300 es
precision highp float; uniform vec4 c; uniform float cut; uniform float side; out vec4 o;
void main() { if ((gl_FragCoord.x < cut ? -1. : 1.) * side < 0.) discard; o = vec4(c.rgb * c.a, c.a); }`;

function program(gl, vertex, fragment, uniforms) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(p, shader);
  }
  ["p", "n", "q", "a", "b"].forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  return { p, ...Object.fromEntries(uniforms.map((name) => [name, gl.getUniformLocation(p, name)])) };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) for (let k = 0; k < 4; k += 1) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
}

export class View {
  /** options: yaw and pitch in degrees, pad (room around the part), drag (turning allowed), dark() and onFrame(view). Throws without WebGL 2. */
  constructor(canvas, options) {
    const gl = canvas.getContext("webgl2", { antialias: true, alpha: true, stencil: true, premultipliedAlpha: true });
    if (!gl) throw new Error("no WebGL 2");
    this.canvas = canvas;
    this.gl = gl;
    this.options = options;
    this.yaw = options.yaw;
    this.pitch = options.pitch;
    this.cut = 0; // share of the width that is shown as a sketch
    this.values = {};
    this.frame = 0;
    this.make();
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => {
      this.make();
      if (this.model) this.show(this.model, this.starts);
    });
    if (options.drag) this.turnable();
    new ResizeObserver(() => this.ask()).observe(canvas);
  }

  make() {
    const gl = this.gl;
    this.bodyProgram = program(gl, BODY_VERTEX, BODY_FRAGMENT, ["m", "sh", "c", "k", "eye", "cut"]);
    this.lineProgram = program(gl, LINE_VERTEX, LINE_FRAGMENT, ["m", "s", "w", "bias", "c", "cut", "side"]);
    this.buffers = Object.fromEntries(["points", "normals", "triangles", "lines", "quad"].map((k) => [k, gl.createBuffer()]));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -0.5, 1, -0.5, 0, 0.5, 1, 0.5]), gl.STATIC_DRAW);
  }

  ask() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  /** Puts a part into the view. starts: the sizes it was made with. */
  show(model, starts) {
    const gl = this.gl;
    this.model = model;
    this.starts = starts;
    this.home = boxOf(model.points);
    this.lines = new Float32Array(model.edges.length * 3);
    this.distance = 0;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.normals);
    gl.bufferData(gl.ARRAY_BUFFER, model.normals, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers.triangles);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.triangles, gl.STATIC_DRAW);
    this.change(this.values);
  }

  /** New sizes: { parameter: value }. */
  change(values) {
    this.values = { ...values };
    const { model, gl } = this;
    if (!model) return;
    const points = Float32Array.from(model.points);
    const edgePoints = Float32Array.from(model.edgePoints);
    for (const [name, states] of model.parameters) {
      const value = this.values[name];
      if (value === undefined || value === this.starts[name]) continue;
      addChange(points, states, "points", value, this.starts[name]);
      addChange(edgePoints, states, "edgePoints", value, this.starts[name]);
    }
    model.edges.forEach((from, i) => this.lines.set(edgePoints.subarray(from * 3, from * 3 + 3), i * 3));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.points);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers.lines);
    gl.bufferData(gl.ARRAY_BUFFER, this.lines, gl.DYNAMIC_DRAW);
    this.box = boxOf(points);
    this.ask();
  }

  camera(width, height) {
    const yaw = (this.yaw * Math.PI) / 180;
    const pitch = (this.pitch * Math.PI) / 180;
    const back = [Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch)];
    const right = [Math.cos(yaw), Math.sin(yaw), 0];
    const up = [-Math.sin(pitch) * Math.sin(yaw), Math.sin(pitch) * Math.cos(yaw), Math.cos(pitch)];
    const low = this.box.low.map((v, i) => Math.min(v, this.home.low[i]));
    const high = this.box.high.map((v, i) => Math.max(v, this.home.high[i]));
    const centre = low.map((v, i) => (v + high[i]) / 2);
    const t = Math.tan((35 * Math.PI) / 360);
    const aspect = width / height;
    const pad = this.options.pad;
    let need = 0;
    for (let i = 0; i < 8; i += 1) {
      const corner = [0, 1, 2].map((k) => (i & (1 << k) ? high : low)[k] - centre[k]);
      need = Math.max(need, dot(corner, back) + (Math.abs(dot(corner, right)) * pad) / t / aspect, dot(corner, back) + (Math.abs(dot(corner, up)) * pad) / t);
    }
    if (this.distance && Math.abs(need - this.distance) > need * 0.002) {
      this.distance += (need - this.distance) * 0.18;
      this.ask();
    } else this.distance = need;
    const eye = centre.map((v, k) => v + back[k] * this.distance);
    this.eye = eye;
    const near = this.distance * 0.05;
    const far = this.distance * 4;
    const look = new Float32Array([right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, -dot(right, eye), -dot(up, eye), -dot(back, eye), 1]);
    const lens = new Float32Array([1 / t / aspect, 0, 0, 0, 0, 1 / t, 0, 0, 0, 0, -(far + near) / (far - near), -1, 0, 0, (-2 * far * near) / (far - near), 0]);
    return multiply(lens, look);
  }

  /** A point of the part in CSS pixels of the canvas. */
  at(x, y, z) {
    const M = this.matrix;
    const w = M[3] * x + M[7] * y + M[11] * z + M[15];
    return [(((M[0] * x + M[4] * y + M[8] * z + M[12]) / w + 1) / 2) * this.canvas.clientWidth, ((1 - (M[1] * x + M[5] * y + M[9] * z + M[13]) / w) / 2) * this.canvas.clientHeight];
  }

  draw() {
    const { gl, canvas, model } = this;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(canvas.clientWidth * ratio);
    const height = Math.round(canvas.clientHeight * ratio);
    if (!model || !width || !height) return;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const dark = this.options.dark();
    this.matrix = this.camera(width, height);
    const cut = this.cut <= 0 ? -1 : this.cut * width;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.drawBodies(dark, cut, width);
    this.drawEdges(dark, cut, width, height, ratio);
    this.options.onFrame(this);
  }

  attribute(index, buffer, size, type, normalized, stride, offset, divisor) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, type, normalized, stride, offset);
    gl.vertexAttribDivisor(index, divisor);
  }

  drawBodies(dark, cut, width) {
    const { gl, bodyProgram: u, buffers } = this;
    const { groups } = this.model;
    const draw = (g) => gl.drawElements(gl.TRIANGLES, g.i[1], gl.UNSIGNED_SHORT, g.i[0] * 2);
    gl.useProgram(u.p);
    gl.uniformMatrix4fv(u.m, false, this.matrix);
    gl.uniform3fv(u.eye, this.eye);
    gl.uniform1f(u.cut, cut);
    this.attribute(0, buffers.points, 3, gl.FLOAT, false, 0, 0, 0);
    this.attribute(1, buffers.normals, 3, gl.BYTE, true, 0, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.triangles);
    const solids = groups.filter((g) => g.alpha > 0.5);
    if (this.cut < 1) {
      // the shadow on the ground, every spot once
      const shade = dark ? [0.02, 0.03, 0.045, 0.5] : [0.36, 0.43, 0.48, 0.2];
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.uniform4f(u.c, ...shade);
      gl.uniform4f(u.k, 0, 0, 0, 0);
      gl.uniform4f(u.sh, 0.42, 0.34, Math.min(0, this.box.low[2]), 1);
      solids.forEach(draw);
      gl.disable(gl.STENCIL_TEST);
    }
    gl.uniform4f(u.sh, 0, 0, 0, 0);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    if (cut > 0) {
      // the sketch side needs the depth of the bodies to know which edges are hidden
      gl.uniform1f(u.cut, -1);
      gl.colorMask(false, false, false, false);
      gl.uniform4f(u.k, 0, 0, 0, 0);
      solids.forEach(draw);
      gl.colorMask(true, true, true, true);
      gl.uniform1f(u.cut, cut);
    }
    if (cut < width) {
      for (const opaque of [true, false]) {
        gl.depthMask(opaque);
        for (const g of groups) {
          if (g.alpha > 0.99 !== opaque) continue;
          const colour = rgb(g.color).map((v) => (dark ? Math.max(v, 0.22) : v));
          gl.uniform4f(u.c, ...colour, g.alpha);
          gl.uniform4f(u.k, 1, dark ? 0.4 : 0.5, g.metal > 0.5 ? 0.3 : 0.06, 0);
          draw(g);
        }
      }
    }
    gl.depthMask(true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.disableVertexAttribArray(0);
    gl.disableVertexAttribArray(1);
  }

  drawEdges(dark, cut, width, height, ratio) {
    const { gl, lineProgram: u, buffers } = this;
    gl.useProgram(u.p);
    gl.uniformMatrix4fv(u.m, false, this.matrix);
    gl.uniform2f(u.s, width / 2, height / 2);
    gl.uniform1f(u.cut, cut);
    this.attribute(2, buffers.quad, 2, gl.FLOAT, false, 0, 0, 0);
    gl.depthMask(false);
    const strokes = (side, thickness, alpha, colour, bias) => {
      gl.uniform1f(u.side, side);
      gl.uniform1f(u.w, thickness * ratio);
      gl.uniform1f(u.bias, bias);
      gl.uniform4f(u.c, ...colour, alpha);
      for (const g of this.model.groups) {
        if (!g.l[1]) continue;
        this.attribute(3, buffers.lines, 3, gl.FLOAT, false, 24, g.l[0] * 12, 1);
        this.attribute(4, buffers.lines, 3, gl.FLOAT, false, 24, g.l[0] * 12 + 12, 1);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.l[1] / 2);
      }
    };
    if (cut > 0) {
      const ink = rgb(dark ? "#7ad6e2" : "#16476e");
      gl.depthFunc(gl.GREATER);
      strokes(-1, 1, 0.09, ink, 0);
      gl.depthFunc(gl.LEQUAL);
      strokes(-1, 1.25, 1, ink, 0.00012);
    }
    if (cut < width) strokes(1, 1, 0.16, dark ? [0.75, 0.82, 0.87] : [0.06, 0.1, 0.14], 0.00012);
    gl.depthMask(true);
    for (const i of [2, 3, 4]) {
      gl.disableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 0);
    }
  }

  turn(yaw, pitch) {
    this.yaw += yaw;
    this.pitch = Math.max(2, Math.min(80, this.pitch + pitch));
    this.ask();
  }

  /** Turning with mouse, finger or arrow keys; up and down with a finger still scrolls the page. */
  turnable() {
    const c = this.canvas;
    let from = null;
    c.classList.add("turnable");
    c.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      from = [e.clientX, e.clientY];
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", (e) => {
      if (!from) return;
      this.turn((from[0] - e.clientX) * 0.4, (e.clientY - from[1]) * 0.3);
      from = [e.clientX, e.clientY];
    });
    for (const name of ["pointerup", "pointercancel"]) c.addEventListener(name, () => (from = null));
    c.tabIndex = 0;
    c.addEventListener("keydown", (e) => {
      const step = { ArrowLeft: [6, 0], ArrowRight: [-6, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
      if (!step) return;
      e.preventDefault();
      this.turn(...step);
    });
  }
}
