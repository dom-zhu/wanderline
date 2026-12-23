// Finding places. The built-in list (data/places.py) answers instantly and needs
// no outside service; OpenStreetMap, through Photon, adds what it doesn't have.
// To use another service, replace searchWorld(): it takes the typed text and
// returns [{ name, cc, lat, lon, area, kind }].
import { kmBetween, vec } from "./geo.js";
const plain = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’'`.]/g, "").replace(/-/g, " ").trim();
let cities = null;
async function getList() { // a dropped connection shouldn't leave search broken until the page is reloaded
  for (let i = 0; ; i++) {
    try { const r = await fetch(window.ASSETS.cities, i ? { cache: "reload" } : {}); if (!r.ok) throw new Error("HTTP " + r.status); return await r.text(); }
    catch (e) { if (i === 3) throw e; await new Promise((ok) => setTimeout(ok, 600 * (i + 1))); }
  }
}
export const loadCities = (() => { let p; return () => (p ||= getList().then((txt) => {
  cities = txt.trim().split("\n").map((l) => { const [name, cc, lat, lon, pop, area, alt, kind] = l.split("\t"); return { name, cc, lat: +lat, lon: +lon, pop: +pop, area, kind, key: plain(name), alt: alt ? alt.split("|") : null, akey: alt ? "|" + plain(alt) + "|" : "" }; });
}).catch(() => { p = null; })); })();

// "31.2, 121.4", or a Google/Apple Maps link that has coordinates in it
export function coords(q) {
  const m = q.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || q.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || q.match(/[?&](?:ll|q|query|center)=(-?\d+\.?\d*)(?:,|%2C)\s*(-?\d+\.?\d*)/) || q.match(/^\s*(-?\d{1,2}(?:\.\d+)?)[,\s]+(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if (!m) return null;
  const lat = +m[1], lon = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}
export function nearest(lat, lon) {
  const v = vec(lon, lat); let best = null, d = 1e9;
  for (const c of cities || []) { if (c.kind || Math.abs(c.lat - lat) > 6) continue; const k = kmBetween(v, vec(c.lon, c.lat)); if (k < d) { d = k; best = c; } }
  return best && { ...best, km: d };
}
export function searchLocal(q, max = 8) {
  const [first, ...rest] = q.split(","), k = plain(first), hint = plain(rest.join(" "));
  if (!cities || !k) return [];
  const names = new Intl.DisplayNames(["en"], { type: "region" }), hits = [];
  for (const c of cities) {
    const i = c.key.indexOf(k);
    let fit = i < 0 || (i && c.key[i - 1] !== " ") ? null : c.key === k ? 1.6 : i ? -2 : 0, called = c.name;
    if (!(fit > 0) && c.akey.includes("|" + k)) { // known by another name
      const whole = c.akey.includes("|" + k + "|"), f = whole ? 1.4 : -0.6;
      if (fit === null || f > fit) { fit = f; const a = c.alt.find((x) => (whole ? plain(x) === k : plain(x).startsWith(k))); if (a && /^[A-Z][^|]{3,}$/.test(a) && a !== a.toUpperCase()) called = a; }
    }
    if (fit === null) continue;
    let s = Math.log10(c.pop + 10) + fit;
    if (hint) { if (plain(names.of(c.cc)).startsWith(hint) || c.cc.toLowerCase() === hint || plain(c.area || "").startsWith(hint)) s += 9; else s -= 4; }
    hits.push([s, called === c.name ? c : { ...c, name: called }]);
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, max).map(([, c]) => c);
}
export async function searchWorld(q, signal) {
  const r = await Promise.race([fetch("https://photon.komoot.io/api/?limit=7&q=" + encodeURIComponent(q), { signal }), new Promise((_, no) => setTimeout(() => no(new Error("too slow")), 6000))]);
  if (!r.ok) throw new Error("HTTP " + r.status);
  return (await r.json()).features.filter((f) => f.geometry && f.properties.countrycode).map((f) => {
    const p = f.properties, [lon, lat] = f.geometry.coordinates;
    return { name: p.name || p.city || q, cc: p.countrycode.toUpperCase(), lat, lon, area: [p.city, p.state].filter((x) => x && x !== p.name)[0] || "", kind: (p.osm_value || "").replace(/_/g, " ") };
  });
}
export function merge(a, b) {
  const out = [...a];
  for (const x of b) if (!out.some((y) => kmBetween(vec(x.lon, x.lat), vec(y.lon, y.lat)) < 25 && plain(x.name) === plain(y.name))) out.push(x);
  return out;
}
