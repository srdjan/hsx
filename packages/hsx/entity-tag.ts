// @light-fp adapter -- reads and writes HTTP entity tags
const TEXT_ENCODER = new TextEncoder();

const primes: number[] = [];
for (let n = 2; primes.length < 64; n++) {
  let prime = true;
  for (let d = 2; d * d <= n; d++) {
    if (n % d === 0) {
      prime = false;
      break;
    }
  }
  if (prime) primes.push(n);
}
const frac32 = (x: number): number => ((x - Math.floor(x)) * 0x100000000) | 0;
const H0 = new Int32Array(
  primes.slice(0, 8).map((p) => frac32(Math.sqrt(p))),
);
const K = new Int32Array(primes.map((p) => frac32(Math.cbrt(p))));
const W = new Int32Array(64);
const SHORT_BUF = new Uint8Array(128);

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");

/** Encode UTF-8 bytes with SHA-256 padding into a 64-byte-aligned buffer. */
function sha256Buffer(text: string): {
  readonly buf: Uint8Array;
  readonly total: number;
} {
  // Fast path: short ASCII strings (e.g. component ETags) fit in the reusable buffer.
  const n = text.length;
  if (n <= 119) {
    let ascii = true;
    for (let i = 0; i < n; i++) {
      const code = text.charCodeAt(i);
      if (code > 0x7f) {
        ascii = false;
        break;
      }
      SHORT_BUF[i] = code;
    }
    if (ascii) {
      const total = n < 56 ? 64 : 128;
      SHORT_BUF[n] = 0x80;
      SHORT_BUF.fill(0, n + 1, total - 4);
      const bitLen = n * 8;
      SHORT_BUF[total - 4] = (bitLen >>> 24) & 0xff;
      SHORT_BUF[total - 3] = (bitLen >>> 16) & 0xff;
      SHORT_BUF[total - 2] = (bitLen >>> 8) & 0xff;
      SHORT_BUF[total - 1] = bitLen & 0xff;
      return { buf: SHORT_BUF, total };
    }
  }
  const src = TEXT_ENCODER.encode(text);
  const len = src.length;
  const total = (len + 9 + 63) & ~63;
  const buf = new Uint8Array(total);
  buf.set(src);
  buf[len] = 0x80;
  const bitLen = len * 8;
  buf[total - 8] = (bitLen / 0x100000000000000) >>> 0;
  buf[total - 7] = (bitLen / 0x1000000000000) >>> 0;
  buf[total - 6] = (bitLen / 0x10000000000) >>> 0;
  buf[total - 5] = (bitLen / 0x100000000) >>> 0;
  buf[total - 4] = (bitLen >>> 24) & 0xff;
  buf[total - 3] = (bitLen >>> 16) & 0xff;
  buf[total - 2] = (bitLen >>> 8) & 0xff;
  buf[total - 1] = bitLen & 0xff;
  return { buf, total };
}

/** Synchronous SHA-256 hex digest (FIPS 180-4). */
export const sha256Hex = (text: string): string => {
  const { buf, total } = sha256Buffer(text);
  let h0 = H0[0];
  let h1 = H0[1];
  let h2 = H0[2];
  let h3 = H0[3];
  let h4 = H0[4];
  let h5 = H0[5];
  let h6 = H0[6];
  let h7 = H0[7];

  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) {
      const p = off + (i << 2);
      W[i] = (buf[p] << 24) | (buf[p + 1] << 16) | (buf[p + 2] << 8) |
        buf[p + 3];
    }
    for (let i = 16; i < 64; i++) {
      const x = W[i - 15];
      const y = W[i - 2];
      const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^
        (x >>> 3);
      const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^
        (y >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + s1 + ch + K[i] + W[i]) | 0;
      const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }

    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }

  return hex8(h0) + hex8(h1) + hex8(h2) + hex8(h3) +
    hex8(h4) + hex8(h5) + hex8(h6) + hex8(h7);
};

/** The quoted SHA-256 of a text, without the weak prefix. */
export const entityTag = (text: string): string => `"${sha256Hex(text)}"`;

const HEX_BYTES: readonly string[] = Array.from(
  { length: 256 },
  (_, i) => i.toString(16).padStart(2, "0"),
);

/** Hardware-accelerated async SHA-256 for large dynamic inputs (> 2 KiB). */
export const entityTagAsync = async (text: string): Promise<string> => {
  if (text.length <= 2048) return entityTag(text);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    TEXT_ENCODER.encode(text),
  );
  const bytes = new Uint8Array(digest);
  let hex = '"';
  for (let i = 0; i < bytes.length; i++) hex += HEX_BYTES[bytes[i]];
  return `${hex}"`;
};

/** Does the browser already hold the response with this tag? */
export const holdsTag = (req: Request, tag: string): boolean => {
  const header = req.headers.get("if-none-match");
  if (header === null) return false;
  if (header === tag || header === `W/${tag}`) return true;
  return header.split(",").some((entry) =>
    entry.trim().replace(/^W\//, "") === tag
  );
};
