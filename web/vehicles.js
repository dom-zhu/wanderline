// Vehicles seen from above, nose up, drawn once and reused.
const made = new Map();
const S = 256;
const draw = {
  plane(c) {
    const both = (f) => { f(); c.save(); c.scale(-1, 1); f(); c.restore(); };
    const body = c.createLinearGradient(-9, 0, 9, 0); body.addColorStop(0, "#b9c4d0"); body.addColorStop(0.4, "#fff"); body.addColorStop(1, "#ced7e0");
    both(() => { // wing, engine, tailplane
      const g = c.createLinearGradient(0, 0, 92, 30); g.addColorStop(0, "#f4f7fa"); g.addColorStop(1, "#c3cdd8");
      c.fillStyle = "#8b97a5"; c.beginPath(); c.roundRect(29, -20, 11, 25, 5); c.fill();
      c.fillStyle = g; c.beginPath(); c.moveTo(6, -22); c.lineTo(90, 32); c.lineTo(92, 43); c.lineTo(84, 42); c.lineTo(6, 20); c.closePath(); c.fill();
      c.strokeStyle = "#a9b5c2"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(10, 10); c.lineTo(80, 38); c.stroke();
      c.fillStyle = "#ff7a3d"; c.beginPath(); c.moveTo(82, 27); c.lineTo(90, 32); c.lineTo(92, 43); c.lineTo(84, 42); c.closePath(); c.fill();
      c.fillStyle = g; c.beginPath(); c.moveTo(4, 66); c.lineTo(33, 86); c.lineTo(33, 93); c.lineTo(4, 85); c.closePath(); c.fill();
    });
    c.fillStyle = body; c.beginPath(); c.moveTo(0, -96); c.bezierCurveTo(9, -92, 10, -76, 10, -62); c.lineTo(9.5, 40); c.bezierCurveTo(9, 66, 5, 84, 0, 96); c.bezierCurveTo(-5, 84, -9, 66, -9.5, 40); c.lineTo(-10, -62); c.bezierCurveTo(-10, -76, -9, -92, 0, -96); c.fill();
    c.fillStyle = "#2b3947"; c.beginPath(); c.moveTo(-6, -79); c.quadraticCurveTo(0, -87, 6, -79); c.lineTo(5, -74); c.quadraticCurveTo(0, -79, -5, -74); c.closePath(); c.fill();
    c.fillStyle = "#ff7a3d"; c.beginPath(); c.moveTo(0, 56); c.lineTo(2.6, 88); c.lineTo(0, 97); c.lineTo(-2.6, 88); c.closePath(); c.fill();
  },
  train(c) {
    for (const [y, h] of [[-94, 62], [-28, 58], [34, 58]]) {
      const g = c.createLinearGradient(-17, 0, 17, 0); g.addColorStop(0, "#c5ced8"); g.addColorStop(0.5, "#fff"); g.addColorStop(1, "#cfd7e0");
      c.fillStyle = g; c.beginPath(); y < -90 ? c.roundRect(-17, y, 34, h, [17, 17, 4, 4]) : c.roundRect(-17, y, 34, h, 4); c.fill();
      c.fillStyle = "#ff7a3d"; c.fillRect(-17, y + 20, 4, h - 24); c.fillRect(13, y + 20, 4, h - 24);
      c.fillStyle = "#b4bfcb"; c.fillRect(-7, y + 24, 14, h - 34);
    }
    c.fillStyle = "#2b3947"; c.beginPath(); c.roundRect(-10, -84, 20, 11, 5); c.fill();
  },
  car(c) {
    c.fillStyle = "#1c242d"; for (const [x, y] of [[-38, -52], [28, -52], [-38, 28], [28, 28]]) { c.beginPath(); c.roundRect(x, y, 10, 26, 4); c.fill(); }
    const g = c.createLinearGradient(-34, 0, 34, 0); g.addColorStop(0, "#e2622a"); g.addColorStop(0.5, "#ff8a50"); g.addColorStop(1, "#e2622a");
    c.fillStyle = g; c.beginPath(); c.roundRect(-34, -78, 68, 156, [26, 26, 18, 18]); c.fill();
    c.fillStyle = "#24313d"; c.beginPath(); c.roundRect(-26, -34, 52, 78, 14); c.fill();
    c.fillStyle = "#ff9d68"; c.beginPath(); c.roundRect(-23, -12, 46, 40, 8); c.fill();
    c.fillStyle = "#fff6d8"; c.beginPath(); c.roundRect(-27, -75, 13, 7, 3); c.roundRect(14, -75, 13, 7, 3); c.fill();
  },
  bus(c) {
    c.fillStyle = "#1c242d"; for (const [x, y] of [[-32, -62], [23, -62], [-32, 44], [23, 44]]) { c.beginPath(); c.roundRect(x, y, 9, 24, 3); c.fill(); }
    c.fillStyle = "#2b3947"; for (const x of [-37, 29]) { c.beginPath(); c.roundRect(x, -92, 8, 13, 3); c.fill(); }
    const g = c.createLinearGradient(-29, 0, 29, 0); g.addColorStop(0, "#e8a312"); g.addColorStop(0.5, "#ffd257"); g.addColorStop(1, "#e8a312");
    c.fillStyle = g; c.beginPath(); c.roundRect(-29, -98, 58, 196, [13, 13, 8, 8]); c.fill();
    c.fillStyle = "#24313d"; c.beginPath(); c.roundRect(-24, -93, 48, 15, [9, 9, 4, 4]); c.fill();
    c.fillStyle = "#fff3cf"; c.beginPath(); c.roundRect(-21, -68, 42, 152, 7); c.fill();
    c.fillStyle = "#c9d2db"; for (const y of [-46, 36]) { c.beginPath(); c.roundRect(-13, y, 26, 28, 5); c.fill(); }
    c.fillStyle = "#e8a312"; c.fillRect(-13, -4, 26, 4); c.fillRect(-13, 8, 26, 4);
  },
  boat(c) {
    c.fillStyle = "rgba(255,255,255,.35)"; c.beginPath(); c.moveTo(-26, 70); c.lineTo(-40, 122); c.lineTo(40, 122); c.lineTo(26, 70); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.moveTo(0, -98); c.bezierCurveTo(34, -52, 36, 10, 30, 82); c.lineTo(-30, 82); c.bezierCurveTo(-36, 10, -34, -52, 0, -98); c.fill();
    c.fillStyle = "#cf9a63"; c.beginPath(); c.moveTo(0, -78); c.bezierCurveTo(25, -40, 27, 10, 23, 72); c.lineTo(-23, 72); c.bezierCurveTo(-27, 10, -25, -40, 0, -78); c.fill();
    c.fillStyle = "#f3f6f8"; c.beginPath(); c.roundRect(-17, -22, 34, 66, 8); c.fill();
    c.fillStyle = "#2b3947"; c.beginPath(); c.roundRect(-14, -18, 28, 13, 5); c.fill();
    c.fillStyle = "#ff7a3d"; c.beginPath(); c.roundRect(-9, 12, 18, 20, 5); c.fill();
  },
  walk(c) {
    c.fillStyle = "#fff"; c.beginPath(); c.arc(0, 0, 52, 0, 7); c.fill();
    c.fillStyle = "#ff7a3d"; c.beginPath(); c.arc(0, 0, 40, 0, 7); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.moveTo(0, -24); c.lineTo(18, 20); c.lineTo(0, 9); c.lineTo(-18, 20); c.closePath(); c.fill();
  },
};
export function vehicle(mode) {
  if (!made.has(mode)) {
    const pic = document.createElement("canvas"), sh = document.createElement("canvas");
    pic.width = pic.height = sh.width = sh.height = S;
    const c = pic.getContext("2d"); c.translate(S / 2, S / 2); draw[mode](c);
    const d = sh.getContext("2d"); d.filter = "blur(4px)"; d.drawImage(pic, 0, 0); d.filter = "none"; d.globalCompositeOperation = "source-in"; d.fillStyle = "#000"; d.fillRect(0, 0, S, S);
    made.set(mode, { picture: pic, shadow: sh });
  }
  return made.get(mode);
}
