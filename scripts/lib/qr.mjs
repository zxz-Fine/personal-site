// 零依赖轻量 QR Code 编码器（ISO/IEC 18004 Byte 模式，容错等级 L，支持 Version 1–4 最多 78 字节 URL）
// 输出布尔矩阵、矢量 SVG 以及终端半块字符二维码。

const VERSIONS = [
  { v: 1, size: 21, dataBytes: 19, ecBytes: 7, align: [] },
  { v: 2, size: 25, dataBytes: 34, ecBytes: 10, align: [6, 18] },
  { v: 3, size: 29, dataBytes: 55, ecBytes: 15, align: [6, 22] },
  { v: 4, size: 33, dataBytes: 80, ecBytes: 20, align: [6, 26] },
];

// GF(256) 对数/指数表（多项式 0x11d）
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];

const gfMul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

const rsEncode = (data, ecLen) => {
  let gen = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(gen.length + 1).fill(0);
    for (let j = 0; j < gen.length; j++) {
      next[j] ^= gen[j];
      next[j + 1] ^= gfMul(gen[j], EXP[i]);
    }
    gen = next;
  }
  const rem = new Uint8Array(ecLen);
  for (const byte of data) {
    const factor = byte ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) rem[j] ^= gfMul(gen[j + 1], factor);
  }
  return rem;
};

const encodeBytes = (text) => {
  const bytes = Buffer.from(text, 'utf8');
  const spec = VERSIONS.find((s) => bytes.length + 2 <= s.dataBytes);
  if (!spec) throw new Error(`URL 过长（${bytes.length} 字节），超出 QR Version 4 容量`);
  const bits = [];
  const push = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };
  push(0b0100, 4); // Byte mode
  push(bytes.length, 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, spec.dataBytes * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    codewords.push(v);
  }
  for (let i = 0; codewords.length < spec.dataBytes; i++) codewords.push(i % 2 ? 0x11 : 0xec);
  const ec = rsEncode(codewords, spec.ecBytes);
  return { spec, all: [...codewords, ...ec] };
};

const makeFormatBits = (ecLevelBits, maskId) => {
  const data = (ecLevelBits << 3) | maskId;
  let rem = data << 10;
  for (let i = 4; i >= 0; i--) if ((rem >> (i + 10)) & 1) rem ^= 0x537 << i;
  return ((data << 10) | rem) ^ 0x5412;
};

export function qrMatrix(text) {
  const { spec, all } = encodeBytes(text);
  const n = spec.size;
  const mat = Array.from({ length: n }, () => new Uint8Array(n));
  const res = Array.from({ length: n }, () => new Uint8Array(n));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) { mat[r][c] = v ? 1 : 0; res[r][c] = 1; } };

  // 三个定位符 + 白边分隔符
  for (const [sr, sc] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inside && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        set(sr + r, sc + c, dark);
      }
    }
  }
  // 校正图形（Version 2–4）
  if (spec.align.length === 2) {
    const [a0, a1] = spec.align;
    for (let r = -2; r <= 2; r++) {
      for (let c = -2; c <= 2; c++) {
        const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
        set(a1 + r, a1 + c, dark);
      }
    }
    void a0;
  }
  // 时序图形与暗模块
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  set(n - 8, 8, 1);

  // 预留格式信息位（先占位，放完数据后再写入）
  for (let i = 0; i < 9; i++) { if (!res[8][i]) res[8][i] = 1; if (!res[i][8]) res[i][8] = 1; }
  for (let i = 0; i < 8; i++) { res[8][n - 1 - i] = 1; res[n - 1 - i][8] = 1; }

  // 按标准之字形写入数据位，并应用 Mask 0: (r + c) % 2 === 0
  let bitIdx = 0;
  const totalBits = all.length * 8;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    const upward = (((n - 1 - col) >> 1) & 1) === 0;
    for (let step = 0; step < n; step++) {
      const row = upward ? n - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (res[row][c]) continue;
        const bit = bitIdx < totalBits ? (all[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1 : 0;
        bitIdx++;
        mat[row][c] = bit ^ (((row + c) & 1) === 0 ? 1 : 0);
      }
    }
  }

  // 写入 Level L (01) + Mask 0 (000) 格式信息
  const fmt = makeFormatBits(0b01, 0b000);
  const fCoords1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const fCoords2 = [[n - 1, 8], [n - 2, 8], [n - 3, 8], [n - 4, 8], [n - 5, 8], [n - 6, 8], [n - 7, 8], [8, n - 8], [8, n - 7], [8, n - 6], [8, n - 5], [8, n - 4], [8, n - 3], [8, n - 2], [8, n - 1]];
  for (let i = 0; i < 15; i++) {
    const bit = (fmt >> (14 - i)) & 1;
    mat[fCoords1[i][0]][fCoords1[i][1]] = bit;
    mat[fCoords2[i][0]][fCoords2[i][1]] = bit;
  }
  return mat;
}

export function qrSvg(text, size = 240) {
  const m = qrMatrix(text);
  const n = m.length;
  const pad = 3;
  const paths = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (m[r][c]) paths.push(`M${c + pad},${r + pad}h1v1h-1z`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${n + pad * 2} ${n + pad * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path fill="#1d1b19" d="${paths.join('')}"/></svg>`;
}

export function qrTerminal(text) {
  const m = qrMatrix(text);
  const n = m.length;
  const at = (r, c) => (r >= 0 && c >= 0 && r < n && c < n ? m[r][c] : 0);
  const lines = [];
  for (let r = -1; r <= n; r += 2) {
    let line = '  ';
    for (let c = -1; c <= n; c++) {
      const top = at(r, c), bot = at(r + 1, c);
      line += top && bot ? '█' : top ? '▀' : bot ? '▄' : ' ';
    }
    lines.push(line);
  }
  return lines.join('\n');
}
