/**
 * Tiny PNG generator for test data, using only node:zlib. Produces clearly synthetic
 * images (geometric identicon avatars and abstract "photo" placeholders), never photos
 * of real people or places.
 */
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Encodes an RGB pixel function as a PNG buffer. */
function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      raw[o++] = r; raw[o++] = g; raw[o++] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const PALETTE = ['#1f4d3a', '#b44a30', '#3f6c9e', '#7a4f86', '#8a5d0c', '#2d6a50', '#9c3f5c', '#35707a'];

/** 5×5 mirrored identicon on a soft background, like GitHub's default avatars. */
export function identicon(rand, size = 160) {
  const fg = hex(PALETTE[Math.floor(rand() * PALETTE.length)]);
  const bg = [246, 241, 232];
  const cells = Array.from({ length: 5 }, () => {
    const half = [rand() < 0.5, rand() < 0.5, rand() < 0.5];
    return [half[0], half[1], half[2], half[1], half[0]];
  });
  const pad = size / 8; const cell = (size - pad * 2) / 5;
  return png(size, size, (x, y) => {
    const cx = Math.floor((x - pad) / cell); const cy = Math.floor((y - pad) / cell);
    return cx >= 0 && cx < 5 && cy >= 0 && cy < 5 && cells[cy][cx] ? fg : bg;
  });
}

/** Abstract placeholder "photo": a two-colour gradient with a few soft discs. */
export function placeholderPhoto(rand, width = 480, height = 360) {
  const a = hex(PALETTE[Math.floor(rand() * PALETTE.length)]);
  const b = [236, 228, 214];
  const discs = Array.from({ length: 3 + Math.floor(rand() * 3) }, () => ({
    x: rand() * width, y: rand() * height, r: 30 + rand() * 90, c: hex(PALETTE[Math.floor(rand() * PALETTE.length)]),
  }));
  return png(width, height, (x, y) => {
    const t = (x / width + y / height) / 2;
    let px = [0, 1, 2].map((i) => Math.round(b[i] * (1 - t) + a[i] * t * 0.6 + b[i] * t * 0.4));
    for (const d of discs) {
      if ((x - d.x) ** 2 + (y - d.y) ** 2 < d.r ** 2) px = px.map((v, i) => Math.round(v * 0.45 + d.c[i] * 0.55));
    }
    return px.map((v) => v & 0xf8); // posterise a little so it compresses well
  });
}
