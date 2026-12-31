/**
 * Self-contained ISO/IEC 18004 Byte-Mode QR Code Matrix Encoder (Versions 1..7, ECC Level M).
 * Zero external npm dependencies required; produces crisp scannable matrices for verification URLs.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if ((x & 0x100) !== 0) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      const coeff = poly[j];
      next[j] ^= coeff;
      next[j + 1] ^= coeff === 0 ? 0 : GF_EXP[GF_LOG[coeff] + GF_LOG[root]];
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: readonly number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Array<number>(ecLen).fill(0);
  for (const b of data) {
    const factor = b ^ rem[0];
    rem.shift();
    rem.push(0);
    if (factor !== 0) {
      const logF = GF_LOG[factor];
      for (let i = 0; i < ecLen; i += 1) {
        const g = gen[i + 1];
        if (g !== 0) {
          rem[i] ^= GF_EXP[logF + GF_LOG[g]];
        }
      }
    }
  }
  return rem;
}

interface QrVersionSpec {
  version: number;
  totalDataCodewords: number;
  ecCodewordsPerBlock: number;
  numBlocks: number;
  alignmentCenters: readonly number[];
}

const QR_VERSION_SPECS_M: readonly QrVersionSpec[] = [
  { version: 1, totalDataCodewords: 16, ecCodewordsPerBlock: 10, numBlocks: 1, alignmentCenters: [] },
  { version: 2, totalDataCodewords: 28, ecCodewordsPerBlock: 16, numBlocks: 1, alignmentCenters: [6, 18] },
  { version: 3, totalDataCodewords: 44, ecCodewordsPerBlock: 26, numBlocks: 1, alignmentCenters: [6, 22] },
  { version: 4, totalDataCodewords: 64, ecCodewordsPerBlock: 18, numBlocks: 2, alignmentCenters: [6, 26] },
  { version: 5, totalDataCodewords: 86, ecCodewordsPerBlock: 24, numBlocks: 2, alignmentCenters: [6, 30] },
  { version: 6, totalDataCodewords: 108, ecCodewordsPerBlock: 16, numBlocks: 4, alignmentCenters: [6, 34] },
  { version: 7, totalDataCodewords: 124, ecCodewordsPerBlock: 18, numBlocks: 4, alignmentCenters: [6, 22, 38] },
];

export function encodeQrMatrix(text: string): boolean[][] {
  const payload = Array.from(new TextEncoder().encode(text.trim()));
  const spec = QR_VERSION_SPECS_M.find((s) => payload.length <= s.totalDataCodewords - 2);
  if (!spec) {
    throw new Error('Verification URL exceeds QR capacity (max 122 bytes).');
  }

  const { version, totalDataCodewords, ecCodewordsPerBlock, numBlocks, alignmentCenters } = spec;
  const size = 17 + 4 * version;

  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4);
  pushBits(payload.length, 8);
  for (const byte of payload) pushBits(byte, 8);

  const maxBits = totalDataCodewords * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) {
      byte = (byte << 1) | bits[i + j];
    }
    codewords.push(byte);
  }

  const pads = [0xec, 0x11];
  let padIdx = 0;
  while (codewords.length < totalDataCodewords) {
    codewords.push(pads[padIdx % 2]);
    padIdx += 1;
  }

  const blockLen = totalDataCodewords / numBlocks;
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < numBlocks; b += 1) {
    const blk = codewords.slice(b * blockLen, (b + 1) * blockLen);
    dataBlocks.push(blk);
    ecBlocks.push(rsRemainder(blk, ecCodewordsPerBlock));
  }

  const interleaved: number[] = [];
  for (let i = 0; i < blockLen; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) interleaved.push(dataBlocks[b][i]);
  }
  for (let i = 0; i < ecCodewordsPerBlock; i += 1) {
    for (let b = 0; b < numBlocks; b += 1) interleaved.push(ecBlocks[b][i]);
  }

  const finalBits: number[] = [];
  for (const byte of interleaved) {
    for (let i = 7; i >= 0; i -= 1) finalBits.push((byte >>> i) & 1);
  }

  const modules: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    new Array<boolean>(size).fill(false),
  );

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark;
      isFunc[r][c] = true;
    }
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r >= 0 && r < size && c >= 0 && c < size) {
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onEdge = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (onEdge || inCore));
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  for (const ar of alignmentCenters) {
    for (const ac of alignmentCenters) {
      const overlapsFinder =
        (ar === 6 && ac === 6) ||
        (ar === 6 && ac === size - 7) ||
        (ar === size - 7 && ac === 6);
      if (overlapsFinder) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          setFunc(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }

  if (version >= 7) {
    let vrem = version << 12;
    for (let i = 17; i >= 12; i -= 1) {
      if (((vrem >>> i) & 1) !== 0) vrem ^= 0x1f25 << (i - 12);
    }
    const vbits = (version << 12) | vrem;
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vbits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(b, a, bit);
      setFunc(a, b, bit);
    }
  }

  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true);

  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!isFunc[r][c]) {
          let dark = bitIdx < finalBits.length ? finalBits[bitIdx] === 1 : false;
          bitIdx += 1;
          if ((r + c) % 2 === 0) dark = !dark;
          modules[r][c] = dark;
        }
      }
    }
    upward = !upward;
  }

  const fmtData = (0b00 << 3) | 0b000;
  let rem = fmtData << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if (((rem >>> i) & 1) !== 0) rem ^= 0b10100110111 << (i - 10);
  }
  const fmt = ((fmtData << 10) | rem) ^ 0b101010000010010;
  const fbit = (i: number) => ((fmt >>> i) & 1) === 1;

  for (let i = 0; i < 6; i += 1) setFunc(8, i, fbit(14 - i));
  setFunc(8, 7, fbit(8));
  setFunc(8, 8, fbit(7));
  setFunc(7, 8, fbit(6));
  for (let i = 0; i < 6; i += 1) setFunc(5 - i, 8, fbit(5 - i));
  for (let i = 0; i < 8; i += 1) setFunc(8, size - 1 - i, fbit(i));
  for (let i = 0; i < 7; i += 1) setFunc(size - 7 + i, 8, fbit(14 - i));

  return modules;
}
