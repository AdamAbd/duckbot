// QR Model 2, version 6-L, byte mode. The longest workers.dev URL fits in 134 bytes.
// Two blocks of 68 data and 18 Reed-Solomon check bytes, mask 0.
function multiply(a, b) {
  let product = 0;
  while (b) {
    if (b & 1) product ^= a;
    b >>= 1;
    a = (a << 1) ^ (a & 128 ? 0x11d : 0);
  }
  return product;
}
function parity(bytes) {
  let polynomial = [1];
  let root = 1;
  for (let i = 0; i < 18; i++) {
    const next = [...polynomial, 0];
    polynomial.forEach((v, j) => {
      next[j + 1] ^= multiply(v, root);
    });
    polynomial = next;
    root = multiply(root, 2);
  }
  const remainder = Array(18).fill(0);
  for (const byte of bytes) {
    const factor = byte ^ remainder.shift();
    remainder.push(0);
    for (let i = 0; i < 18; i++) remainder[i] ^= multiply(factor, polynomial[i + 1]);
  }
  return remainder;
}
function qr(address) {
  const bytes = Buffer.from(address);
  if (bytes.length > 134) throw new Error();
  const data = [0x40 | (bytes.length >> 4)];
  let carry = bytes.length & 15;
  for (const byte of bytes) {
    data.push((carry << 4) | (byte >> 4));
    carry = byte & 15;
  }
  data.push(carry << 4);
  for (let i = 0; data.length < 136; i++) data.push(i % 2 ? 17 : 236);
  const a = data.slice(0, 68),
    b = data.slice(68);
  const bits = [];
  for (const [left, right] of [
    [a, b],
    [parity(a), parity(b)],
  ]) {
    left.forEach((value, i) => {
      for (const byte of [value, right[i]]) for (let k = 7; k >= 0; k--) bits.push((byte >> k) & 1);
    });
  }
  const size = 41;
  const grid = Array.from({ length: size }, () => Array(size).fill(null));
  function square(x, y, radius, white) {
    for (let j = -radius; j <= radius; j++)
      for (let i = -radius; i <= radius; i++) {
        if (grid[y + j]?.[x + i] === null) {
          const distance = Math.max(Math.abs(i), Math.abs(j));
          grid[y + j][x + i] = distance !== white && distance !== 4;
        }
      }
  }
  square(3, 3, 4, 2);
  square(37, 3, 4, 2);
  square(3, 37, 4, 2);
  square(34, 34, 2, 1);
  for (let i = 8; i < 33; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
  // Format bits for level L and mask 0, including BCH and the format mask.
  for (let i = 0; i < 15; i++) {
    const bit = (0x77c4 >> i) & 1;
    if (i < 8) grid[i < 6 ? i : i + 1][8] = grid[8][40 - i] = bit;
    else grid[8][i === 8 ? 7 : 14 - i] = grid[26 + i][8] = bit;
  }
  grid[33][8] = 1;
  let offset = 0,
    up = true;
  for (let x = 40; x > 0; x -= 2) {
    if (x === 6) x--;
    for (let j = 0; j < size; j++) {
      const y = up ? 40 - j : j;
      for (const c of [x, x - 1]) if (grid[y][c] === null) grid[y][c] = (bits[offset++] ?? 0) ^ ((c + y + 1) & 1);
    }
    up = !up;
  }
  // Explicit black and white keep the quiet zone white in either terminal theme.
  let output = "";
  for (let y = -4; y < size + 4; y += 2) {
    output += "\x1b[30;107m";
    for (let x = -4; x < size + 4; x++) output += " ▀▄█"[(grid[y]?.[x] ? 1 : 0) + (grid[y + 1]?.[x] ? 2 : 0)];
    output += "\x1b[0m\n";
  }
  return output;
}
module.exports = { qr };
