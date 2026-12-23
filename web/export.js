// Makes the video on this device, frame by frame, so nothing is uploaded and
// nothing costs anything. H.264 where the browser can, otherwise VP9/AV1.
import { Muxer, ArrayBufferTarget } from "mp4-muxer";
import { needsTiles } from "./film.js";

export const SHAPES = { square: [1, 1], tall: [9, 16], wide: [16, 9], portrait: [4, 5] };
export const sizeOf = (shape, short) => {
  const [a, b] = SHAPES[shape], even = (n) => Math.round(n / 2) * 2;
  return a >= b ? [even((short * a) / b), short] : [short, even((short * b) / a)];
};
async function pickCodec(width, height, framerate) {
  const bitrate = Math.round(Math.min(40e6, width * height * framerate * 0.18));
  const px = width * height;
  const level = px * framerate > 1920 * 1088 * 60 ? "34" : px > 1920 * 1088 ? "33" : framerate > 30 ? "2a" : "28";
  for (const [codec, mux] of [["avc1.6400" + level, "avc"], ["avc1.4d00" + level, "avc"], ["avc1.4200" + level, "avc"], ["vp09.00.51.08", "vp9"], ["av01.0.12M.08", "av1"]]) {
    const cfg = { codec, width, height, bitrate, framerate, latencyMode: "quality", ...(mux === "avc" ? { avc: { format: "avc" } } : {}) };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return { cfg, mux }; } catch {}
  }
  return null;
}
export async function canExport(w, h, fps) { return typeof VideoEncoder === "function" && !!(await pickCodec(w, h, fps)); }

export async function exportVideo(film, { shape, short, fps, onProgress, signal }) {
  if (typeof VideoEncoder !== "function") throw new Error("This browser can't make videos. Update it (iPhones need iOS 16.4 or later), or open this page in Chrome or Safari.");
  const [W, H] = sizeOf(shape, short), picked = await pickCodec(W, H, fps);
  if (!picked) throw new Error("This phone can't make a video that big. Try a smaller size.");
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d", { alpha: false });
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: picked.mux, width: W, height: H, frameRate: fps }, fastStart: "in-memory" });
  let failed = null;
  const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => { failed = e; } });
  enc.configure(picked.cfg);
  await film.load(); await document.fonts.ready;
  const frames = Math.round(film.T.total * fps), tiles = needsTiles(film.opts.style);
  let missing = 0;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      if (failed) throw failed;
      const t = i / fps;
      if (tiles) missing += (await film.globe.ready(film.view(t, W, H))) ? 1 : 0;
      film.frame(ctx, t, W, H);
      const f = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / fps), duration: Math.round(1e6 / fps) });
      enc.encode(f, { keyFrame: i % (fps * 2) === 0 });
      f.close();
      while (enc.encodeQueueSize > 3 && !failed) await new Promise((r) => setTimeout(r, 4));
      if (i % 4 === 0) { onProgress((i + 1) / frames); await new Promise((r) => setTimeout(r, 0)); }
    }
    await enc.flush();
    if (failed) throw failed;
  } finally { if (enc.state !== "closed") enc.close(); canvas.width = canvas.height = 1; }
  muxer.finalize();
  return { blob: new Blob([target.buffer], { type: "video/mp4" }), W, H, blurry: missing / frames };
}
