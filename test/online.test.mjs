// The private links' rules, against a running copy:  npm run dev, then node test/online.test.mjs http://localhost:8787
import { createHash } from "node:crypto";
const base = process.argv[2]; let bad = 0; const ok = (c, l) => { if (!c) bad++; console.log(c ? "PASS" : "FAIL", l); };
const call = async (method, path, key, body, h = {}) => { const raw = body instanceof Uint8Array || typeof body === "string"; const r = await fetch(base + "/api/" + path, { method, headers: { ...(key ? { authorization: "Bearer " + key } : {}), ...h }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) }); const b = new Uint8Array(await r.arrayBuffer()); let d = {}; try { d = JSON.parse(new TextDecoder().decode(b)); } catch {} return { s: r.status, d, b, h: r.headers }; };
const pic = (n, seed) => { const b = new Uint8Array(n).fill(seed); b[0] = 0xff; b[1] = 0xd8; return b; }, id = (b) => createHash("sha256").update(b).digest("hex");
const stop = (name, extra) => ({ name, cc: "JP", lat: 35, lon: 139, mode: "bus", ...extra }), trip = (...stops) => ({ opts: { title: "T", style: "dusk" }, stops });
const a = await call("POST", "trip", null, { trip: trip(stop("A")), by: "one" }), b = await call("POST", "trip", null, { trip: trip(stop("B")), by: "one" }), K = a.d.key;
ok(a.s === 200 && /^[\w-]{22}$/.test(K) && K !== b.d.key, "each trip gets its own 128-bit key");
ok((await call("GET", "trip", K)).d.trip.stops[0].name === "A" && (await call("GET", "trip", b.d.key)).d.trip.stops[0].name === "B", "a key opens its own trip");
const flip = K.slice(0, -2) + (K.at(-2) === "A" ? "B" : "A") + K.at(-1);
for (const [k, l] of [[flip, "nearly right"], [undefined, "no"], ["short", "short"], [K.toLowerCase() === K ? K.toUpperCase() : K.toLowerCase(), "wrong case"]]) { const r = await Promise.all([call("GET", "trip", k), call("PUT", "trip", k, { trip: trip(), rev: 1 }), call("DELETE", "trip", k)]); ok(r.every((x) => x.s === 404 && !x.d.trip), `${l} key: can't see, change or delete`); }
ok((await call("GET", "trip?key=" + K)).s === 404, "a key in the address isn't accepted");
ok((await call("GET", "trip", K, undefined, { origin: "https://evil.example" })).s === 403, "other websites are refused");
ok((await call("GET", "trip", K)).h.get("cache-control") === "no-store", "never cached");
let r = await call("PUT", "trip", K, { trip: trip(stop("A2")), rev: 1, by: "one" }); ok(r.s === 200 && r.d.rev === 2, "save");
r = await call("PUT", "trip", K, { trip: trip(stop("lost")), rev: 1, by: "two" }); ok(r.s === 409 && r.d.rev === 2 && (await call("GET", "trip", K)).d.trip.stops[0].name === "A2", "an out-of-date save doesn't overwrite a newer one");
ok((await call("PUT", "trip", K, { trip: trip(stop("A3")), rev: 1, by: "one" })).s === 200, "a save that never heard back can be repeated");
const P = pic(50_000, 7), h = id(P), Q = pic(1000, 9);
ok((await call("PUT", "photo/" + h, K, P)).s === 409, "photos the trip doesn't use are refused");
r = await call("PUT", "trip", K, { trip: trip(stop("A", { photo: h })), rev: 3, by: "one" }); ok(r.d.missing?.[0] === h, "asks for new photos");
ok((await call("PUT", "photo/" + h, K, Q)).s === 400 && (await call("PUT", "photo/" + h, K, new TextEncoder().encode("<script>"))).s === 400, "wrong or fake photos are refused");
ok((await call("PUT", "photo/" + h, K, P)).s === 200 && id((await call("GET", "photo/" + h, K)).b) === h, "photo comes back the same"); ok((await call("GET", "photo/" + h, b.d.key)).s === 404, "another trip's key can't see it");
ok((await call("PUT", "photo/" + h, K, pic(800_000, 1))).s === 413 && (await call("PUT", "trip", K, "x".repeat(300_000))).s === 413 && (await call("PUT", "trip", K, "{nope")).s === 400, "too big or broken is refused");
r = await call("PUT", "trip", K, { trip: { opts: { style: "hack", title: "x".repeat(999), evil: 1 }, stops: [stop("ok", { cc: "<b>", mode: "ufo", evil: 1 }), { name: "nowhere", lat: 999, lon: 0 }] }, rev: 4, by: "one" });
const t = (await call("GET", "trip", K)).d.trip; ok(t.stops.length === 1 && t.stops[0].cc === "" && t.stops[0].mode === "plane" && !t.opts.style && t.opts.title.length === 60 && !JSON.stringify(t).includes("evil"), "only expected details are kept");
ok((await call("GET", "photo/" + h, K)).s === 404, "photos no longer used are deleted");
ok((await call("DELETE", "trip", K)).s === 200 && (await call("GET", "trip", K)).s === 404 && (await call("PUT", "trip", K, { trip: trip(), rev: 5, by: "one" })).s === 404, "a link that's turned off is gone for good"); await call("DELETE", "trip", b.d.key);
let last; for (let i = 0; i < 31; i++) { last = await call("POST", "trip", null, { trip: trip(stop("n")), by: "x" }); if (last.d.key) await call("DELETE", "trip", last.d.key); } ok(last.s === 429, "one visitor can't make trips without end");
console.log(bad ? "FAILED" : "ALL PASSED"); process.exit(bad ? 1 : 0);
