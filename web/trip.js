// The shape of a trip when it leaves the browser. Used by the page and by the
// server, so nothing unexpected gets in from either side.
import { isDay } from "./days.js";
export const MODE_LIST = ["plane", "train", "car", "boat", "walk", "bus"]; // order is part of copied links: only add to the end
const ONE_OF = { style: ["satellite", "dusk", "midnight", "paper"], colors: ["confetti", "sunset", "ocean", "chalk"], speed: ["slow", "normal", "fast"], units: ["km", "mi"], shape: ["square", "portrait", "tall", "wide"], days: ["date", "count"] };
const YES_NO = ["labels", "countries", "distance", "photos", "stats"];
const text = (s, n) => String(s ?? "").replace(/[\u0000-\u001f]/g, " ").slice(0, n);
export const isPhotoId = (h) => /^[0-9a-f]{64}$/.test(h || "");
export function cleanOpts(o) {
  const out = { title: text(o?.title, 60) };
  for (const k in ONE_OF) if (ONE_OF[k].includes(o?.[k])) out[k] = o[k];
  for (const k of YES_NO) if (typeof o?.[k] === "boolean") out[k] = o[k];
  for (const k of ["size", "fps"]) if (Number.isInteger(o?.[k]) && o[k] > 0 && o[k] <= 4320) out[k] = o[k];
  return out;
}
export const cleanStop = (s) => {
  const lat = Number(s?.lat), lon = Number(s?.lon);
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) return null;
  return { name: text(s.name, 60), cc: /^[A-Z]{2}$/.test(s.cc) ? s.cc : "", lat: +lat.toFixed(5), lon: +lon.toFixed(5), mode: MODE_LIST.includes(s.mode) ? s.mode : "plane", ...(isDay(s.day) ? { day: s.day } : {}), ...(isPhotoId(s.photo) ? { photo: s.photo } : {}) };
};
export const cleanTrip = (d) => ({ opts: cleanOpts(d?.opts), stops: (Array.isArray(d?.stops) ? d.stops : []).slice(0, 200).map(cleanStop).filter(Boolean) });
