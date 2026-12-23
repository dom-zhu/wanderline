# Wanderline

Turn a list of places into an animated map video. Drawing and video-making happen in the visitor's browser; the Cloudflare Worker serves the files and keeps trips people choose to save online, so it fits the free tier.

- `web/` the page: `film.js` draws any moment of the video, `globe.js` the satellite globe, `timeline.js` the camera and timing, `export.js` makes the MP4, `places.js` finds places
- `src/trips.js` saved trips, `web/online.js` the browser's side of them
- `data/places.py` rebuilds the place list (`data/cities.tsv`)
- `npm run dev` to try it, `npm run deploy` to publish, `node test/timeline.test.mjs` and `node test/places.test.mjs` to test

## Private links

There are no accounts. A trip stays in the browser until its owner makes a private link, `/#t=<key>`. The key is 128 random bits and is the only way in: anyone who has it can see and change the trip, and a lost one can't be recovered. The server keeps only a fingerprint (SHA-256) of it. "Copy a link to share" makes a separate copy instead, which can't reach the original. `test/online.test.mjs` checks these rules.

Limits: 200 KB a trip plus 15 MB of photos, 2 GB for everyone, 30 new links an hour per visitor.

Imagery: NASA Blue Marble; Sentinel-2 cloudless 2016 by EOX (contains modified Copernicus Sentinel data). Places: GeoNames (CC BY 4.0) and OpenStreetMap contributors. Borders: Natural Earth. These credits need to stay on the page and in the video.
