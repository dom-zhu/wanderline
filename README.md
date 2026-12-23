# Wanderline

Turn a list of places into an animated map video. Runs in the visitor's browser; the Cloudflare Worker only serves the files, so it fits the free tier.

- `web/` the page: `film.js` draws any moment of the video, `globe.js` the satellite globe, `timeline.js` the camera and timing, `export.js` makes the MP4, `places.js` finds places
- `data/places.py` rebuilds the place list (`data/cities.tsv`)
- `npm run dev` to try it, `npm run deploy` to publish, `node test/timeline.test.mjs` and `node test/places.test.mjs` to test

Imagery: NASA Blue Marble; Sentinel-2 cloudless 2016 by EOX (contains modified Copernicus Sentinel data). Places: GeoNames (CC BY 4.0) and OpenStreetMap contributors. Borders: Natural Earth. These credits need to stay on the page and in the video.
