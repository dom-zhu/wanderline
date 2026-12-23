import assert from "node:assert"; import { buildTimeline, arcPoint } from "../web/timeline.js"; import { makeView, project, vec, angle, lonLat } from "../web/geo.js";
const P = (name, cc, lat, lon, mode) => ({ name, cc, lat, lon, mode });
const trip = [P("Shanghai","CN",31.23,121.47),P("Harbin","CN",45.75,126.65),P("Yanji","CN",42.9,129.5),P("Shanghai","CN",31.23,121.47),P("Dali","CN",25.6,100.2),P("Tokyo","JP",35.68,139.7),P("Kanazawa","JP",36.6,136.6),P("Noto","JP",37.12,137)];
for (const [name, stops] of Object.entries({ trip, one: trip.slice(0, 1), dateline: [P("Auckland","NZ",-36.8,174.7),P("Honolulu","US",21.3,-157.8),P("LA","US",34,-118)], antipodes: [P("Madrid","ES",40.4,-3.7),P("Wellington","NZ",-41.3,174.8)], same: [trip[0], trip[0]], polar: [P("Longyearbyen","SJ",78.2,15.6),P("Ushuaia","AR",-54.8,-68.3)], round: [P("a","FR",48.8,2.3),P("b","AU",-33.9,151.2),P("c","US",40.7,-74),P("a","FR",48.8,2.3)] })) {
  const T = buildTimeline(stops); let prev = null, maxPan = 0, off = 0, back = 0;
  for (let t = 0; t <= T.total; t += 1 / 60) {
    const k = T.camera(t); assert([...k.c, k.km].every(Number.isFinite), name + " NaN at " + t);
    if (prev) maxPan = Math.max(maxPan, angle(prev.c, k.c) * 6371 / k.km); prev = k;
    const l = T.legs.find((l) => t >= l.t0 && t <= l.t1);
    if (l) { const V = makeView(k.c, k.km, 540, 540); const u = (t - l.t0) / (l.t1 - l.t0); const { travel } = await import("../web/timeline.js"); const q = project(V, arcPoint(l, travel(u))); if (q[0] < 0 || q[0] > 540 || q[1] < 0 || q[1] > 540) off++; if (!q[2]) back++; }
  }
  const e = T.camera(T.total), V = makeView(e.c, e.km, 540, 540); const hidden = T.pts.filter((p) => { const q = project(V, p.v); return !q[2] || q[0] < 10 || q[0] > 530 || q[1] < 10 || q[1] > 530; }).map((p) => p.name);
  console.log(name.padEnd(10), "len", T.total.toFixed(1) + "s", "max pan/frame", (maxPan * 100).toFixed(1) + "% of width", "traveller off-screen frames", off, back, "| end km", e.km | 0, "not in final shot:", hidden.join() || "none", "|", JSON.stringify(T.totals));
  if (!["antipodes", "polar", "round"].includes(name)) assert.equal(hidden.length, 0); assert.equal(off, 0);
}
