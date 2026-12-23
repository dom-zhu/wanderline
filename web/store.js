import { isDay } from "./days.js";
// Trips are kept in this browser only (IndexedDB, so photos fit).
const open = () => new Promise((res, rej) => { const r = indexedDB.open("wanderline", 1); r.onupgradeneeded = () => r.result.createObjectStore("trips", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const run = async (mode, f) => { const db = await open(); try { return await new Promise((res, rej) => { const r = f(db.transaction("trips", mode).objectStore("trips")); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); } finally { db.close(); } };
export const saveTrip = (t) => run("readwrite", (s) => s.put(t));
export const dropTrip = (id) => run("readwrite", (s) => s.delete(id));
export const allTrips = async () => (await run("readonly", (s) => s.getAll())).sort((a, b) => b.at - a.at);

// A trip as a link. It sits after the #, which browsers never send to the server.
const b64 = (u) => btoa(String.fromCharCode(...u)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const M = ["plane", "train", "car", "boat", "walk", "bus"]; // order is part of old links: only add to the end
export const toLink = (trip) => {
  const d = { t: trip.opts.title || "", o: { style: trip.opts.style, colors: trip.opts.colors, speed: trip.opts.speed, units: trip.opts.units, shape: trip.opts.shape, days: trip.opts.days }, s: trip.stops.map((s) => [s.name, s.cc, +s.lat.toFixed(4), +s.lon.toFixed(4), Math.max(0, M.indexOf(s.mode)), ...(isDay(s.day) ? [s.day] : [])]) };
  return `${location.origin}/#trip=${b64(new TextEncoder().encode(JSON.stringify(d)))}`;
};
export const fromLink = (hash) => {
  const m = hash.match(/#trip=([\w-]+)/);
  if (!m) return null;
  try {
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
    const stops = d.s.slice(0, 200).map(([name, cc, lat, lon, mode, day]) => ({ name: String(name).slice(0, 60), cc: /^[A-Z]{2}$/.test(cc) ? cc : "", lat: +lat, lon: +lon, mode: M[mode] || "plane", ...(isDay(day) ? { day } : {}) })).filter((s) => Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180);
    return stops.length ? { stops, opts: { ...d.o, title: String(d.t || "").slice(0, 60) } } : null;
  } catch { return null; }
};
