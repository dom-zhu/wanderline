// Satellite globe in WebGL. Which tiles are needed depends only on the view,
// so they can all be fetched before playing or exporting.
import { clamp, dot, project } from "./geo.js";

const SPLIT = 330;   // a tile bigger than this on screen (px) is replaced by its 4 children
const GRID = 24;
const MAX_TEX = 420; // textures kept on the graphics chip
const PI = Math.PI;

// NASA's Blue Marble for the wide shots, Sentinel-2 for close ones. Both allow reuse in videos.
const nasa = (z, x, y) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/${z}/${y}/${x}.jpeg`;
const s2 = (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`;
export const S2_FROM = 7;
export const MAX_Z = 11;
const sources = (z, x, y) => (z >= S2_FROM ? [s2, ...(z <= 8 ? [nasa] : [])] : [nasa, s2]).map((f) => f(z, x, y));

const tileVec = (z, x, y, u, v) => {
  const n = 2 ** z, lon = ((x + u) / n) * 2 * PI - PI;
  let lat = Math.atan(Math.sinh(PI * (1 - (2 * (y + v)) / n)));
  if (y === 0 && v === 0) lat = PI / 2;          // stretch the edge rows over the poles
  if (y === n - 1 && v === 1) lat = -PI / 2;
  const c = Math.cos(lat);
  return [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)];
};

const probes = new Map();
function probe(z, x, y) {
  const k = `${z}/${x}/${y}`;
  let p = probes.get(k);
  if (!p) {
    const m = z < 3 ? 8 : 4;
    p = { m, v: [] };
    for (let j = 0; j <= m; j++) for (let i = 0; i <= m; i++) p.v.push(tileVec(z, x, y, i / m, j / m));
    if (probes.size > 6000) probes.clear();
    probes.set(k, p);
  }
  return p;
}
// on-screen size of a tile, or 0 if it can't be seen
function tileSize(V, z, x, y) {
  const { m, v } = probe(z, x, y);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, seen = false, big = 0;
  const q = v.map((p) => project(V, p));
  const slack = z < 3 ? 0.25 : 1.2 / 2 ** z;
  for (let i = 0; i < q.length; i++) {
    const [a, b, , f] = q[i];
    if (f < V.horizon - slack) continue;
    seen = true;
    x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b);
    const c = i % (m + 1), r = (i / (m + 1)) | 0;
    if (c < m) big = Math.max(big, Math.hypot(q[i + 1][0] - a, q[i + 1][1] - b));
    if (r < m) big = Math.max(big, Math.hypot(q[i + m + 1][0] - a, q[i + m + 1][1] - b));
  }
  if (!seen || (z > 2 && (x1 < 0 || y1 < 0 || x0 > V.W || y0 > V.H))) return 0;
  return big * m;
}
// The tiles to draw for a view: [{ z, x, y, a }], coarse to fine. Finer ones fade
// in over their parent as the camera closes in, so detail never pops.
export function tilesFor(V) {
  const out = [];
  const visit = (z, x, y, size, a) => {
    out.push({ z, x, y, a });
    if (size < SPLIT || z >= MAX_Z) return;
    const fade = clamp((size / SPLIT - 1) / 0.3, 0, 1);
    for (let k = 0; k < 4; k++) {
      const X = x * 2 + (k & 1), Y = y * 2 + (k >> 1), s = tileSize(V, z + 1, X, Y);
      if (s) visit(z + 1, X, Y, s, fade);
    }
  };
  for (let k = 0; k < 4; k++) { const x = k & 1, y = k >> 1, s = tileSize(V, 1, x, y); if (s) visit(1, x, y, s, 1); }
  return out;
}

const VS = `precision highp float; attribute vec3 p; attribute vec2 uv; varying vec2 t; varying float f, g;
uniform vec3 C, E, N; uniform vec4 S; /* r, D, W/2, H/2 */
void main() { f = dot(p, C); float z = (f - 1.0) * S.x; float w = S.y - z;
  vec3 eye = C * (1.0 + S.y / S.x) - p; g = dot(p, normalize(eye));
  gl_Position = vec4(dot(p, E) * S.x * S.y / S.z, dot(p, N) * S.x * S.y / S.w, 0.0, w); t = uv; }`;
const FS = `precision highp float; varying vec2 t; varying float f, g; uniform sampler2D m; uniform float a, r; uniform vec4 look; uniform vec3 tint;
void main() { if (g <= 0.0) discard; vec3 c = texture2D(m, t).rgb;
  float l = dot(c, vec3(.3, .59, .11));
  c = mix(vec3(l), c, look.x); c = (c - .5) * look.y + .5; c = pow(max(c, 0.), vec3(look.w)) * look.z; c *= tint;
  float rim = pow(1.0 - g, 3.0); c = mix(c, vec3(.45, .68, 1.0), rim * .55);
  float edge = clamp(r * g * g * .4, 0., 1.);
  gl_FragColor = vec4(c, 1.0) * a * edge; }`;

export const LOOKS = {
  satellite: { look: [1.05, 1.06, 0.92, 1.12], tint: [1, 1, 1] },
  dusk: { look: [0.12, 1.12, 0.8, 1.25], tint: [0.72, 0.88, 1.12] },
};

export class Globe {
  constructor() {
    this.blobs = new Map();   // key -> Promise<Blob|null>, the downloaded pictures
    this.tex = new Map();     // key -> { tex, vbo }, oldest first
    this.wait = new Map();
    this.canvas = document.createElement("canvas");
    this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    this.canvas.addEventListener("webglcontextrestored", () => { this.tex.clear(); this.wait.clear(); this.setup(); });
    const gl = (this.gl = this.canvas.getContext("webgl", { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }));
    if (gl) this.setup();
  }
  setup() {
    const gl = this.gl, sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const P = (this.prog = gl.createProgram());
    gl.attachShader(P, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(P, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(P); gl.useProgram(P);
    this.u = Object.fromEntries(["C", "E", "N", "S", "a", "r", "look", "tint"].map((k) => [k, gl.getUniformLocation(P, k)]));
    this.at = { p: gl.getAttribLocation(P, "p"), uv: gl.getAttribLocation(P, "uv") };
    const uv = [], ix = [], w = GRID + 1;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) uv.push(i / GRID, j / GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = j * w + i; ix.push(a, a + w, a + 1, a + 1, a + w, a + w + 1); }
    this.uvBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
    this.ixBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ixBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
    this.count = ix.length;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
  }

  // download a tile (trying the other source if one fails); null if it can't be had
  blob(z, x, y) {
    const k = `${z}/${x}/${y}`;
    if (!this.blobs.has(k)) {
      const p = (async () => {
        for (let round = 0; round < 2; round++) {
          for (const url of sources(z, x, y)) {
            try {
              const r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined });
              if (r.ok) return await r.blob();
            } catch {}
          }
          await new Promise((r) => setTimeout(r, 600));
        }
        setTimeout(() => this.blobs.delete(k), 5000); // allow another go later
        return null;
      })();
      this.blobs.set(k, p);
    }
    return this.blobs.get(k);
  }
  texture(z, x, y) {
    const k = `${z}/${x}/${y}`;
    if (this.tex.has(k)) return Promise.resolve(true);
    if (!this.wait.has(k)) {
      this.wait.set(k, (async () => {
        try {
          const b = await this.blob(z, x, y);
          if (!b) return false;
          const img = await createImageBitmap(b);
          this.upload(k, z, x, y, img);
          this.onload?.();
          img.close?.();
          return true;
        } catch { return false; } finally { this.wait.delete(k); }
      })());
    }
    return this.wait.get(k);
  }
  upload(k, z, x, y, img) {
    const gl = this.gl, tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    const p = new Float32Array((GRID + 1) ** 2 * 3);
    let o = 0;
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) { p.set(tileVec(z, x, y, i / GRID, j / GRID), o); o += 3; }
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, p, gl.STATIC_DRAW);
    this.tex.set(k, { tex, vbo });
    for (const [old, t] of this.tex) {
      if (this.tex.size <= MAX_TEX) break;
      if (old[0] < "3" && old[1] === "/") continue; // always keep the world itself
      gl.deleteTexture(t.tex); gl.deleteBuffer(t.vbo); this.tex.delete(old);
    }
  }
  // everything this view needs, ready to draw; resolves to how many tiles are missing
  async ready(V) {
    const got = await Promise.all(tilesFor(V).map((t) => this.texture(t.z, t.x, t.y)));
    return got.filter((x) => !x).length;
  }
  // draw what we have; coarser tiles show wherever finer ones haven't arrived
  draw(V, style) {
    const gl = this.gl, cv = this.canvas;
    if (!gl || gl.isContextLost()) return;
    if (cv.width !== V.W || cv.height !== V.H) { cv.width = V.W; cv.height = V.H; }
    gl.viewport(0, 0, V.W, V.H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const L = LOOKS[style] || LOOKS.satellite, u = this.u;
    gl.uniform3fv(u.C, V.c); gl.uniform3fv(u.E, V.e); gl.uniform3fv(u.N, V.n);
    gl.uniform4f(u.S, V.r, V.D, V.W / 2, V.H / 2); gl.uniform1f(u.r, V.r); gl.uniform4fv(u.look, L.look); gl.uniform3fv(u.tint, L.tint);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.uvBuf); gl.enableVertexAttribArray(this.at.uv); gl.vertexAttribPointer(this.at.uv, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(this.at.p);
    for (const t of tilesFor(V).sort((a, b) => a.z - b.z)) {
      const k = `${t.z}/${t.x}/${t.y}`, T = this.tex.get(k);
      if (!T) { this.texture(t.z, t.x, t.y); continue; }
      this.tex.delete(k); this.tex.set(k, T); // most recently used goes last
      gl.uniform1f(u.a, t.a);
      gl.bindTexture(gl.TEXTURE_2D, T.tex);
      gl.bindBuffer(gl.ARRAY_BUFFER, T.vbo); gl.vertexAttribPointer(this.at.p, 3, gl.FLOAT, false, 0, 0);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
  }
}
