// Wanderline runs entirely in the visitor's browser; this only hands out the page.
import FILES from "./manifest.js";
export default {
  async fetch(request) {
    const url = new URL(request.url), f = FILES[url.pathname === "/" ? "/index.html" : url.pathname];
    if (!f || !["GET", "HEAD"].includes(request.method)) return new Response("Not found", { status: 404 });
    const headers = {
      "content-type": f.type, "x-content-type-options": "nosniff",
      "cache-control": f.cache ? "public, max-age=31536000, immutable" : "no-cache",
    };
    if (/\bgzip\b/.test(request.headers.get("accept-encoding") || "")) return new Response(f.body, { headers: { ...headers, "content-encoding": "gzip" }, encodeBody: "manual" });
    return new Response(new Response(f.body).body.pipeThrough(new DecompressionStream("gzip")), { headers });
  },
};
