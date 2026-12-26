/*
 * A QR code of a short text as an SVG: byte mode, error correction M, the
 * smallest size that fits (ISO/IEC 18004). Modules are read as [y][x] and are
 * true where dark.
 */

const CORRECTION_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
const LEVEL_M = 0b00;
const QUIET_MODULES = 4;

type Modules = boolean[][];

export function qrSvg(text: string): string {
  const modules = qrModules(text);
  const side = modules.length + 2 * QUIET_MODULES;
  const dark = modules.flatMap((row, y) => row.flatMap((isDark, x) => (isDark ? [`M${x + QUIET_MODULES} ${y + QUIET_MODULES}h1v1h-1z`] : [])));
  return `<svg class="client-qr" viewBox="0 0 ${side} ${side}" role="img" aria-label="QR code of the pairing link" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${side}v${side}H0z"/><path fill="#000" d="${dark.join("")}"/></svg>`;
}

export function qrModules(text: string): Modules {
  const bytes = [...new TextEncoder().encode(text)];
  const version = smallestVersion(bytes.length);
  const { modules, reserved } = withFixedPatterns(version);
  placeData(modules, reserved, withCorrection(dataCodewords(bytes, version), version));
  const masked = MASKS.map((flips, mask) => {
    const candidate = modules.map((row, y) => row.map((dark, x) => (reserved[y][x] ? dark : dark !== flips(x, y))));
    drawFormat(candidate, mask);
    return candidate;
  });
  return masked.reduce((best, candidate) => (penalty(candidate) < penalty(best) ? candidate : best));
}

// ---- sizes ----------------------------------------------------------------------------------

const sideOf = (version: number) => version * 4 + 17;

function rawCodewords(version: number): number {
  const alignments = alignmentCentres(version).length;
  const functional = 3 * 64 + 2 * 15 + 1 + 2 * (sideOf(version) - 16) + (version >= 7 ? 36 : 0) + (version >= 2 ? (alignments ** 2 - 3) * 25 - 2 * (alignments - 2) * 5 : 0);
  return Math.floor((sideOf(version) ** 2 - functional) / 8);
}

const dataLength = (version: number) => rawCodewords(version) - CORRECTION_PER_BLOCK[version - 1] * BLOCKS[version - 1];
const lengthBits = (version: number) => (version < 10 ? 8 : 16);

function smallestVersion(byteCount: number): number {
  for (let version = 1; version <= BLOCKS.length; version++) {
    if (4 + lengthBits(version) + 8 * byteCount <= 8 * dataLength(version)) return version;
  }
  throw new Error("too long for a QR code");
}

// ---- codewords ------------------------------------------------------------------------------

function dataCodewords(bytes: number[], version: number): number[] {
  const capacity = 8 * dataLength(version);
  const bits = [bitsOf(0b0100, 4), bitsOf(bytes.length, lengthBits(version)), ...bytes.map((byte) => bitsOf(byte, 8))].join("");
  const ended = bits + "0".repeat(Math.min(4, capacity - bits.length));
  const whole = ended.padEnd(Math.ceil(ended.length / 8) * 8, "0");
  const words = whole.match(/.{8}/g)!.map((word) => parseInt(word, 2));
  while (words.length < capacity / 8) words.push((words.length - whole.length / 8) % 2 === 0 ? 0xec : 0x11);
  return words;
}

const bitsOf = (value: number, length: number) => value.toString(2).padStart(length, "0");

/** Splits the data into blocks, adds each block's correction words and interleaves them. */
function withCorrection(data: number[], version: number): number[] {
  const count = BLOCKS[version - 1];
  const short = Math.floor(data.length / count);
  const longer = data.length % count;
  const divisor = correctionDivisor(CORRECTION_PER_BLOCK[version - 1]);
  let start = 0;
  const blocks = Array.from({ length: count }, (_, index) => {
    const block = data.slice(start, start + short + (index >= count - longer ? 1 : 0));
    start += block.length;
    return { block, correction: remainder(block, divisor) };
  });
  return [...interleaved(blocks.map(({ block }) => block)), ...interleaved(blocks.map(({ correction }) => correction))];
}

function interleaved(blocks: number[][]): number[] {
  const longest = Math.max(...blocks.map((block) => block.length));
  return Array.from({ length: longest }, (_, index) => blocks.filter((block) => index < block.length).map((block) => block[index])).flat();
}

/** Multiplication in GF(2^8) modulo x^8 + x^4 + x^3 + x^2 + 1. */
function multiply(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >> 7) * 0x11d);
    product ^= ((b >> bit) & 1) * a;
  }
  return product;
}

function correctionDivisor(degree: number): number[] {
  let divisor = [1];
  let root = 1;
  for (let step = 0; step < degree; step++) {
    const raised = [...divisor, 0];
    divisor = raised.map((term, index) => term ^ (index > 0 ? multiply(divisor[index - 1], root) : 0));
    root = multiply(root, 2);
  }
  return divisor.slice(1);
}

function remainder(data: number[], divisor: number[]): number[] {
  return data.reduce((left, word) => {
    const factor = word ^ left[0];
    return [...left.slice(1), 0].map((term, index) => term ^ multiply(divisor[index], factor));
  }, divisor.map(() => 0));
}

// ---- drawing --------------------------------------------------------------------------------

function alignmentCentres(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const fromTheEnd = Array.from({ length: count - 1 }, (_, index) => sideOf(version) - 7 - index * step);
  return [6, ...fromTheEnd.reverse()];
}

function withFixedPatterns(version: number): { modules: Modules; reserved: Modules } {
  const side = sideOf(version);
  const modules: Modules = Array.from({ length: side }, () => new Array<boolean>(side).fill(false));
  const reserved: Modules = modules.map((row) => [...row]);
  const draw = (x: number, y: number, dark: boolean) => {
    if (x < 0 || y < 0 || x >= side || y >= side) return;
    modules[y][x] = dark;
    reserved[y][x] = true;
  };
  const square = (centreX: number, centreY: number, reach: number, darkAt: (ring: number) => boolean) => {
    for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) draw(centreX + dx, centreY + dy, darkAt(Math.max(Math.abs(dx), Math.abs(dy))));
  };

  for (let at = 0; at < side; at++) {
    draw(at, 6, at % 2 === 0);
    draw(6, at, at % 2 === 0);
  }
  for (const [x, y] of [[3, 3], [side - 4, 3], [3, side - 4]]) square(x, y, 4, (ring) => ring !== 2 && ring !== 4);
  const centres = alignmentCentres(version);
  const last = centres.length - 1;
  centres.forEach((x, column) =>
    centres.forEach((y, row) => {
      const underAFinder = (column === 0 && row === 0) || (column === 0 && row === last) || (column === last && row === 0);
      if (!underAFinder) square(x, y, 2, (ring) => ring !== 1);
    }),
  );
  drawFormat(modules, 0);
  for (const [x, y] of formatPlaces(side)) reserved[y][x] = true;
  reserved[side - 8][8] = true;
  if (version >= 7) drawVersion(version, side, draw);
  return { modules, reserved };
}

function formatPlaces(side: number): [number, number][] {
  const aroundTheCorner: [number, number][] = [0, 1, 2, 3, 4, 5, 7, 8].map((y) => [8, y]);
  const alongTheTop: [number, number][] = [7, 5, 4, 3, 2, 1, 0].map((x) => [x, 8]);
  const right = Array.from({ length: 8 }, (_, index): [number, number] => [side - 1 - index, 8]);
  const bottom = Array.from({ length: 7 }, (_, index): [number, number] => [8, side - 7 + index]);
  return [...aroundTheCorner, ...alongTheTop, ...right, ...bottom];
}

/** The level and the mask, written twice, with the one module that is always dark. */
function drawFormat(modules: Modules, mask: number): void {
  const side = modules.length;
  const data = (LEVEL_M << 3) | mask;
  const bits = ((data << 10) | checkBits(data, 10, 0x537)) ^ 0x5412;
  formatPlaces(side).forEach(([x, y], index) => (modules[y][x] = ((bits >> (index % 15)) & 1) === 1));
  modules[side - 8][8] = true;
}

function drawVersion(version: number, side: number, draw: (x: number, y: number, dark: boolean) => void): void {
  const bits = (version << 12) | checkBits(version, 12, 0x1f25);
  for (let index = 0; index < 18; index++) {
    const dark = ((bits >> index) & 1) === 1;
    const near = Math.floor(index / 3);
    const far = side - 11 + (index % 3);
    draw(far, near, dark);
    draw(near, far, dark);
  }
}

function checkBits(value: number, count: number, generator: number): number {
  let rest = value;
  for (let step = 0; step < count; step++) rest = (rest << 1) ^ ((rest >> (count - 1)) * generator);
  return rest;
}

/** Writes the bits in columns of two from the right, up and down in turns, past what is reserved. */
function placeData(modules: Modules, reserved: Modules, words: number[]): void {
  const side = modules.length;
  const bits = words.map((word) => bitsOf(word, 8)).join("");
  let next = 0;
  for (let right = side - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < side; step++) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? side - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (reserved[y][x] || next >= bits.length) continue;
        modules[y][x] = bits[next++] === "1";
      }
    }
  }
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How hard a code is to read: long runs, blocks of one colour, shapes like a finder's and an uneven share of dark. */
function penalty(modules: Modules): number {
  const side = modules.length;
  const lines = [...modules, ...modules.map((_, x) => modules.map((row) => row[x]))].map((line) => line.map((dark) => (dark ? "1" : "0")).join(""));
  let total = 0;
  for (const line of lines) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) total += run.length - 2;
    total += 40 * [...line.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  for (let y = 1; y < side; y++) {
    for (let x = 1; x < side; x++) if (modules[y][x] === modules[y - 1][x] && modules[y][x] === modules[y][x - 1] && modules[y][x] === modules[y - 1][x - 1]) total += 3;
  }
  const dark = modules.flat().filter(Boolean).length;
  return total + 10 * Math.floor(Math.abs((dark * 20) / side ** 2 - 10));
}
