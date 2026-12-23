// Draws one frame of the film at time t onto any canvas. Used by the preview
// and the exporter alike. Sizes are in units of 1/540 of the short side.
import { R_KM, clamp, dot, lerp, limb, lonLat, makeView, project, smooth, step, vec, angle } from "./geo.js";
import { arcPoint, buildTimeline, travel } from "./timeline.js";
import { dayText } from "./days.js";
import { vehicle } from "./vehicles.js";

export const PALETTES = {
  confetti: ["#ff7a59", "#4cc9f0", "#ffd166", "#c792ff", "#5ee6a0", "#ff6fa5", "#8ab4ff", "#ffa94d", "#66e0d5", "#e9f56b"],
  sunset: ["#ffd166", "#ffb155", "#ff8f52", "#ff6d5a", "#f7547a", "#d9509b"],
  ocean: ["#a5f3e4", "#67e0e8", "#4cc2ff", "#6d9dff", "#93b0ff"],
  chalk: ["#ffffff"],
};
const VECTOR = {
  midnight: { sea: "#0e1a2b", land: "#22354f", line: "#3b5474", halo: "120,170,255" },
  paper: { sea: "#bcd6dc", land: "#f4ecd8", line: "#c9b993", halo: "255,250,235" },
};
export const STYLES = { satellite: "Satellite", dusk: "Dusk", midnight: "Midnight", paper: "Paper" };
export const needsTiles = (style) => !VECTOR[style];
const FONT = '"Instrument Sans Variable", "PingFang SC", "Hiragino Sans", "Noto Sans CJK SC", system-ui, sans-serif';
const names = new Intl.DisplayNames(["en"], { type: "region" });
const SHORT = { HK: "Hong Kong", MO: "Macau", MM: "Myanmar", PS: "Palestine", CD: "DR Congo", CG: "Congo" };
export const countryName = (cc) => { try { return SHORT[cc] || names.of(cc); } catch { return cc; } };
const stars = Array.from({ length: 130 }, (_, i) => { const r = (k) => { const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return x - Math.floor(x); }; return [r(1), r(2), 0.4 + r(3) * 0.9, 0.15 + r(4) * 0.6]; });

export class Film {
  constructor(globe, lands, flags) {
    this.globe = globe; this.lands = lands; this.flagSvg = flags;
    this.flags = new Map(); this.photos = new Map();
    this.opts = {}; this.T = null;
  }
  set(stops, opts) {
    this.opts = opts;
    this.T = buildTimeline(stops, opts);
    this.finale = null;
    return this.T;
  }
  // pictures that must be decoded before they can be drawn
  async load() {
    if (!this.T) return;
    const pic = (map, key, src) => {
      if (!map.has(key)) map.set(key, new Promise((res) => { const im = new Image(); im.onload = () => { map.set(key, im); res(); }; im.onerror = () => { map.delete(key); res(); }; im.src = src; }));
      return map.get(key);
    };
    const jobs = [];
    for (const p of this.T.pts) {
      if (p.cc && this.flagSvg[p.cc]) jobs.push(pic(this.flags, p.cc, "data:image/svg+xml;charset=utf-8," + encodeURIComponent(this.flagSvg[p.cc])));
      if (p.photo) jobs.push(pic(this.photos, p.photo, p.photo));
    }
    await Promise.all(jobs);
  }
  view(t, W, H) { const k = this.T.camera(t); return makeView(k.c, k.km, W, H); }

  frame(ctx, t, W, H) {
    const T = this.T, o = this.opts;
    if (!T) return;
    t = clamp(t, 0, T.total);
    const u = Math.min(W, H) / 540, V = this.view(t, W, H), cols = PALETTES[o.colors] || PALETTES.confetti;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.backdrop(ctx, V, u);
    if (VECTOR[o.style]) this.atlas(ctx, V, u, VECTOR[o.style]);
    else { this.globe.draw(V, o.style); if (this.globe.gl) ctx.drawImage(this.globe.canvas, 0, 0, W, H); }
    this.highlight(ctx, V, u, t);

    // routes flown so far
    ctx.lineCap = ctx.lineJoin = "round";
    const now = T.legs.find((l) => t >= l.t0 && t < l.t1);
    for (const l of T.legs) {
      if (t < l.t0) break;
      this.route(ctx, V, u, l, l === now ? travel((t - l.t0) / (l.t1 - l.t0)) : 1, cols[(l.i - 1) % cols.length]);
    }
    this.stopsOn(ctx, V, u, t, cols);
    if (now) this.traveller(ctx, V, u, now, t);
    if (o.labels !== false) this.labels(ctx, V, u, t, cols);
    if (o.distance !== false) this.distance(ctx, V, u, t);
    if (o.photos !== false) this.photo(ctx, V, u, t);
    this.days(ctx, W, H, u, t);
    if (o.countries !== false) this.country(ctx, W, H, u, t);
    this.ending(ctx, W, H, u, t);
    ctx.restore();
  }

  backdrop(ctx, V, u) {
    const { W, H } = V, R = limb(V), x = W / 2, y = H / 2;
    const paper = this.opts.style === "paper";
    ctx.fillStyle = paper ? "#e9dfc7" : "#05080d";
    ctx.fillRect(0, 0, W, H);
    if (R > Math.hypot(W, H) / 2) return;
    if (!paper) for (const [a, b, s, l] of stars) { ctx.globalAlpha = l; ctx.fillStyle = "#dfe9ff"; ctx.beginPath(); ctx.arc(a * W, b * H, s * u, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    const c = (VECTOR[this.opts.style] || { halo: "110,170,255" }).halo;
    const g = ctx.createRadialGradient(x, y, R * 0.985, x, y, R * 1.13);
    g.addColorStop(0, `rgba(${c},.55)`); g.addColorStop(0.25, `rgba(${c},.2)`); g.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, R * 1.13, 0, 7); ctx.fill();
  }

  // outline of a country; parts beyond the horizon slide along the globe's edge
  trace(ctx, V, land) {
    const R = limb(V), X = V.W / 2, Y = V.H / 2;
    ctx.beginPath();
    for (const ring of land.rings) {
      let any = false, px = 1e9, py = 1e9;
      const pts = [];
      for (let i = 0; i < ring.length; i += 3) {
        const v = [ring[i], ring[i + 1], ring[i + 2]];
        let [x, y, vis] = project(V, v);
        if (!vis) { const a = dot(v, V.e), b = dot(v, V.n), l = Math.hypot(a, b) || 1; x = X + (a / l) * R; y = Y - (b / l) * R; } else any = true;
        if (Math.abs(x - px) + Math.abs(y - py) < 1.2) continue;
        pts.push(px = x, py = y);
      }
      if (!any || pts.length < 6) continue;
      ctx.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]);
      ctx.closePath();
    }
  }
  atlas(ctx, V, u, c) {
    const R = limb(V), reach = Math.min(Math.acos(V.horizon), (V.km / R_KM) * (Math.hypot(V.W, V.H) / Math.min(V.W, V.H)) * 0.75);
    ctx.save();
    ctx.beginPath(); ctx.arc(V.W / 2, V.H / 2, R, 0, 7); ctx.fillStyle = c.sea; ctx.fill(); ctx.clip();
    ctx.fillStyle = c.land; ctx.strokeStyle = c.line; ctx.lineWidth = 0.9 * u; ctx.lineJoin = "round";
    for (const land of this.lands) {
      if (angle(land.c, V.c) > land.r + reach) continue;
      this.trace(ctx, V, land); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }
  highlight(ctx, V, u, t) {
    if (this.opts.countries === false) return;
    for (const e of this.T.entries) {
      const a = Math.min(step(e.t0, e.t0 + 0.5, t), 1 - step(e.t1 - 0.45, e.t1, t));
      if (a <= 0) continue;
      ctx.save();
      ctx.globalAlpha = a;
      for (const land of this.lands) if (land.cc === e.cc) {
        this.trace(ctx, V, land);
        ctx.fillStyle = this.opts.style === "paper" ? "rgba(255,140,60,.28)" : "rgba(255,244,214,.2)"; ctx.fill();
        ctx.strokeStyle = this.opts.style === "paper" ? "rgba(190,90,30,.6)" : "rgba(255,244,214,.55)"; ctx.lineWidth = 1.2 * u; ctx.stroke();
      }
      ctx.restore();
    }
  }

  route(ctx, V, u, l, p, color) {
    if (p <= 0) return;
    const n = Math.max(12, Math.ceil(90 * p));
    const path = new Path2D();
    let pen = false;
    for (let i = 0; i <= n; i++) {
      const [x, y, vis] = project(V, arcPoint(l, (i / n) * p));
      if (!vis) { pen = false; continue; }
      pen ? path.lineTo(x, y) : path.moveTo(x, y);
      pen = true;
    }
    const paper = this.opts.style === "paper";
    ctx.strokeStyle = paper ? "rgba(255,255,255,.75)" : "rgba(0,0,0,.32)"; ctx.lineWidth = 6.4 * u; ctx.stroke(path);
    ctx.strokeStyle = paper && color === "#ffffff" ? "#3d3a33" : color; ctx.lineWidth = 3.4 * u;
    if (l.mode === "walk") ctx.setLineDash([0.1, 7 * u]);
    ctx.stroke(path); ctx.setLineDash([]);
  }
  stopsOn(ctx, V, u, t, cols) {
    this.T.pts.forEach((s, i) => {
      const leg = this.T.legs[i - 1], shown = i ? step(leg.t0, leg.t0 + 0.3, t) : step(0.6, 1.1, t);
      if (!shown) return;
      const [x, y, vis] = project(V, s.v);
      if (!vis) return;
      ctx.globalAlpha = shown;
      ctx.fillStyle = "rgba(0,0,0,.45)"; ctx.beginPath(); ctx.arc(x, y, 5.6 * u, 0, 7); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 3.7 * u, 0, 7); ctx.fill();
      const since = (t - (i ? s.arrive : 1.3)) / 0.9;
      if (since > 0 && since < 1) { // ripple on arrival
        ctx.globalAlpha = (1 - since) ** 1.5; ctx.strokeStyle = i ? cols[(i - 1) % cols.length] : "#fff"; ctx.lineWidth = 2.6 * u * (1 - since * 0.6);
        ctx.beginPath(); ctx.arc(x, y, (6 + 26 * (1 - (1 - since) ** 3)) * u, 0, 7); ctx.stroke();
      }
      ctx.globalAlpha = 1;
    });
  }
  traveller(ctx, V, u, l, t) {
    const p = travel((t - l.t0) / (l.t1 - l.t0)), h = Math.sin(Math.PI * p);
    const [x, y, vis] = project(V, arcPoint(l, p));
    if (!vis) return;
    const a = project(V, arcPoint(l, Math.max(0, p - 0.004))), b = project(V, arcPoint(l, Math.min(1, p + 0.004)));
    const turn = Math.atan2(b[0] - a[0], a[1] - b[1]);
    const air = l.mode === "plane", im = vehicle(l.mode);
    const size = (air ? lerp(28, 74, smooth(h * 1.4)) : lerp(34, 60, smooth(h * 2))) * u;
    const fade = Math.min(step(0, 0.04, p), 1 - step(0.965, 1, p));
    const put = (dx, dy, alpha, src) => { ctx.save(); ctx.globalAlpha = alpha * fade; ctx.translate(x + dx, y + dy); ctx.rotate(turn); ctx.drawImage(src, -size / 2, -size / 2, size, size); ctx.restore(); };
    const drop = (air ? 3 + 13 * h : 2) * u;
    put(drop * 0.8, drop, 0.38, im.shadow);
    put(0, 0, 1, im.picture);
  }

  // a name tag; returns its box so tags can avoid each other
  tag(ctx, u, s, x, y, k, below, paint, tint) {
    const f = 17 * u * k, pad = 8 * u * k, fh = f * 0.8, flag = this.flags.get(s.cc), fw = flag instanceof Image ? fh * 1.5 : 0, gap = fw ? 6 * u * k : 0;
    ctx.font = `600 ${f}px ${FONT}`;
    const w = pad * 2 + fw + gap + ctx.measureText(s.name).width, h = f * 1.75;
    const box = [clamp(x - w / 2, 6 * u, Math.max(6 * u, ctx.canvas.width - w - 6 * u)), below ? y + 12 * u : y - h - 12 * u, w, h];
    if (paint) {
      const [bx, by] = box;
      ctx.beginPath(); ctx.roundRect(bx, by, w, h, h * 0.32); ctx.fillStyle = "rgba(9,13,18,.72)"; ctx.fill();
      ctx.strokeStyle = tint; ctx.lineWidth = 1.3 * u; ctx.globalAlpha *= 0.85; ctx.stroke(); ctx.globalAlpha /= 0.85;
      if (fw) { ctx.save(); ctx.beginPath(); ctx.roundRect(bx + pad, by + (h - fh) / 2, fw, fh, fh * 0.16); ctx.clip(); ctx.drawImage(flag, bx + pad, by + (h - fh) / 2, fw, fh); ctx.restore(); }
      ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.fillText(s.name, bx + pad + fw + gap, by + h / 2 + f * 0.04);
    }
    return box;
  }
  labels(ctx, V, u, t, cols) {
    const T = this.T, n = T.pts.length, hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    const tint = (i) => cols[(Math.max(1, i) - 1) % cols.length];
    const end = step(T.outro.t0 + 0.5, T.outro.t1, t);
    if (end < 1) {
      let cur = T.legs.findIndex((l) => t < l.t1) + 1; // the stop we're heading for
      if (!T.legs.length || (cur === 0)) cur = n - 1;
      if (T.legs.length && t < T.legs[0].t0) cur = 0;
      const placed = [];
      for (const i of [cur, cur - 1]) {
        if (i < 0) continue;
        const s = T.pts[i], l = T.legs[i - 1], next = T.legs[i];
        let a = i ? step(lerp(l.t0, l.t1, 0.12), lerp(l.t0, l.t1, 0.34), t) : step(1.0, 1.4, t);
        if (next && i < cur) a *= 1 - step(lerp(next.t0, next.t1, 0.5), lerp(next.t0, next.t1, 0.78), t);
        if (i === n - 1) a *= 1 - end;
        if (a <= 0) continue;
        const [x, y, vis] = project(V, s.v);
        if (!vis || x < 0 || y < 0 || x > V.W || y > V.H) continue;
        const pop = lerp(0.86, 1, a);
        let box = this.tag(ctx, u, s, x, y, pop, false), below = false;
        if (placed.some((b) => hit(b, box))) { below = true; box = this.tag(ctx, u, s, x, y, pop, true); if (placed.some((b) => hit(b, box))) continue; }
        placed.push(box);
        ctx.save(); ctx.globalAlpha = a; this.tag(ctx, u, s, x, y, pop, below, true, tint(i)); ctx.restore();
      }
    }
    if (end > 0) {
      const key = V.W + "x" + V.H;
      if (!this.finale || this.finale.key !== key) { // pick which names fit in the closing shot
        const F = this.view(T.total, V.W, V.H), boxes = [], keep = [], seen = new Set();
        const floor = V.H * (this.opts.stats === false ? 0.94 : 0.74);
        const order = [n - 1, 0, ...T.pts.map((_, i) => i)].filter((i) => { const k = T.pts[i].lon.toFixed(1) + "," + T.pts[i].lat.toFixed(1); return !seen.has(k) && seen.add(k); });
        for (const i of order) {
          const [x, y, vis] = project(F, T.pts[i].v);
          if (!vis) continue;
          for (const below of [false, true]) {
            const b = this.tag(ctx, u, T.pts[i], x, y, 0.78, below);
            if (b[1] < 0 || b[1] + b[3] > floor || boxes.some((c) => hit(b, c))) continue;
            boxes.push(b); keep.push([i, below]); break;
          }
        }
        this.finale = { key, keep };
      }
      for (const [i, below] of this.finale.keep) {
        const [x, y, vis] = project(V, T.pts[i].v);
        if (vis) { ctx.save(); ctx.globalAlpha = end; this.tag(ctx, u, T.pts[i], x, y, 0.78, below, true, tint(i)); ctx.restore(); }
      }
    }
  }
  get paper() { return this.opts.style === "paper"; }
  get ink() { return this.paper ? "#2c2820" : "#fff"; }
  glow(a) { return this.paper ? `rgba(255,251,238,${a})` : `rgba(0,0,0,${a})`; }
  km(n) { return Math.round(this.opts.units === "mi" ? n * 0.621371 : n).toLocaleString("en-US").replace(/,/g, "\u2009"); }
  distance(ctx, V, u, t) {
    for (const l of this.T.legs) {
      const d = t - l.t1;
      if (d < -0.15 || d > 1 || l.km < 1 || t > this.T.outro.t0 + 0.4) continue;
      const [x, y, vis] = project(V, l.b);
      if (!vis) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(step(-0.15, 0.1, d), 1 - step(0.65, 1, d));
      ctx.font = `600 ${15 * u}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle = this.ink;
      ctx.shadowColor = this.glow(0.9); ctx.shadowBlur = 6 * u;
      ctx.fillText(`+${this.km(l.km)} ${this.opts.units === "mi" ? "mi" : "km"}`, x, y + (34 - 8 * step(-0.15, 0.3, d)) * u);
      ctx.restore();
    }
  }
  days(ctx, W, H, u, t) {
    const { T, opts: o } = this, runs = [];
    for (const l of T.legs) { // neighbours on the same day share one label
      const text = dayText(T.pts, T.pts[l.i], o.days), end = T.legs[l.i]?.t0 ?? T.outro.t0 + 0.5, r = runs.at(-1);
      if (text && r && r.text === text && r.t1 === l.t0) r.t1 = end; else if (text) runs.push({ text, t0: l.t0, t1: end });
    }
    for (const { text, t0, t1 } of runs) {
      const a = Math.min(step(t0, t0 + 0.22, t), 1 - step(t1 - 0.18, t1, t));
      if (a <= 0) continue;
      const f = 21 * u, h = 38 * u, y = H * (H > W * 1.3 ? 0.11 : 0.075);
      ctx.save();
      ctx.globalAlpha = a; ctx.font = `650 ${f}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const w = ctx.measureText(text).width + 32 * u;
      ctx.fillStyle = this.paper ? "rgba(255,251,240,.88)" : "rgba(10,15,19,.66)"; ctx.beginPath(); ctx.roundRect((W - w) / 2, y - h / 2, w, h, h / 2); ctx.fill();
      ctx.fillStyle = this.ink; ctx.fillText(text, W / 2, y + f * 0.05);
      ctx.restore();
    }
  }
  photo(ctx, V, u, t) {
    this.T.pts.forEach((s, i) => {
      const im = s.photo && this.photos.get(s.photo);
      if (!(im instanceof Image)) return;
      const a = i ? s.arrive : 1.2, b = i ? s.leave ?? a + 1.8 : this.T.intro.t1 + 0.4;
      const k = Math.min(step(a, a + 0.35, t), 1 - step(b - 0.3, b, t));
      if (k <= 0) return;
      const [x, y] = project(V, s.v), box = 190 * u, r = im.width / im.height, w = r > 1 ? box : box * r, h = r > 1 ? box / r : box, m = 7 * u;
      ctx.save();
      ctx.globalAlpha = Math.min(1, k * 1.4);
      ctx.translate(clamp(x, w / 2 + 14 * u, V.W - w / 2 - 14 * u), clamp(y - h / 2 - 56 * u, h / 2 + 14 * u, V.H - h / 2 - 14 * u) + (1 - k) * 22 * u);
      ctx.rotate((i % 2 ? 1 : -1) * 0.045); ctx.scale(lerp(0.75, 1, k), lerp(0.75, 1, k));
      ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = 24 * u; ctx.shadowOffsetY = 8 * u;
      ctx.fillStyle = "#fffdf7"; ctx.fillRect(-w / 2 - m, -h / 2 - m, w + 2 * m, h + 2 * m);
      ctx.shadowColor = "transparent"; ctx.drawImage(im, -w / 2, -h / 2, w, h);
      ctx.restore();
    });
  }
  country(ctx, W, H, u, t) {
    for (const e of this.T.entries) {
      if (t < e.t0 || t > e.t1) continue;
      const name = countryName(e.cc), chars = [...name], n = Math.ceil(clamp((t - e.t0 - 0.12) / 0.55, 0, 1) * chars.length);
      const f = 34 * u, flag = this.flags.get(e.cc), fh = f * 0.78, fw = flag instanceof Image ? fh * 1.5 : 0, gap = fw ? 12 * u : 0;
      ctx.save();
      ctx.font = `700 ${f}px ${FONT}`;
      const shown = chars.slice(0, n).join(""), w = fw + gap + ctx.measureText(shown).width, x = (W - w) / 2, y = H * 0.9;
      ctx.globalAlpha = Math.min(step(e.t0, e.t0 + 0.2, t), 1 - step(e.t1 - 0.3, e.t1, t));
      ctx.shadowColor = this.glow(0.75); ctx.shadowBlur = 14 * u;
      if (fw) { ctx.save(); ctx.beginPath(); ctx.roundRect(x, y - fh / 2, fw, fh, fh * 0.13); ctx.fillStyle = "#000"; ctx.fill(); ctx.shadowColor = "transparent"; ctx.clip(); ctx.drawImage(flag, x, y - fh / 2, fw, fh); ctx.restore(); }
      ctx.fillStyle = this.ink; ctx.textBaseline = "middle"; ctx.textAlign = "left"; ctx.fillText(shown, x + fw + gap, y + f * 0.04);
      ctx.restore();
    }
  }
  ending(ctx, W, H, u, t) {
    const { T, opts: o } = this, a0 = T.outro.t0 + 0.7;
    ctx.save();
    if (o.title) {
      const a = Math.max(Math.min(step(0.25, 0.7, t), 1 - step(T.intro.t1 - 0.5, T.intro.t1, t)), step(a0, a0 + 0.6, t));
      if (a > 0) {
        let f = 40 * u; ctx.font = `700 ${f}px ${FONT}`;
        const w = ctx.measureText(o.title).width; if (w > W * 0.88) { f *= (W * 0.88) / w; ctx.font = `700 ${f}px ${FONT}`; }
        ctx.globalAlpha = a; ctx.fillStyle = this.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.shadowColor = this.glow(0.8); ctx.shadowBlur = 18 * u;
        ctx.fillText(o.title, W / 2, H * (H > W * 1.3 ? 0.13 : 0.1));
        ctx.shadowColor = "transparent";
      }
    }
    const a = step(a0, a0 + 0.6, t);
    if (a > 0 && o.stats !== false) {
      const g = ctx.createLinearGradient(0, H * 0.6, 0, H); const c = this.paper ? "233,223,199" : "4,7,11"; g.addColorStop(0, `rgba(${c},0)`); g.addColorStop(this.paper ? 0.55 : 1, `rgba(${c},.88)`);
      ctx.globalAlpha = a; ctx.fillStyle = g; ctx.fillRect(0, H * 0.6, W, H * 0.4);
      const mi = o.units === "mi", s = T.totals, up = 1 - (1 - clamp((t - a0) / 1.5, 0, 1)) ** 3;
      const one = (n, w) => (n === 1 ? w.replace(/ies$/, "y").replace(/(ss)?(s|es)$/, (m) => (m.startsWith("sses") ? "ss" : "")) : w);
      const cols = [[s.places, one(s.places, "places")], ...(s.legs ? [[s.legs, one(s.legs, s.legWord)]] : []), [s.countries, one(s.countries, "countries")], ...(s.legs ? [[this.km(s.km * up), mi ? "miles" : "km"]] : [])];
      const span = Math.min(W * 0.9, 620 * u), y = H - 66 * u;
      ctx.textAlign = "center"; ctx.fillStyle = this.ink;
      cols.forEach(([n, w], i) => {
        const x = W / 2 + ((i + 0.5) / cols.length - 0.5) * span, k = step(a0 + i * 0.1, a0 + 0.5 + i * 0.1, t);
        ctx.globalAlpha = k; ctx.textBaseline = "alphabetic";
        const txt = typeof n === "number" ? String(Math.round(n * up)) : n;
        ctx.font = `700 ${38 * u}px ${FONT}`; const w0 = ctx.measureText(txt).width, max = span / cols.length - 8 * u;
        if (w0 > max) ctx.font = `700 ${(38 * u * max) / w0}px ${FONT}`;
        ctx.fillText(txt, x, y + (1 - k) * 14 * u);
        ctx.globalAlpha = k * 0.75; ctx.font = `500 ${15 * u}px ${FONT}`; ctx.fillText(w, x, y + 22 * u + (1 - k) * 14 * u);
      });
    }
    if (a > 0 && needsTiles(o.style)) { // the map pictures' licence asks for this credit
      ctx.globalAlpha = a * 0.55; ctx.fillStyle = "#fff"; ctx.font = `400 ${8.5 * u}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "alphabetic";
      ctx.fillText("Imagery: NASA Blue Marble · Sentinel-2 cloudless by EOX (modified Copernicus data 2016)", W / 2, H - 10 * u);
    }
    ctx.restore();
  }
}
