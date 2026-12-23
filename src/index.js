// Wanderline runs in the visitor's browser. This hands out the page, and keeps
// the trips people chose to save online (trips.js).
import { api } from "./trips.js";
export { Meter, Trip } from "./trips.js";
import FILES from "./manifest.js";
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return api(request, env, url).catch((e) => { console.error(e.message); return Response.json({}, { status: 500 }); });
    const f = FILES[url.pathname === "/" ? "/index.html" : url.pathname];
    if (!f || !["GET", "HEAD"].includes(request.method)) return new Response("Not found", { status: 404 });
    const headers = {
      "content-type": f.type, "x-content-type-options": "nosniff",
      "cache-control": f.cache ? "public, max-age=31536000, immutable" : "no-cache",
    };
    if (/\bgzip\b/.test(request.headers.get("accept-encoding") || "")) return new Response(f.body, { headers: { ...headers, "content-encoding": "gzip" }, encodeBody: "manual" });
    return new Response(new Response(f.body).body.pipeThrough(new DecompressionStream("gzip")), { headers });
  },
};
