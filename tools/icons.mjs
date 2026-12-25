// Original minimal ink-on-paper one-stroke icon generator (zero dependencies).
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function lerpColor(bg, fg, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(bg[0] * (1 - a) + fg[0] * a),
    Math.round(bg[1] * (1 - a) + fg[1] * a),
    Math.round(bg[2] * (1 - a) + fg[2] * a)
  ];
}

function renderIcon(n) {
  const bg = [0xf6, 0xf4, 0xee];     // Warm paper
  const tileBg = [0xee, 0xeb, 0xe1]; // Subtle cell tile
  const dotCol = [0x9f, 0xa2, 0x96]; // Subtle grid stone/dot
  const ink = [0x2f, 0x52, 0x41];    // Pine ink stroke
  const startRing = [0x1e, 0x37, 0x2b];

  // 3x3 minimal grid with one stone obstacle at (1, 2) and a crisp Hamiltonian stroke.
  const coords = (c, r) => [
    0.26 + c * 0.24,
    0.26 + r * 0.24
  ];
  const path = [
    coords(0, 0),
    coords(1, 0),
    coords(2, 0),
    coords(2, 1),
    coords(1, 1),
    coords(0, 1),
    coords(0, 2),
    coords(1, 2)
  ];
  const wall = coords(2, 2);
  const strokeR = 0.044;
  const aa = 1.3 / n;
  const tileHalf = 0.095;
  const tileCorner = 0.028;

  const data = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    const row = y * (n * 3 + 1);
    data[row] = 0;
    const py = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const px = (x + 0.5) / n;
      let rgb = bg;

      // Subtle rounded grid squares behind every cell.
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const [cx, cy] = coords(c, r);
          const qx = Math.abs(px - cx) - (tileHalf - tileCorner);
          const qy = Math.abs(py - cy) - (tileHalf - tileCorner);
          const sdf = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - tileCorner;
          if (sdf < aa) {
            const cov = 0.5 - sdf / (2 * aa);
            const target = (r === 2 && c === 2) ? [0xd6, 0xd3, 0xc8] : tileBg;
            rgb = lerpColor(rgb, target, cov);
          }
        }
      }

      // Single-stroke path segments.
      let dStroke = Infinity;
      for (let i = 0; i < path.length - 1; i++) {
        const d = distToSegment(px, py, path[i][0], path[i][1], path[i + 1][0], path[i + 1][1]);
        if (d < dStroke) dStroke = d;
      }
      if (dStroke - strokeR < aa) {
        const cov = 0.5 - (dStroke - strokeR) / (2 * aa);
        rgb = lerpColor(rgb, ink, cov);
      }

      // Start node: paper dot inside pine ink ring.
      const dStart = Math.hypot(px - path[0][0], py - path[0][1]);
      if (dStart - 0.068 < aa) {
        const cov = 0.5 - (dStart - 0.068) / (2 * aa);
        rgb = lerpColor(rgb, startRing, cov);
      }
      if (dStart - 0.032 < aa) {
        const cov = 0.5 - (dStart - 0.032) / (2 * aa);
        rgb = lerpColor(rgb, bg, cov);
      }

      // End node subtle dot highlight.
      const dEnd = Math.hypot(px - path[path.length - 1][0], py - path[path.length - 1][1]);
      if (dEnd - 0.056 < aa) {
        const cov = 0.5 - (dEnd - 0.056) / (2 * aa);
        rgb = lerpColor(rgb, startRing, cov);
      }

      // Quiet center cross/dot on wall tile.
      const dWall = Math.hypot(px - wall[0], py - wall[1]);
      if (dWall - 0.02 < aa) {
        const cov = 0.5 - (dWall - 0.02) / (2 * aa);
        rgb = lerpColor(rgb, dotCol, cov);
      }

      const off = row + 1 + x * 3;
      data[off] = rgb[0];
      data[off + 1] = rgb[1];
      data[off + 2] = rgb[2];
    }
  }

  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`icons/app-${n}.png`, renderIcon(n));
}
console.log('Generated icons/app-180.png, app-192.png, app-512.png');
