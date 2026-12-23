// Trips with a private link are saved online. The link holds the key after the #,
// which browsers never send with a page request; it is the only way to the trip.
import { cleanTrip } from "./trip.js";
const by = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => x.toString(16).padStart(2, "0")).join(""); // this page, so it can tell its own saves apart
export const linkFor = (key) => `${location.origin}/#t=${key}`;
export const keyIn = (hash) => hash.match(/^#t=([\w-]{22})$/)?.[1];
class Refused extends Error { constructor(status, d) { super("HTTP " + status); this.status = status; this.d = d; } }
async function call(method, path, key, body, extra) {
  const json = body && !(body instanceof Uint8Array);
  const r = await fetch("/api/" + path, { method, headers: { ...(key ? { authorization: "Bearer " + key } : {}), ...(json ? { "content-type": "application/json" } : {}) }, body: json ? JSON.stringify(body) : body, cache: "no-store", ...extra });
  if (!r.ok) throw new Refused(r.status, await r.json().catch(() => ({})));
  return r;
}
// photos are kept once each, named by their contents
const bytesOf = (url) => Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) => c.charCodeAt(0));
const ids = new Map();
async function photoId(url) {
  if (!ids.has(url)) ids.set(url, [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytesOf(url)))].map((x) => x.toString(16).padStart(2, "0")).join(""));
  return ids.get(url);
}
async function packed(trip) { return cleanTrip({ opts: trip.opts, stops: await Promise.all(trip.stops.map(async (s) => ({ ...s, photo: s.photo ? await photoId(s.photo) : undefined }))) }); }
async function sendPhotos(trip, missing) {
  const by = new Map(); for (const s of trip.stops) if (s.photo) by.set(await photoId(s.photo), s.photo);
  let left = 0;
  for (const id of missing || []) if (by.has(id)) try { await call("PUT", "photo/" + id, trip.key, bytesOf(by.get(id))); } catch (e) { if (!e.status || e.status === 429) throw e; if (e.status !== 409) left++; }
  return left; // photos there was no room for
}
export async function create(trip) {
  const { key, rev, missing } = await (await call("POST", "trip", null, { trip: await packed(trip), by })).json();
  Object.assign(trip, { key, rev, dirty: false });
  try { return await sendPhotos(trip, missing); } catch { trip.dirty = true; return 0; } // the next save sends the rest
}
export async function send(trip) {
  const { rev, missing } = await (await call("PUT", "trip", trip.key, { trip: await packed(trip), rev: trip.rev, by })).json();
  trip.rev = rev;
  return sendPhotos(trip, missing);
}
// the page is closing: small, quick, and allowed to outlive it
export const sendLast = async (trip) => { try { await call("PUT", "trip", trip.key, { trip: await packed(trip), rev: trip.rev, by }, { keepalive: true }); } catch {} };
export const turnOff = async (trip) => { try { await call("DELETE", "trip", trip.key); } catch (e) { if (e.status !== 404) throw e; } };
// what's online now; `have` is this device's copy, to save fetching photos twice
export async function load(key, have, knownRev) {
  const { trip, rev } = await (await call("GET", "trip", key)).json();
  if (rev === knownRev) return null;
  const { opts, stops } = cleanTrip(trip), pics = new Map();
  for (const s of have?.stops || []) if (s.photo) pics.set(await photoId(s.photo), s.photo);
  await Promise.all([...new Set(stops.map((s) => s.photo).filter((h) => h && !pics.has(h)))].map(async (h) => {
    try { const b = await (await call("GET", "photo/" + h, key)).blob(); pics.set(h, await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); })); } catch {}
  }));
  return { opts, rev, stops: stops.map(({ photo, ...s }) => (pics.has(photo) ? { ...s, photo: pics.get(photo) } : s)) };
}
