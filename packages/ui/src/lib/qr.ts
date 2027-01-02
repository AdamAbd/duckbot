/**
 * QR Model 2, version 6-L, byte mode (max 134 UTF-8 bytes), 41x41 modules.
 * Pure local implementation adapted from `packages/cli/qr.cjs`. Zero network calls or dependencies.
 */
function multiply(a: number, b: number): number {
  let product = 0;
  let x = a;
  let y = b;
  while (y) {
    if (y & 1) product ^= x;
    y >>= 1;
    x = (x << 1) ^ (x & 128 ? 0x11d : 0);
  }
  return product;
}

function parity(bytes: number[]): number[] {
  let polynomial = [1];
  let root = 1;
  for (let i = 0; i < 18; i++) {
    const next = [...polynomial, 0];
    polynomial.forEach((v, j) => {
      next[j + 1] = (next[j + 1] ?? 0) ^ multiply(v, root);
    });
    polynomial = next;
    root = multiply(root, 2);
  }
  const remainder = Array<number>(18).fill(0);
  for (const byte of bytes) {
    const factor = byte ^ (remainder.shift() ?? 0);
    remainder.push(0);
    for (let i = 0; i < 18; i++) remainder[i] = (remainder[i] ?? 0) ^ multiply(factor, polynomial[i + 1] ?? 0);
  }
  return remainder;
}

export function qrMatrix(value: string): boolean[][] {
  const bytes = new TextEncoder().encode(value);
  if (bytes.length > 134) throw new Error("QR payload exceeds 134 bytes.");
  const data: number[] = [0x40 | (bytes.length >> 4)];
  let carry = bytes.length & 15;
  for (const byte of bytes) {
    data.push((carry << 4) | (byte >> 4));
    carry = byte & 15;
  }
  data.push(carry << 4);
  for (let i = 0; data.length < 136; i++) data.push(i % 2 ? 17 : 236);
  const a = data.slice(0, 68);
  const b = data.slice(68);
  const bits: number[] = [];
  for (const [left, right] of [
    [a, b],
    [parity(a), parity(b)],
  ] as const) {
    left.forEach((v, i) => {
      for (const byte of [v, right[i] ?? 0]) {
        for (let k = 7; k >= 0; k--) bits.push((byte >> k) & 1);
      }
    });
  }

  const size = 41;
  const grid: Array<Array<number | null>> = Array.from({ length: size }, () => Array<number | null>(size).fill(null));

  function square(x: number, y: number, radius: number, white: number) {
    for (let j = -radius; j <= radius; j++) {
      for (let i = -radius; i <= radius; i++) {
        const row = grid[y + j];
        if (row && row[x + i] === null) {
          const distance = Math.max(Math.abs(i), Math.abs(j));
          row[x + i] = distance !== white && distance !== 4 ? 1 : 0;
        }
      }
    }
  }

  square(3, 3, 4, 2);
  square(37, 3, 4, 2);
  square(3, 37, 4, 2);
  square(34, 34, 2, 1);

  for (let i = 8; i < 33; i++) {
    grid[6]![i] = i % 2 === 0 ? 1 : 0;
    grid[i]![6] = i % 2 === 0 ? 1 : 0;
  }

  // Format bits for level L and mask 0, including BCH and the format mask.
  for (let i = 0; i < 15; i++) {
    const bit = (0x77c4 >> i) & 1;
    if (i < 8) {
      grid[i < 6 ? i : i + 1]![8] = bit;
      grid[8]![40 - i] = bit;
    } else {
      grid[8]![i === 8 ? 7 : 14 - i] = bit;
      grid[26 + i]![8] = bit;
    }
  }
  grid[33]![8] = 1;

  let offset = 0;
  let up = true;
  for (let x = 40; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let j = 0; j < size; j++) {
      const y = up ? 40 - j : j;
      for (const c of [x, x - 1]) {
        if (grid[y]![c] === null) {
          grid[y]![c] = (bits[offset++] ?? 0) ^ ((c + y + 1) & 1);
        }
      }
    }
    up = !up;
  }

  return grid.map((row) => row.map((cell) => cell === 1));
}

export function qrSvgPath(matrix: boolean[][], quiet = 4): { viewBox: string; d: string } {
  const size = matrix.length + quiet * 2;
  const parts: string[] = [];
  for (let y = 0; y < matrix.length; y++) {
    const row = matrix[y]!;
    for (let x = 0; x < row.length; x++) {
      if (row[x]) parts.push(`M${x + quiet},${y + quiet}h1v1h-1z`);
    }
  }
  return { viewBox: `0 0 ${size} ${size}`, d: parts.join("") };
}
