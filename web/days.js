// The optional day of each leg, kept as "2026-10-14" on the stop it leads to.
export const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d || "") && !Number.isNaN(Date.parse(d));
const at = (d) => Date.parse(d + "T00:00:00Z");
export const shiftDay = (d, n) => new Date(at(d) + n * 864e5).toISOString().slice(0, 10);
export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const lang = () => (/^en/i.test(navigator.language || "") ? navigator.language : "en-GB");
// The words shown for one leg's day: a date, or "Day 3" counted from the trip's earliest day.
export function dayText(stops, stop, how) {
  if (!isDay(stop.day)) return "";
  if (how === "count") return `Day ${Math.round((at(stop.day) - Math.min(...stops.slice(1).filter((s) => isDay(s.day)).map((s) => at(s.day)))) / 864e5) + 1}`;
  return new Intl.DateTimeFormat(lang(), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(at(stop.day));
}
