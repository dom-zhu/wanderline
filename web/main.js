import { Film, PALETTES, STYLES, countryName, needsTiles } from "./film.js";
import { Globe, tilesFor } from "./globe.js";
import { exportVideo, sizeOf } from "./export.js";
import { dayText, isDay, shiftDay, today } from "./days.js";
import { coords, loadCities, merge, nearest, searchLocal, searchWorld } from "./places.js";
import { create, keyIn, linkFor, load, send, sendLast, turnOff } from "./online.js";
import { allTrips, dropTrip, fromLink, saveTrip, toLink } from "./store.js";
import { clamp, kmBetween, norm, vec } from "./geo.js";

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const icon = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="${d}"/></svg>`;
const uid = () => Math.random().toString(36).slice(2, 10);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
let toastTimer;
const toast = (t) => { $("#toast").textContent = t; $("#toast").classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => $("#toast").classList.remove("on"), 2600); };

const DEFAULTS = { title: "", style: "satellite", colors: "confetti", speed: "normal", units: "km", days: "date", shape: "square", size: 1080, fps: 30, labels: true, countries: true, distance: true, photos: true, stats: true };
const S = (name, cc, lat, lon, mode = "plane") => ({ name, cc, lat, lon, mode });
const SAMPLE = [S("Lisbon", "PT", 38.72, -9.14), S("Marrakesh", "MA", 31.63, -8.0), S("Rome", "IT", 41.89, 12.48), S("Florence", "IT", 43.77, 11.25, "train"), S("Istanbul", "TR", 41.01, 28.95), S("Tbilisi", "GE", 41.69, 44.83), S("Kathmandu", "NP", 27.7, 85.32), S("Bangkok", "TH", 13.75, 100.5), S("Ko Samui", "TH", 9.51, 100.01, "boat")];
const newTrip = (stops = [], opts = {}) => ({ id: uid(), at: Date.now(), stops: stops.map((s) => ({ ...s, id: uid() })), opts: { ...DEFAULTS, ...opts } });

let trip = newTrip(SAMPLE, { title: "" }), film, flags = {}, sample = true;
let t = 0, playing = false, last = 0, dirty = true, exporting = false;
const view = $("#view"), ctx = view.getContext("2d", { alpha: false });

// ------------------------------------------------------------- preview ----
const PREVIEW = 720;
function refresh(keepTime = true) { // the trip changed: rebuild the film
  const T = film.set(trip.stops, trip.opts);
  const [W, H] = sizeOf(trip.opts.shape, PREVIEW);
  if (view.width !== W || view.height !== H) { view.width = W; view.height = H; }
  if (!keepTime) t = 0;
  t = T ? Math.min(t, T.total) : 0;
  if (!T) stop();
  $("#empty").classList.toggle("hidden", !!T);
  $("#play").disabled = $("#seek").disabled = $("#make").disabled = !T;
  $("#ticks").replaceChildren(...(T ? T.pts.map((p) => { const i = el("i"); i.style.left = `${(p.arrive / T.total) * 100}%`; return i; }) : []));
  $("#make").textContent = T ? `Make video (${mmss(T.total)})` : "Add a place first";
  $("#count").textContent = trip.stops.length || "";
  if (!T) { $("#time").textContent = "0:00"; $("#seek").value = 0; ctx.fillStyle = "#0a0f12"; ctx.fillRect(0, 0, W, H); }
  film.load().then(() => (dirty = true));
  dirty = true;
  clearTimeout(warmTimer);
  warmKey = "";
  if (T) warmTimer = setTimeout(() => warm(), 700);
}
const tilesOver = (W, H, every) => { // every map tile the film will show
  const need = new Map();
  for (let s = 0; s <= film.T.total + every; s += every) for (const k of tilesFor(film.view(Math.min(s, film.T.total), W, H))) need.set(`${k.z}/${k.x}/${k.y}`, k);
  return [...need.values()];
};
async function fetchAll(list, progress, dead = () => false) {
  let i = 0, n = 0;
  await Promise.all(Array.from({ length: 12 }, async () => { while (i < list.length && !dead()) { const k = list[i++]; await film.globe.blob(k.z, k.x, k.y); progress(++n / list.length); } }));
}
let warmTimer, warmKey = "", warmth = 1, warming = null;
function warm() {
  const key = JSON.stringify([trip.stops.map((s) => [s.lat, s.lon, !!s.photo, s.mode]), trip.opts.shape, trip.opts.speed, trip.opts.stats, needsTiles(trip.opts.style)]);
  if (key === warmKey) return warming;
  warmKey = key;
  if (!film.T || !needsTiles(trip.opts.style)) { warmth = 1; return (warming = Promise.resolve()); }
  warmth = 0;
  return (warming = fetchAll(tilesOver(view.width, view.height, 0.12), (p) => { if (warmKey === key) warmth = p; }, () => warmKey !== key));
}
async function start() {
  if (!film.T || exporting) return;
  if (t >= film.T.total - 0.05) t = 0;
  const w = warm(), note = $("#loading");
  playing = true; paint();
  if (warmth < 1) {
    const tick = setInterval(() => { note.textContent = `Loading map ${Math.round(warmth * 100)}%`; note.classList.toggle("hidden", !playing); }, 100);
    await Promise.race([w, new Promise((r) => setTimeout(r, 20000))]);
    clearInterval(tick); note.classList.add("hidden");
    if (!playing) return;
  }
  await film.globe.ready(film.view(t, view.width, view.height)).catch(() => {});
  if (!playing) return;
  last = performance.now(); running = true;
}
let running = false;
function stop() { playing = running = false; $("#loading").classList.add("hidden"); paint(); }
function paint() {
  document.body.classList.toggle("playing", playing);
  $("#play").setAttribute("aria-label", playing ? "Pause" : "Play");
  $("#bigPlay").classList.toggle("hidden", playing || !film?.T || t > 0.05);
}
function loop(now) {
  requestAnimationFrame(loop);
  if (exporting || !film?.T) return;
  if (running) {
    t += Math.min(0.1, (now - last) / 1000); last = now;
    if (t >= film.T.total) { t = film.T.total; stop(); }
    dirty = true;
    if (needsTiles(trip.opts.style)) for (const k of tilesFor(film.view(Math.min(t + 0.6, film.T.total), view.width, view.height))) film.globe.texture(k.z, k.x, k.y);
  }
  if (!dirty) return;
  dirty = false;
  film.frame(ctx, t, view.width, view.height);
  if (!seeking) $("#seek").value = Math.round((t / film.T.total) * 1000);
  $("#time").textContent = `${mmss(t)} / ${mmss(film.T.total)}`;
}
let seeking = false;
$("#play").onclick = $("#bigPlay").onclick = () => (playing ? stop() : start());
view.onclick = () => (playing ? stop() : start());
$("#seek").oninput = () => { if (!film.T) return; seeking = true; running = false; playing = false; t = ($("#seek").value / 1000) * film.T.total; dirty = true; paint(); };
$("#seek").onchange = () => (seeking = false);
$("#full").onclick = () => document.body.classList.toggle("fullscreen");
document.addEventListener("keydown", (e) => {
  if (e.target.closest("input, textarea, select, button, dialog")) return;
  if (e.key === " ") { e.preventDefault(); playing ? stop() : start(); }
  if (e.key === "Escape") document.body.classList.remove("fullscreen");
});

// ------------------------------------------------------------- changes ----
let saveTimer;
function changed({ list = true, keep = true } = {}) {
  if (list) renderStops();
  refresh(keep);
  if (sample) return;
  if (trip.key) { trip.dirty = true; edits++; soon(trip); }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 400);
}
async function save() { if (sample || (!trip.stops.length && !trip.key)) return; trip.at = Date.now(); try { await saveTrip(trip); } catch { toast("Couldn't save. This browser's storage may be full or blocked."); } }
addEventListener("pagehide", () => { save(); if (trip.key && trip.dirty && !clash) sendLast(trip); });
function mine() { // first edit turns the example into the visitor's own trip
  if (sample) { sample = false; $("#sample").classList.add("hidden"); }
}
function openTrip(x, isSample = false) {
  if (trip !== x && trip.key && trip.dirty && !clash) push(trip); // don't leave the last one half saved
  stop(); trip = { ...x, opts: { ...DEFAULTS, ...x.opts } }; sample = isSample; clash = false;
  history.replaceState(null, "", trip.key ? linkFor(trip.key) : "/"); status();
  if (!STYLES[trip.opts.style]) trip.opts.style = "satellite";
  $("#sample").classList.toggle("hidden", !isSample);
  nextBy = (!isSample && trip.stops.length > 1 && trip.stops.at(-1).mode) || "plane";
  renderOptions(); renderStops(); refresh(false); paint();
}

// -------------------------------------------------------------- online ----
let edits = 0, pushTimer, sending = null, clash = false, trouble = "";
const isOpen = (x) => x.id === trip.id;
function status() {
  $("#online").classList.toggle("hidden", !trip.key);
  $("#online").textContent = clash ? "Waiting for you to choose a version" : trouble || (trip.dirty || sending ? "Saving…" : "Saved to your private link");
}
function soon(x, ms = 1200) { clearTimeout(pushTimer); pushTimer = setTimeout(() => push(x), ms); status(); }
function push(x) { // one save at a time, and another afterwards if there were more changes
  if (sending) return (sending = sending.then(() => pushNow(x)));
  sending = pushNow(x); const me = sending; me.finally(() => { if (sending === me) sending = null; status(); }); status();
  return sending;
}
async function pushNow(x) {
  if (isOpen(x)) x = trip;
  if (!x.key || !x.dirty || (isOpen(x) && clash)) return;
  const at = edits;
  try {
    const left = await send(x);
    if (edits === at || !isOpen(x)) x.dirty = false;
    trouble = left ? "Saved, but some photos didn't fit. They're still on this device." : "";
    await saveTrip(x).catch(() => {});
    if (x.dirty) soon(x);
  } catch (e) {
    if (e.status === 409 && isOpen(x)) { clash = e.d.rev; $("#clash").showModal(); }
    else if (e.status === 404) { delete x.key; delete x.rev; x.dirty = false; await saveTrip(x).catch(() => {}); if (isOpen(x)) { history.replaceState(null, "", "/"); toast("This trip's private link was turned off. It's still on this device."); } }
    else if (e.status === 413 || e.status === 507) trouble = e.status === 413 ? "This trip is too big to save online. It's still on this device." : "Online storage is full. Your trip is still on this device.";
    else { trouble = "Not saved online yet. Trying again…"; setTimeout(() => { if (x.dirty) push(x); }, 8000); }
  }
}
addEventListener("online", () => trip.dirty && push(trip));
// Shows what's online now, unless there are changes here that still need to go up.
async function catchUp() {
  const x = trip; if (!x.key || x.dirty || sending || exporting || drag) return;
  try {
    const now = await load(x.key, x, x.rev);
    if (!now || trip !== x || x.dirty || exporting || drag) return;
    const y = { ...x, stops: now.stops.map((s) => ({ ...s, id: uid() })), opts: now.opts, rev: now.rev }, keep = t;
    openTrip(y); t = Math.min(keep, film.T?.total || 0); dirty = true; await saveTrip(trip);
  } catch (e) { if (e.status === 404 && trip === x) { x.dirty = true; push(x); } } // push tidies up a link that was turned off
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) catchUp(); });
$("#clash").oncancel = (e) => e.preventDefault();
$("#clashNew").onclick = () => { $("#clash").close(); clash = false; trip.dirty = false; trip.rev = 0; catchUp(); };
$("#clashMine").onclick = () => { trip.rev = clash; clash = false; $("#clash").close(); push(trip); };
async function openKey(key) { // a private link was opened
  let mine; try { mine = (await allTrips()).find((x) => x.key === key); } catch {}
  if (mine) { openTrip(mine); mine.dirty ? push(trip) : catchUp(); return true; }
  try {
    const now = await load(key);
    openTrip({ ...newTrip(now.stops, now.opts), key, rev: now.rev, dirty: false }); save(); return true;
  } catch (e) { toast(e.status === 404 ? "That link doesn't open a trip. Check it was copied in full." : "Couldn't reach your trip. Check your connection and reload."); return e.status ? false : "wait"; }
}
addEventListener("hashchange", async () => {
  const key = keyIn(location.hash), copy = fromLink(location.hash);
  if (!key && !copy) return;
  await save();
  if (copy) { openTrip(newTrip(copy.stops, copy.opts)); save(); } else if (key !== trip.key) { if (!(await openKey(key))) history.replaceState(null, "", trip.key ? linkFor(trip.key) : "/"); }
});
const copyText = async (text, said) => { try { await navigator.clipboard.writeText(text); toast(said); } catch { prompt("Copy this link:", text); } };
function linkBox() {
  $("#linkNew").classList.toggle("hidden", !!trip.key); $("#linkHave").classList.toggle("hidden", !trip.key);
  $("#linkOut").value = trip.key ? linkFor(trip.key) : "";
}
$("#linkBtn").onclick = () => { linkBox(); $("#linkBox").showModal(); };
$("#linkMake").onclick = async () => {
  const b = $("#linkMake"), x = trip, at = edits; b.disabled = true; b.textContent = "Saving…";
  try {
    mine(); const left = await create(x); trouble = left ? "Saved, but some photos didn't fit. They're still on this device." : "";
    if (edits !== at) x.dirty = true;
    await save(); history.replaceState(null, "", linkFor(x.key)); linkBox(); status(); if (x.dirty) soon(x);
  } catch (e) { toast(e.status === 429 ? "Too many new links from here. Try again in an hour." : e.status === 507 ? "Online storage is full, so a link can't be made right now." : "Couldn't make the link. Check your connection and try again."); }
  b.disabled = false; b.textContent = "Create private link";
};
$("#linkOut").onfocus = () => $("#linkOut").select();
$("#linkCopy").onclick = () => copyText(linkFor(trip.key), "Private link copied");
$("#copyBtn").onclick = () => copyText(toLink(trip), trip.stops.some((s) => s.photo) ? "Link to share copied (without photos)" : "Link to share copied");
$("#linkOff").onclick = async () => {
  if (!confirm("Turn off this private link? It will stop working for everyone, for good. The trip stays on this device.")) return;
  clearTimeout(pushTimer); await sending;
  try { await turnOff(trip); } catch { return toast("Couldn't turn it off. Check your connection and try again."); }
  delete trip.key; delete trip.rev; trip.dirty = false; trouble = ""; await save(); history.replaceState(null, "", "/"); linkBox(); status(); toast("Private link turned off");
};

// --------------------------------------------------------------- route ----
const MODE_NAMES = { plane: "Plane", train: "Train", car: "Car", bus: "Bus", boat: "Boat", walk: "Walk" };
const MODE_ICONS = {
  plane: "M12 3c1 0 1.6 1.2 1.6 2.6V10l7.4 4.6v1.9l-7.4-2.3v4l2.2 1.6V21L12 20l-3.8 1v-1.2l2.2-1.6v-4L3 16.500v-1.900L10.400 10V5.600C10.400 4.200 11 3 12 3z",
  train: "M7 3.500h10a2 2 0 0 1 2 2V15a2.500 2.500 0 0 1-2.500 2.500h-9A2.500 2.500 0 0 1 5 15V5.500a2 2 0 0 1 2-2zM5 11h14M12 3.500V11M8.500 14.300h.01M15.500 14.300h.01M8.500 17.500 6.500 21M15.500 17.500l2 3.500",
  car: "M3.500 17v-4.500l2-1L7.300 7a1.500 1.500 0 0 1 1.400-1h6.600a1.500 1.500 0 0 1 1.400 1l1.800 4.500 2 1V17zM5.500 11.500h13M6 17v2M18 17v2M7.500 14.300h.01M16.500 14.300h.01",
  bus: "M4 5.500h14.500A2.500 2.500 0 0 1 21 8v9H3V6.500a1 1 0 0 1 1-1zM3 11.500h18M9 5.500v6M15 5.500v6M7.500 19a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400zM16.500 19a1.700 1.700 0 1 0 0-3.400 1.700 1.700 0 0 0 0 3.400z",
  boat: "M3.500 14h17l-2.500 5H6zM12 14V3.500L18.500 11H12M12 6.500 6.500 11H12",
  walk: "M13 5.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM9 21l2.300-6L9.500 12.500 11 8l3 3 3 1M11 8 7.500 9.500 7 13M12 15l3 2.500 1 3.500",
};
let nextBy = "plane";
function renderBy() {
  $("#by").replaceChildren(...Object.entries(MODE_NAMES).map(([v, l]) => {
    const b = el("button", { title: l, ariaLabel: l, innerHTML: icon(MODE_ICONS[v]) }); b.append(el("span", { textContent: l }));
    b.setAttribute("aria-pressed", v === nextBy); b.onclick = () => { nextBy = v; renderBy(); }; return b;
  }));
  $("#byAll").classList.toggle("hidden", trip.stops.length < 2 || trip.stops.slice(1).every((s) => (s.mode || "plane") === nextBy));
}
$("#byAll").onclick = () => { mine(); trip.stops.forEach((s) => (s.mode = nextBy)); changed(); toast(`Every leg is now by ${MODE_NAMES[nextBy].toLowerCase()}`.replace("by walk", "on foot")); };
const flagImg = (cc) => { const i = el("img", { className: "flag", alt: "" }); if (flags[cc]) i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(flags[cc]); return i; };
const dist = (a, b) => { const k = kmBetween(vec(a.lon, a.lat), vec(b.lon, b.lat)); return trip.opts.units === "mi" ? `${Math.round(k * 0.621371).toLocaleString()} mi` : `${Math.round(k).toLocaleString()} km`; };
let drag = null;
function renderStops() {
  if (drag) return;
  const cols = PALETTES[trip.opts.colors];
  $("#stops").replaceChildren(...trip.stops.map((s, i) => {
    const li = el("li", { className: "stop" }); li.dataset.id = s.id;
    li.style.setProperty("--c", i ? cols[(i - 1) % cols.length] : "#fff");
    const leg = el("div", { className: "leg" });
    if (i) {
      const sel = el("select", { ariaLabel: `How you got to ${s.name}` }, ...Object.entries(MODE_NAMES).map(([v, l]) => el("option", { value: v, textContent: l })));
      sel.value = s.mode || "plane"; sel.onchange = () => { mine(); s.mode = sel.value; if (s === trip.stops.at(-1)) nextBy = s.mode; changed(); };
      leg.append(el("span", { className: "how", innerHTML: icon(MODE_ICONS[sel.value] || MODE_ICONS.plane) }, sel), dist(trip.stops[i - 1], s));
      const day = el("button", { className: "day" + (isDay(s.day) ? " on" : ""), textContent: dayText(trip.stops, s, trip.opts.days) || "+ Day" });
      day.setAttribute("aria-label", isDay(s.day) ? `Day of this leg: ${day.textContent}. Change` : `Add the day you went to ${s.name}`);
      day.onclick = () => askDay(s); leg.append(day);
    }
    const grip = el("span", { className: "grip", title: "Drag to rearrange" }); grip.onpointerdown = (e) => startDrag(e, li);
    const name = el("input", { type: "text", value: s.name, maxLength: 60, ariaLabel: "Name shown in the video" });
    name.onchange = () => { mine(); s.name = name.value.trim() || s.name; changed(); };
    name.onkeydown = (e) => { if (e.key === "Enter") name.blur(); };
    const photo = el("label", { className: "ic", title: s.photo ? "Remove photo" : "Add a photo" }), file = el("input", { type: "file", accept: "image/*", hidden: true, ariaLabel: `Photo for ${s.name}` });
    if (s.photo) { photo.append(el("img", { src: s.photo, alt: "Photo" })); photo.onclick = (e) => { e.preventDefault(); if (confirm(`Remove the photo from ${s.name}?`)) { mine(); delete s.photo; changed(); } }; }
    else { photo.innerHTML = icon("M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"); photo.append(file); file.onchange = async () => { if (!file.files[0]) return; try { s.photo = await shrink(file.files[0]); mine(); changed(); } catch { toast("Couldn't open that picture"); } }; }
    const del = el("button", { className: "ic", ariaLabel: `Remove ${s.name}`, innerHTML: icon("M6 6l12 12M18 6 6 18") });
    del.onclick = () => { mine(); trip.stops.splice(trip.stops.indexOf(s), 1); changed(); };
    li.append(leg, el("div", { className: "row" }, grip, flagImg(s.cc), name, photo, del));
    return li;
  }));
  const n = trip.stops.length, a = trip.stops[0], z = trip.stops[n - 1];
  $("#again").disabled = n < 2 || (a.lat === z.lat && a.lon === z.lon);
  $("#linkBtn").disabled = !n && !trip.key;
  renderBy();
}
// The picker starts at the previous leg's day, so an old trip doesn't mean scrolling back through months each time
let dayFor;
function askDay(s) {
  const i = trip.stops.indexOf(s), before = trip.stops.slice(1, i).findLast?.((x) => isDay(x.day)), after = trip.stops.slice(i + 1).find((x) => isDay(x.day));
  dayFor = s; $("#dayLeg").textContent = `${trip.stops[i - 1].name} to ${s.name}`;
  $("#dayIn").value = isDay(s.day) ? s.day : (before || after)?.day || today();
  $("#dayClear").classList.toggle("hidden", !isDay(s.day)); $("#dayBox").showModal(); $("#daySet").focus();
}
const nudge = (n) => { $("#dayIn").value = shiftDay(isDay($("#dayIn").value) ? $("#dayIn").value : today(), n); };
$("#dayLess").onclick = () => nudge(-1); $("#dayPlus").onclick = () => nudge(1);
$("#daySet").onclick = () => { const d = $("#dayIn").value; if (!isDay(d)) return $("#dayIn").focus(); mine(); dayFor.day = d; $("#dayBox").close(); changed(); };
$("#dayClear").onclick = () => { mine(); delete dayFor.day; $("#dayBox").close(); changed(); };
async function shrink(file) { // photos are kept small so trips stay quick to save
  const url = URL.createObjectURL(file), im = new Image(); im.src = url;
  try { await im.decode(); } finally { URL.revokeObjectURL(url); }
  const k = Math.min(1, 900 / Math.max(im.width, im.height)), c = el("canvas", { width: Math.round(im.width * k), height: Math.round(im.height * k) });
  c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}
// The other rows move around the dragged one: phones drop a touch if its element moves in the page.
function startDrag(e, li) {
  if (drag || trip.stops.length < 2 || (e.pointerType === "mouse" && e.button)) return;
  e.preventDefault(); document.activeElement?.blur();
  drag = { li, id: e.pointerId, y: e.clientY };
  li.classList.add("drag");
  const top = () => (innerWidth >= 900 ? 60 : $("#player").getBoundingClientRect().bottom);
  drag.timer = setInterval(() => {
    const d = drag.y < top() + 60 ? drag.y - top() - 60 : drag.y > innerHeight - 70 ? drag.y - innerHeight + 70 : 0;
    if (d) { (innerWidth >= 900 ? $("#panel") : window).scrollBy(0, d / 6); place(); }
  }, 16);
}
function place() {
  const { li, y } = drag, mid = (x) => { const r = x.querySelector(".row").getBoundingClientRect(); return r.top + r.height / 2; };
  let x;
  while ((x = li.previousElementSibling) && y < mid(x)) li.after(x);
  while ((x = li.nextElementSibling) && y > mid(x)) li.before(x);
}
document.addEventListener("pointermove", (e) => { if (drag && e.pointerId === drag.id) { drag.y = e.clientY; place(); } });
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  clearInterval(drag.timer); drag = null;
  const order = [...$("#stops").children].map((x) => x.dataset.id), was = trip.stops.map((s) => s.id);
  if (e.type === "pointerup" && order.join() !== was.join()) { mine(); trip.stops.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)); changed(); } else renderStops();
};
document.addEventListener("pointerup", endDrag); document.addEventListener("pointercancel", endDrag);

function add(p) {
  if (sample) { trip = newTrip([], trip.opts); mine(); } // adding to the example starts a fresh trip
  trip.stops.push({ id: uid(), name: p.name, cc: p.cc, lat: p.lat, lon: p.lon, mode: nextBy });
  changed();
  // show the new place straight away
  if (film.T) { stop(); t = Math.min(film.T.pts.at(-1).arrive + 0.15, film.T.total); dirty = true; paint(); }
}
$("#startOwn").onclick = () => { openTrip(newTrip([], trip.opts)); $("#q").focus(); };
$("#again").onclick = () => { const { name, cc, lat, lon } = trip.stops[0]; mine(); trip.stops.push({ id: uid(), name, cc, lat, lon, mode: nextBy }); changed(); };

// search
let hits = [], sel = 0, asked = 0, ask, qTimer;
function showHits(msg) {
  $("#hits").classList.toggle("hidden", !hits.length && !msg);
  $("#hits").replaceChildren(...hits.map((h, i) => {
    const b = el("button", { className: i === sel ? "on" : "" }, flagImg(h.cc), el("span", {}, h.name + " ", el("small", { textContent: [h.area, countryName(h.cc), h.kind && !/city|town|village|administrative/.test(h.kind) ? h.kind : ""].filter(Boolean).join(", ") })));
    b.onclick = () => choose(h); return el("li", {}, b);
  }), ...(msg ? [el("p", { textContent: msg })] : []));
}
function choose(h) { clearTimeout(qTimer); ask?.abort(); asked++; $("#q").value = ""; hits = []; showHits(); add(h); $("#q").focus(); }
async function look(q) {
  await loadCities();
  const c = coords(q);
  if (c) { const near = nearest(c.lat, c.lon); return { local: [{ ...c, name: near && near.km < 30 ? near.name : "Pinned place", cc: near?.cc || "", area: `${c.lat.toFixed(3)}, ${c.lon.toFixed(3)}` }], done: true }; }
  return { local: searchLocal(q) };
}
$("#q").oninput = async () => {
  const q = $("#q").value.trim(), me = ++asked;
  clearTimeout(qTimer); ask?.abort(); sel = 0;
  if (!q) { hits = []; return showHits(); }
  const { local, done } = await look(q);
  if (me !== asked) return;
  hits = local; showHits(!local.length && !done ? "Searching…" : "");
  if (done || q.length < 2) return;
  qTimer = setTimeout(async () => {
    ask = new AbortController();
    try { const w = await searchWorld(q, ask.signal); if (me !== asked) return; hits = merge(local, w).slice(0, 12); showHits(hits.length ? "" : "Nothing found. You can also paste coordinates or a map link."); }
    catch (e) { if (me === asked && e.name !== "AbortError" && !hits.length) showHits("Not in the built-in list, and the wider search isn't answering. You can paste coordinates or a map link."); }
  }, 280);
};
$("#q").onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Enter" && hits[sel]) { e.preventDefault(); choose(hits[sel]); }
  if (e.key === "Escape") { hits = []; showHits(); }
  if (hits.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length; showHits(); }
};
document.addEventListener("pointerdown", (e) => { if (!e.target.closest(".search")) { $("#hits").classList.add("hidden"); } });
$("#q").onfocus = () => { if (hits.length) showHits(); };

// paste a list
$("#listBtn").onclick = () => { $("#listMsg").textContent = ""; $("#list").showModal(); };
$("#listGo").onclick = async () => {
  const lines = $("#listText").value.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 100), lost = [], got = [];
  if (!lines.length) return;
  $("#listGo").disabled = true; $("#listMsg").textContent = "Finding them…";
  for (const q of lines) {
    let p = (await look(q)).local[0];
    if (!p) try { p = (await searchWorld(q))[0]; } catch {}
    p ? got.push(p) : lost.push(q);
  }
  $("#listGo").disabled = false;
  if (got.length) {
    if (sample) { trip = newTrip([], trip.opts); mine(); }
    for (const p of got) trip.stops.push({ id: uid(), name: p.name, cc: p.cc, lat: p.lat, lon: p.lon, mode: "plane" });
    changed({ keep: false }); paint();
  }
  $("#listText").value = lost.join("\n");
  if (lost.length) $("#listMsg").textContent = `Couldn't find ${lost.length === 1 ? "this one" : "these"}. ${got.length ? "The rest were added." : ""}`;
  else { $("#list").close(); toast(`Added ${got.length} place${got.length === 1 ? "" : "s"}`); }
};

// ------------------------------------------------------------- options ----
const SWATCH = { satellite: "radial-gradient(circle at 60% 120%, #54693a 0 35%, #7d7348 45%, #12304d 62%)", dusk: "radial-gradient(circle at 60% 120%, #46545f 0 40%, #2b3742 48%, #101a24 62%)", midnight: "radial-gradient(circle at 60% 120%, #22354f 0 50%, #3b5474 51% 53%, #0e1a2b 54%)", paper: "radial-gradient(circle at 60% 120%, #f4ecd8 0 50%, #c9b993 51% 53%, #bcd6dc 54%)" };
function choices(id, key, items, inner) {
  $(id).replaceChildren(...items.map(([v, label]) => { const b = el("button", { type: "button", ariaPressed: String(trip.opts[key] === v) }); inner ? inner(b, v, label) : (b.textContent = label); b.onclick = () => { trip.opts[key] = v; if (!sample) mine(); renderOptions(); changed(); }; return b; }));
}
function renderOptions() {
  if (document.activeElement !== $("#o-title")) $("#o-title").value = trip.opts.title;
  const sw = (bg) => (b, v, label) => { const i = el("i"); i.style.background = bg(v); b.append(i, label); };
  choices("#o-style", "style", Object.entries(STYLES), sw((v) => SWATCH[v]));
  choices("#o-colors", "colors", [["confetti", "Confetti"], ["sunset", "Sunset"], ["ocean", "Ocean"], ["chalk", "Chalk"]], sw((v) => { const c = PALETTES[v].slice(0, 6); return `linear-gradient(90deg, ${c.map((x, i) => `${x} ${(i / c.length) * 100}% ${((i + 1) / c.length) * 100}%`).join()})`; }));
  choices("#o-speed", "speed", [["slow", "Slow"], ["normal", "Normal"], ["fast", "Fast"]]);
  choices("#o-days", "days", [["date", "Dates"], ["count", "Day 1, 2, 3"]]);
  choices("#o-units", "units", [["km", "Kilometres"], ["mi", "Miles"]]);
  choices("#o-size", "size", [[720, "720p"], [1080, "1080p"], [2160, "4K"]]);
  choices("#o-fps", "fps", [[30, "30 fps"], [60, "60 fps"]]);
  choices("#o-shape", "shape", [["square", "Square"], ["portrait", "4:5"], ["tall", "9:16"], ["wide", "16:9"]], (b, v, label) => { const [w, h] = sizeOf(v, 100), k = 24 / Math.max(w, h), i = el("i"); i.style.width = `${w * k}px`; i.style.height = `${h * k}px`; b.append(el("span", { className: "pic" }, i), label); });
  $("#o-show").replaceChildren(...[["labels", "Place names"], ["countries", "Country names"], ["distance", "Distance of each leg"], ["photos", "Photos"], ["stats", "Totals at the end"]].map(([k, label]) => { const i = el("input", { type: "checkbox", checked: trip.opts[k] }); i.onchange = () => { trip.opts[k] = i.checked; changed({ list: false }); }; return el("label", { className: "tog" }, label, i); }));
}
$("#o-title").oninput = () => { trip.opts.title = $("#o-title").value.trim(); changed({ list: false }); };
for (const tab of document.querySelectorAll("[role=tab]")) tab.onclick = () => { for (const x of document.querySelectorAll("[role=tab]")) { const on = x === tab; x.setAttribute("aria-selected", on); $("#" + x.getAttribute("aria-controls")).classList.toggle("hidden", !on); } };

// --------------------------------------------------------------- trips ----
async function renderTrips() {
  let list = []; try { list = await allTrips(); } catch {}
  $("#tripList").replaceChildren(...list.map((x) => {
    const names = [...new Set(x.stops.map((s) => s.name))], title = x.opts.title || names.slice(0, 3).join(", ") + (names.length > 3 ? "…" : "");
    const go = el("button", { className: "go" + (x.id === trip.id ? " now" : "") }, title, el("small", { textContent: `${x.stops.length} stop${x.stops.length === 1 ? "" : "s"}, ${new Date(x.at).toLocaleDateString()}${x.key ? ", private link" : ""}` }));
    go.onclick = () => { $("#trips").close(); openTrip(x); };
    const del = el("button", { className: "btn quiet", textContent: x.key ? "Remove" : "Delete" });
    del.onclick = async () => { if (!confirm(x.key ? `Remove "${title}" from this device? Its private link will still open it, so copy that first if you want it back.` : `Delete "${title}"?`)) return; await dropTrip(x.id); if (x.id === trip.id) { clearTimeout(saveTimer); await sending; if (trip.key && trip.dirty) await push(trip); await dropTrip(x.id); trip.dirty = false; openTrip(newTrip()); } renderTrips(); };
    return el("li", {}, go, del);
  }));
  if (!list.length) $("#tripList").append(el("li", { className: "fine", textContent: "No saved trips yet." }));
}
$("#tripsBtn").onclick = async () => { await save(); await renderTrips(); $("#trips").showModal(); };
$("#newTrip").onclick = () => { $("#trips").close(); openTrip(newTrip([], { ...trip.opts, title: "" })); $("#q").focus(); };
for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();

// -------------------------------------------------------------- export ----
let job = null, resultUrl = "";
$("#make").onclick = async () => {
  if (!film.T || exporting) return;
  stop(); exporting = true; job = new AbortController();
  const { shape, size, fps } = trip.opts, dlg = $("#making"), bar = (p, text) => { $("#mkBar").style.width = `${p * 100}%`; $("#mkText").textContent = text; };
  bar(0, "Loading the map…"); dlg.showModal();
  let lock; try { lock = await navigator.wakeLock?.request("screen"); } catch {}
  const t0 = performance.now(), dead = job.signal;
  try {
    const [W, H] = sizeOf(shape, size);
    if (needsTiles(trip.opts.style)) await fetchAll(tilesOver(W, H, 0.12), (p) => bar(p * 0.25, `Loading the map… ${Math.round(p * 100)}%`), () => dead.aborted);
    const t1 = performance.now(), base = needsTiles(trip.opts.style) ? 0.25 : 0;
    const out = await exportVideo(film, { shape, short: size, fps, signal: dead, onProgress: (p) => { const left = ((performance.now() - t1) / p) * (1 - p) / 1000; bar(base + p * (1 - base), `${Math.round(p * 100)}% drawn${p > 0.05 ? `, about ${left < 90 ? Math.max(1, Math.round(left)) + " seconds" : Math.round(left / 60) + " minutes"} left` : ""}. Keep this page open.`); } });
    const name = (trip.opts.title || "wanderline trip").replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/\s+/g, "-").toLowerCase() || "trip";
    const file = new File([out.blob], name + ".mp4", { type: "video/mp4" });
    URL.revokeObjectURL(resultUrl); resultUrl = URL.createObjectURL(file);
    $("#result").src = resultUrl; $("#download").href = resultUrl; $("#download").download = file.name;
    const canShare = !!navigator.canShare?.({ files: [file] });
    $("#share").classList.toggle("hidden", !canShare); $("#download").classList.toggle("hot", !canShare);
    $("#share").onclick = () => navigator.share({ files: [file] }).catch(() => {});
    $("#doneText").textContent = `${out.W} × ${out.H}, ${fps} fps, ${mmss(film.T.total)}, ${(file.size / 1e6).toFixed(1)} MB.` + (out.blurry > 0.02 ? " Some map pictures didn't load, so parts may look soft. Check your connection and make it again for a sharper one." : "");
    window.__result = { file, ms: performance.now() - t0, ...out };
    dlg.close(); $("#done").showModal(); $("#result").play().catch(() => {});
  } catch (e) {
    dlg.close();
    if (e.name !== "AbortError") { console.error(e); toast(/browser|phone/.test(e.message) ? e.message : "The video didn't finish. Try a smaller size."); }
  }
  lock?.release().catch(() => {}); exporting = false; dirty = true; paint();
};
$("#mkCancel").onclick = () => job?.abort();
$("#making").oncancel = (e) => { e.preventDefault(); job?.abort(); };
$("#done").onclose = () => $("#result").pause();

// --------------------------------------------------------------- begin ----
(async () => {
  const [lands, fl] = await Promise.all([window.ASSETS.lands, window.ASSETS.flags].map((u) => fetch(u).then((r) => r.json())));
  flags = fl;
  const countries = lands.map(({ cc, p }) => {
    const rings = p.map((r) => { const f = new Float32Array((r.length / 2) * 3); for (let i = 0; i < r.length; i += 2) f.set(vec(r[i] / 100, r[i + 1] / 100), (i / 2) * 3); return f; });
    let c = [0, 0, 0]; for (const r of rings) for (let i = 0; i < r.length; i += 3) c = [c[0] + r[i], c[1] + r[i + 1], c[2] + r[i + 2]];
    c = norm(c); let cos = 1; for (const r of rings) for (let i = 0; i < r.length; i += 3) cos = Math.min(cos, r[i] * c[0] + r[i + 1] * c[1] + r[i + 2] * c[2]);
    return { cc, rings, c, r: Math.acos(clamp(cos, -1, 1)) };
  });
  const globe = new Globe(); globe.onload = () => (dirty = true);
  film = new Film(globe, countries, flags);
  window.__film = film;
  const shared = fromLink(location.hash);
  let saved = []; try { saved = await allTrips(); } catch {}
  const key = keyIn(location.hash), found = key && (await openKey(key));
  if (found === true) {}
  else if (found === "wait") { openTrip(newTrip()); history.replaceState(null, "", linkFor(key)); } // reloading tries again
  else if (shared) { const x = newTrip(shared.stops, shared.opts); openTrip(x); save(); }
  else if (saved[0]) { openTrip(saved[0]); trip.dirty ? push(trip) : catchUp(); }
  else openTrip(trip, true);
  if (!globe.gl) { STYLES.satellite && (trip.opts.style = "midnight"); renderOptions(); refresh(); toast("This browser can't show the satellite map, so a drawn one is used"); }
  document.fonts.load('600 20px "Instrument Sans Variable"').then(() => { film.finale = null; dirty = true; });
  loadCities();
  requestAnimationFrame(loop);
})();
