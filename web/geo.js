// Small vector maths on the unit sphere. Points are [x, y, z].
export const R_KM = 6371.0088;
const RAD = Math.PI / 180;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const step = (a, b, x) => smooth((x - a) / (b - a));
export const vec = (lon, lat) => {
  const c = Math.cos(lat * RAD);
  return [c * Math.cos(lon * RAD), c * Math.sin(lon * RAD), Math.sin(lat * RAD)];
};
export const lonLat = (v) => [Math.atan2(v[1], v[0]) / RAD, Math.asin(clamp(v[2], -1, 1)) / RAD];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const angle = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));
export const kmBetween = (a, b) => angle(a, b) * R_KM;
export function slerp(a, b, t) {
  const w = angle(a, b), s = Math.sin(w);
  if (s < 1e-6) return w < 1 ? a : norm([lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t) + 1e-3]);
  const p = Math.sin((1 - t) * w) / s, q = Math.sin(t * w) / s;
  return [a[0] * p + b[0] * q, a[1] * p + b[1] * q, a[2] * p + b[2] * q];
}

// The view: looking straight down at `c`, with `km` of ground across the
// short side of a W x H picture. Everything drawn uses this one projection.
export function makeView(c, km, W, H) {
  const short = Math.min(W, H);
  const r = (R_KM / km) * short;       // globe radius in pixels
  const D = 1.7 * short;               // eye distance above the ground, in pixels
  let e = cross([0, 0, 1], c);
  e = Math.hypot(...e) < 1e-6 ? [0, 1, 0] : norm(e);
  const n = cross(c, e);
  const horizon = r / (r + D);         // points with dot(v, c) below this are over the edge
  return { c, e, n, r, D, W, H, km, horizon };
}
export function project(V, v) {
  const f = dot(v, V.c);
  const k = V.D / (V.D - (f - 1) * V.r);
  return [V.W / 2 + dot(v, V.e) * V.r * k, V.H / 2 - dot(v, V.n) * V.r * k, f >= V.horizon, f];
}
// radius of the globe's outline on screen
export const limb = (V) => V.D * V.r / Math.sqrt((V.r + V.D) ** 2 - V.r ** 2);
