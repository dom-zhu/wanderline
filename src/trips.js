// Saved trips. Each trip has its own private store, found only by its link's key.
// The key is the only way in, so it is 128 random bits, and only a fingerprint
// of it is kept here: reading the storage would not reveal anybody's link.
import { DurableObject } from "cloudflare:workers";
import { cleanTrip, isPhotoId } from "../web/trip.js";

const MAX_TRIP = 200_000, MAX_PHOTO = 700_000, MAX_PHOTOS = 15_000_000; // bytes, for one trip
const MAX_ALL = 2_000_000_000; // the free plan's 5 GB is shared with the account's other apps
const NEW_PER_HOUR = 30, SAVES_PER_MINUTE = 90;
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (x) => hex(await crypto.subtle.digest("SHA-256", typeof x === "string" ? new TextEncoder().encode(x) : x));

export class Trip extends DurableObject {
  saves = [];
  // Looking never writes, so wrong guesses leave nothing behind.
  row() {
    const sql = this.ctx.storage.sql;
    return sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'trip'").toArray().length ? sql.exec("SELECT * FROM trip").toArray()[0] : undefined;
  }
  busy() { const now = Date.now(); this.saves = this.saves.filter((t) => now - t < 60_000); return this.saves.push(now) > SAVES_PER_MINUTE; }
  photos() { return new Set(this.ctx.storage.sql.exec("SELECT id FROM photo").toArray().map((r) => r.id)); }
  async count(bytes, trips = 0) { return this.env.METER.get(this.env.METER.idFromName("all")).add(bytes, trips); }

  async create(data, by) {
    if (this.row()) return { status: 409 };
    if (!(await this.count(data.length, 1))) return { status: 507 };
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE trip (data TEXT, rev INTEGER, by TEXT, made INTEGER, changed INTEGER)");
    sql.exec("CREATE TABLE photo (id TEXT PRIMARY KEY, data BLOB, bytes INTEGER)");
    sql.exec("INSERT INTO trip VALUES (?, 1, ?, ?, ?)", data, by, Date.now(), Date.now());
    return { status: 200, rev: 1, missing: this.missing(data) };
  }
  missing(data) { const have = this.photos(); return [...new Set(JSON.parse(data).stops.map((s) => s.photo).filter((h) => h && !have.has(h)))]; }
  read() { const r = this.row(); return r ? { status: 200, trip: JSON.parse(r.data), rev: r.rev } : { status: 404 }; }
  async write(data, base, by) {
    const r = this.row();
    if (!r) return { status: 404 };
    if (this.busy()) return { status: 429 };
    // Somebody else saved since this page last looked. (If the last save was this
    // very page's, it just never heard back, so that isn't a clash.)
    if (base !== r.rev && r.by !== by) return { status: 409, rev: r.rev };
    const sql = this.ctx.storage.sql, keep = new Set(JSON.parse(data).stops.map((s) => s.photo)); let freed = 0;
    sql.exec("UPDATE trip SET data = ?, rev = rev + 1, by = ?, changed = ?", data, by, Date.now());
    for (const p of sql.exec("SELECT id, bytes FROM photo").toArray()) if (!keep.has(p.id)) { sql.exec("DELETE FROM photo WHERE id = ?", p.id); freed += p.bytes; }
    if (data.length - r.data.length - freed) await this.count(data.length - r.data.length - freed);
    return { status: 200, rev: r.rev + 1, missing: this.missing(data) };
  }
  readPhoto(id) { return this.row() ? this.ctx.storage.sql.exec("SELECT data FROM photo WHERE id = ?", id).toArray()[0]?.data : undefined; }
  async writePhoto(id, body) {
    const r = this.row(), sql = this.ctx.storage.sql;
    if (!r) return 404;
    if (this.busy()) return 429;
    if (this.photos().has(id)) return 200;
    if (!JSON.parse(r.data).stops.some((s) => s.photo === id)) return 409; // only photos the trip uses
    if (sql.exec("SELECT COALESCE(SUM(bytes), 0) AS n FROM photo").one().n + body.byteLength > MAX_PHOTOS) return 413;
    if (!(await this.count(body.byteLength))) return 507;
    sql.exec("INSERT OR IGNORE INTO photo VALUES (?, ?, ?)", id, body, body.byteLength);
    return 200;
  }
  async remove() {
    const r = this.row();
    if (!r) return 404;
    const n = this.ctx.storage.sql.exec("SELECT COALESCE(SUM(bytes), 0) AS n FROM photo").one().n;
    await this.ctx.storage.deleteAll(); await this.count(-n - r.data.length, -1);
    return 200;
  }
}

// Adds up what all trips use, and stops one visitor making trips without end.
export class Meter extends DurableObject {
  made = new Map();
  constructor(ctx, env) { super(ctx, env); ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS total (id INTEGER PRIMARY KEY, bytes INTEGER, trips INTEGER)"); ctx.storage.sql.exec("INSERT OR IGNORE INTO total VALUES (1, 0, 0)"); }
  add(bytes, trips) {
    const sql = this.ctx.storage.sql;
    if (bytes > 0 && sql.exec("SELECT bytes FROM total").one().bytes + bytes > MAX_ALL) return false;
    sql.exec("UPDATE total SET bytes = MAX(0, bytes + ?), trips = MAX(0, trips + ?)", bytes, trips);
    return true;
  }
  allow(who) { // addresses are only remembered here for an hour, never stored
    const now = Date.now(); for (const [k, v] of this.made) if (now - v.at(-1) > 3600_000) this.made.delete(k);
    const mine = (this.made.get(who) || []).filter((t) => now - t < 3600_000); if (mine.length >= NEW_PER_HOUR) return false;
    mine.push(now); this.made.set(who, mine); return true;
  }
  total() { return this.ctx.storage.sql.exec("SELECT bytes, trips FROM total").one(); }
}

const reply = (d, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
async function body(request, max) { // stops reading as soon as it's too big
  const parts = []; let n = 0;
  for await (const c of request.body || []) { n += c.byteLength; if (n > max) return null; parts.push(c); }
  const out = new Uint8Array(n); n = 0; for (const c of parts) { out.set(c, n); n += c.byteLength; } return out;
}
async function tripIn(request) {
  const raw = await body(request, MAX_TRIP); if (!raw) return { bad: 413 };
  try { const d = JSON.parse(new TextDecoder().decode(raw)); if (!Array.isArray(d.trip?.stops)) return { bad: 400 }; return { data: JSON.stringify(cleanTrip(d.trip)), rev: Number(d.rev) || 0, by: String(d.by || "").slice(0, 40) }; } catch { return { bad: 400 }; }
}
export async function api(request, env, url) {
  const origin = request.headers.get("origin");
  if (origin && origin !== url.origin) return reply({}, 403);
  const store = async (key) => env.TRIP.get(env.TRIP.idFromName(await sha("wanderline trip " + key)));
  const { method } = request, at = url.pathname;
  if (at === "/api/trip" && method === "POST") {
    if (!(await env.METER.get(env.METER.idFromName("all")).allow(request.headers.get("cf-connecting-ip") || "?"))) return reply({}, 429);
    const t = await tripIn(request); if (t.bad) return reply({}, t.bad);
    const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const r = await (await store(key)).create(t.data, t.by); return reply(r.status === 200 ? { key, rev: r.rev, missing: r.missing } : {}, r.status);
  }
  // The key travels in a header, not the address, so it stays out of request logs.
  const key = (request.headers.get("authorization") || "").match(/^Bearer ([\w-]{22})$/)?.[1];
  if (!key) return reply({}, 404);
  const trip = await store(key), photo = at.match(/^\/api\/photo\/(\w+)$/)?.[1];
  if (at === "/api/trip") {
    if (method === "GET") { const r = await trip.read(); return reply(r, r.status); }
    if (method === "PUT") { const t = await tripIn(request); if (t.bad) return reply({}, t.bad); const r = await trip.write(t.data, t.rev, t.by); return reply(r, r.status); }
    if (method === "DELETE") return reply({}, await trip.remove());
  }
  if (isPhotoId(photo)) {
    if (method === "GET") { const p = await trip.readPhoto(photo); return p ? new Response(p, { headers: { "content-type": "image/jpeg", "x-content-type-options": "nosniff", "cache-control": "no-store" } }) : reply({}, 404); }
    if (method === "PUT") {
      const b = await body(request, MAX_PHOTO); if (!b) return reply({}, 413);
      if (b[0] !== 0xff || b[1] !== 0xd8 || (await sha(b)) !== photo) return reply({}, 400);
      return reply({}, await trip.writePhoto(photo, b));
    }
  }
  return reply({}, 404);
}
