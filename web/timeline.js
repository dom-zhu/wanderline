// Turns a list of stops into a timeline: what happens when, and where the
// camera is at any moment. Pure maths, so preview and export always match.
import { R_KM, angle, clamp, cross, dot, kmBetween, lerp, norm, slerp, smooth, step, vec, lonLat } from "./geo.js";

export const SPEEDS = { slow: 1.6, normal: 1, fast: 0.62 };
export const MODES = {
  plane: { bulge: 0.15, word: "flights" },
  train: { bulge: 0.05, word: "train rides" },
  car: { bulge: 0.05, word: "drives" },
  bus: { bulge: 0.05, word: "bus rides" },
  boat: { bulge: 0.08, word: "crossings" },
  walk: { bulge: 0.03, word: "walks" },
};
const HZ = 60;
const GLOBE_KM = 17500; // whole globe with some space around it
const ease = (t) => { t = clamp(t, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };
const easeOut = (t) => 1 - (1 - clamp(t, 0, 1)) ** 3;

export function arcPoint(leg, p) {
  const v = slerp(leg.a, leg.b, p), s = Math.sin(Math.PI * p) * leg.off;
  return norm([v[0] + leg.side[0] * s, v[1] + leg.side[1] * s, v[2] + leg.side[2] * s]);
}

export function buildTimeline(stops, opts = {}) {
  const S = SPEEDS[opts.speed] || 1;
  const pts = stops.map((s) => ({ ...s, v: vec(s.lon, s.lat) }));
  const n = pts.length;
  if (!n) return null;
  const used = new Map();
  const legs = [];
  for (let i = 1; i < n; i++) {
    const a = pts[i - 1].v, b = pts[i].v, ang = angle(a, b), mode = MODES[pts[i].mode] ? pts[i].mode : "plane";
    // Lines bend to the left of travel, so there-and-back draws two lines, not one.
    const key = a.join() + b.join(), times = used.get(key) || 0;
    used.set(key, times + 1);
    legs.push({
      i, a, b, mode, km: ang * R_KM, from: i - 1, to: i,
      side: norm(cross(a, b)), off: ang * MODES[mode].bulge * Math.exp(-ang * 1.1) * (1 + times * 0.6),
    });
  }

  // --- when
  let t = 0;
  const intro = { t0: 0, t1: 2.3 };
  pts[0].arrive = 1.1; // its label shows once the globe is turning towards it
  t = intro.t1;
  for (const l of legs) {
    pts[l.from].leave = l.t0 = t;
    l.t1 = t += clamp(0.65 + 0.27 * Math.log(1 + l.km / 80), 0.8, 3) * S;
    pts[l.to].arrive = t;
    t += 0.3 * S + (pts[l.to].photo && opts.photos !== false ? 1.7 : 0);
  }
  pts[n - 1].leave = t += legs.length ? 0.2 : 0.8;
  const outro = { t0: t, t1: t + 1.7 };
  const total = outro.t1 + (opts.stats === false ? 1 : 2.6);

  // --- how wide: ground km across the picture's short side
  const mid = legs.map((l) => clamp(l.km * 0.95, 110, 11000));
  const at = pts.map((_, i) => {
    const near = [mid[i - 1], mid[i]].filter(Boolean);
    if (!near.length) return 900;
    return clamp(0.72 * Math.exp(near.reduce((a, w) => a + Math.log(w), 0) / near.length), 90, 3200);
  });

  // --- closing view: everything in frame
  let c = norm(pts.reduce((a, p) => [a[0] + p.v[0], a[1] + p.v[1], a[2] + p.v[2]], [1e-6, 0, 0]));
  for (let k = 0; k < 60; k++) { // nudge towards the farthest stop: near enough the smallest circle
    const far = pts.reduce((a, p) => (dot(p.v, c) < dot(a.v, c) ? p : a));
    c = slerp(c, far.v, 0.5 / (k + 2));
  }
  const spread = Math.max(...pts.map((p) => angle(p.v, c)));
  const endKm = clamp(spread * R_KM * 2.9, at[n - 1] * 1.15, GLOBE_KM * 0.8);
  // sit the route a little above the middle, leaving room for the totals
  const [cl, ca] = lonLat(c);
  const endC = vec(cl, clamp(ca - Math.min(5, (endKm / R_KM) * 0.1 * 57.3), -75, 75));

  const [l0, a0] = lonLat(pts[0].v);
  const startC = vec(l0 - 75, clamp(a0 * 0.35, -30, 30));

  const raw = (t) => {
    if (t < intro.t1) {
      const u = t / intro.t1;
      return [slerp(startC, pts[0].v, easeOut(u)), lerp(Math.log(GLOBE_KM), Math.log(at[0]), ease(clamp((u - 0.08) / 0.92, 0, 1)))];
    }
    for (const l of legs) {
      if (t < l.t0) return [l.a, Math.log(at[l.from])];
      if (t < l.t1) {
        const u = (t - l.t0) / (l.t1 - l.t0), p = travel(u);
        const A = Math.log(at[l.from]), B = Math.log(at[l.to]);
        const up = Math.max(0, Math.log(mid[l.i - 1]) - (A + B) / 2);
        return [arcPoint(l, p), lerp(A, B, smooth(u)) + up * Math.sin(Math.PI * u) ** 2];
      }
    }
    const last = pts[n - 1].v;
    if (t < outro.t0) return [last, Math.log(at[n - 1])];
    const u = ease((t - outro.t0) / (outro.t1 - outro.t0));
    // keep drifting very slightly so the last shot isn't frozen
    const drift = Math.max(0, t - outro.t1) * 0.006;
    const w0 = at[n - 1], w = Math.exp(lerp(Math.log(w0), Math.log(endKm), u));
    // pan in step with the widening, or it whips across while still zoomed in
    const q = endKm > w0 * 1.01 ? (w - w0) / (endKm - w0) : u;
    return [slerp(last, endC, q), Math.log(w) + drift];
  };

  // --- smooth the camera path so it glides through stops
  const N = Math.ceil(total * HZ) + 1, sig = 0.17 * HZ, w = Math.ceil(sig * 3);
  const K = Array.from({ length: 2 * w + 1 }, (_, i) => Math.exp(-((i - w) ** 2) / (2 * sig * sig)));
  const kSum = K.reduce((a, b) => a + b, 0);
  const src = Array.from({ length: N }, (_, i) => raw(i / HZ));
  const cam = new Float64Array(N * 4);
  for (let i = 0; i < N; i++) {
    let x = 0, y = 0, z = 0, q = 0;
    for (let j = -w; j <= w; j++) {
      const s = src[clamp(i + j, 0, N - 1)], k = K[j + w];
      x += s[0][0] * k; y += s[0][1] * k; z += s[0][2] * k; q += s[1] * k;
    }
    const v = norm([x, y, z]);
    cam.set([v[0], v[1], v[2], q / kSum], i * 4);
  }
  const camera = (t) => {
    const f = clamp(t * HZ, 0, N - 1.001), i = Math.floor(f), u = f - i, g = (k) => lerp(cam[i * 4 + k], cam[i * 4 + 4 + k], u);
    return { c: norm([g(0), g(1), g(2)]), km: Math.exp(g(3)) };
  };

  // --- entering a country (including the first)
  const entries = [];
  pts.forEach((p, i) => {
    if (!p.cc || (i && p.cc === pts[i - 1].cc)) return;
    if (!i) entries.push({ cc: p.cc, t0: 0.45, t1: intro.t1 + 0.55 });
    else { const l = legs[i - 1]; entries.push({ cc: p.cc, t0: lerp(l.t0, l.t1, 0.62), t1: l.t1 + 1.1 }); }
  });
  for (let i = 1; i < entries.length; i++) entries[i - 1].t1 = Math.min(entries[i - 1].t1, entries[i].t0);

  const seen = new Set(pts.map((p) => p.lon.toFixed(2) + p.lat.toFixed(2)));
  const kinds = new Set(legs.map((l) => l.mode));
  return {
    pts, legs, intro, outro, total, camera, entries,
    totals: {
      places: seen.size, legs: legs.length, countries: new Set(pts.map((p) => p.cc).filter(Boolean)).size,
      km: legs.reduce((a, l) => a + l.km, 0), legWord: kinds.size === 1 ? MODES[[...kinds][0]].word : "journeys",
    },
  };
}
// how far along a leg the traveller is (gentle start and landing)
export const travel = (u) => { u = clamp(u, 0, 1); return lerp(smooth(u), ease(u), 0.5); };
