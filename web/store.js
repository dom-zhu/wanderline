import { isDay } from "./days.js";
import { MODE_LIST as M, cleanTrip, cleanOpts } from "./trip.js";
// Trips are kept in this browser (IndexedDB, so photos fit). Ones with a private
// link are also saved online: see online.js.
const open = () => new Promise((res, rej) => { const r = indexedDB.open("wanderline", 1); r.onupgradeneeded = () => r.result.createObjectStore("trips", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const run = async (mode, f) => { const db = await open(); try { return await new Promise((res, rej) => { const r = f(db.transaction("trips", mode).objectStore("trips")); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } finally { db.close(); } };
export const saveTrip = (t) => run("readwrite", (s) => s.put(t));
export const dropTrip = (id) => run("readwrite", (s) => s.delete(id));
export const allTrips = async () => (await run("readonly", (s) => s.getAll())).sort((a, b) => b.at - a.at);

// A copy of a trip, packed into a link. Whoever opens it gets their own trip:
// it can't change, or lead back to, the one it came from.
const b64 = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const toLink = (trip) => {
  const { style, colors, speed, units, shape, days } = trip.opts;
  const d = { t: trip.opts.title || "", o: { style, colors, speed, units, shape, days }, s: trip.stops.map((s) => [s.name, s.cc, +s.lat.toFixed(4), +s.lon.toFixed(4), Math.max(0, M.indexOf(s.mode)), ...(isDay(s.day) ? [s.day] : [])]) };
  return `${location.origin}/#trip=${b64(new TextEncoder().encode(JSON.stringify(d)))}`;
};
export const fromLink = (hash) => {
  const m = hash.match(/#trip=([\w-]+)/);
  if (!m) return null;
  try {
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
    const { stops } = cleanTrip({ stops: d.s.map(([name, cc, lat, lon, mode, day]) => ({ name, cc, lat, lon, mode: M[mode], day })) });
    return stops.length ? { stops, opts: cleanOpts({ ...d.o, title: d.t }) } : null;
  } catch { return null; }
};
