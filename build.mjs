// Bundles the page and its data into src/bundle/*.gz + src/manifest.js, which the Worker serves.
import { build } from "esbuild";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import { feature } from "topojson-client";
const require = createRequire(import.meta.url);
const out = "src/bundle"; rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const files = {};
const add = (name, type, body, cache = true) => {
  const raw = Buffer.from(body), h = createHash("sha256").update(raw).digest("hex").slice(0, 10), file = name.replace(/\W/g, "_") + ".gz";
  const gz = gzipSync(raw, { level: 9 }); writeFileSync(`${out}/${file}`, gz);
  const path = cache ? `/a/${h}/${name}` : `/${name}`;
  files[path] = { file, type, cache }; console.log(path.padEnd(34), (raw.length / 1024).toFixed(0).padStart(6) + " KB", (gz.length / 1024).toFixed(0).padStart(5) + " KB zipped");
  return path;
};
const A = {};
// towns (GeoNames, CC BY)
let rows;
if (existsSync("data/cities.tsv")) rows = readFileSync("data/cities.tsv", "utf8").trim();
else rows = require("all-the-cities").filter((c) => c.population > 5000 || /^PPLC/.test(c.featureCode)).sort((a, b) => b.population - a.population)
  .map((c) => [c.name, c.country, c.loc.coordinates[1].toFixed(3), c.loc.coordinates[0].toFixed(3), c.population, c.country === "US" ? c.adminCode : ""].join("\t")).join("\n");
A.cities = add("cities.tsv", "text/tab-separated-values; charset=utf-8", rows);
// country outlines (Natural Earth, public domain)
const iso = require("i18n-iso-countries"), topo = JSON.parse(readFileSync("node_modules/world-atlas/countries-50m.json"));
A.lands = add("lands.json", "application/json", JSON.stringify(feature(topo, topo.objects.countries).features.map((f) => ({
  cc: (f.id && iso.numericToAlpha2(f.id)) || "", p: (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates).flat().map((r) => r.flatMap(([x, y]) => [Math.round(x * 100), Math.round(y * 100)])),
}))));
// flags (country-flag-icons, MIT)
const dir = "node_modules/country-flag-icons/string/3x2/", flags = {};
for (const f of readdirSync(dir)) { const cc = f.match(/^([A-Z]{2})\.js$/)?.[1], m = cc && readFileSync(dir + f, "utf8").match(/'(<svg.*<\/svg>)'/s); if (m) flags[cc] = m[1].replace("<svg ", '<svg width="180" height="120" '); }
A.flags = add("flags.json", "application/json", JSON.stringify(flags));
const font = add("sans.woff2", "font/woff2", readFileSync("node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2"));
const js = await build({ entryPoints: ["web/main.js"], bundle: true, minify: true, format: "esm", target: ["safari16", "chrome100"], write: false });
const jsPath = add("app.js", "text/javascript; charset=utf-8", js.outputFiles[0].text);
const css = add("style.css", "text/css; charset=utf-8", readFileSync("web/style.css", "utf8").replace("FONT_URL", font));
add("index.html", "text/html; charset=utf-8", readFileSync("web/index.html", "utf8").replace("/style.css", css).replace("FONT_URL", font)
  .replace("<!--ASSETS-->", `<script>window.ASSETS=${JSON.stringify(A)}</script>\n<script type="module" src="${jsPath}"></script>`), false);
const ent = Object.entries(files);
writeFileSync("src/manifest.js", ent.map(([, f], i) => `import f${i} from "./bundle/${f.file}";`).join("\n") + `\nexport default {\n${ent.map(([p, f], i) => `  ${JSON.stringify(p)}: { body: f${i}, type: ${JSON.stringify(f.type)}, cache: ${f.cache} },`).join("\n")}\n};\n`);
