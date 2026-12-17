// Top-10 word frequency: single byte scan + open-addressing hash table.
// Input : /input/<id>.in  (lowercase ASCII words, whitespace-separated)
// Output: /output/<id>.out, "<word> <count>" lines, count desc, word asc.
// argv[2] / argv[3] optionally override the input / output paths.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { join, basename, dirname } from "node:path";

let inPath: string | undefined = process.argv[2];
let outPath: string | undefined = process.argv[3];

if (!inPath) {
  const names = readdirSync("/input")
    .filter((name) => name.endsWith(".in"))
    .sort();
  if (names.length === 0) throw new Error("no .in file found in /input");
  inPath = join("/input", names[0]);
  if (!outPath) outPath = join("/output", basename(names[0], ".in") + ".out");
} else if (!outPath) {
  outPath = join("/output", basename(inPath, ".in") + ".out");
}

const buf: Buffer = readFileSync(inPath);
const n = buf.length;

// ---- hash table (typed arrays, linear probing) ---------------------------
// A slot holds the offset/length of the word's first occurrence in `buf`,
// so no string is ever allocated per occurrence.
let cap = 1024;
while (cap < n / 4 && cap < 1 << 20) cap <<= 1;
let mask = cap - 1;
let growAt = (cap * 0.7) | 0;
let distinct = 0;

let offs = new Int32Array(cap);
let lens = new Int32Array(cap);
let counts = new Int32Array(cap);
let hashes = new Uint32Array(cap);
let used = new Uint8Array(cap);

function grow(): void {
  const oldOffs = offs, oldLens = lens, oldCounts = counts;
  const oldHashes = hashes, oldUsed = used, oldCap = cap;
  cap <<= 1;
  mask = cap - 1;
  growAt = (cap * 0.7) | 0;
  offs = new Int32Array(cap);
  lens = new Int32Array(cap);
  counts = new Int32Array(cap);
  hashes = new Uint32Array(cap);
  used = new Uint8Array(cap);
  for (let s = 0; s < oldCap; s++) {
    if (!oldUsed[s]) continue;
    const h = oldHashes[s];
    let idx = (h ^ (h >>> 16)) & mask;
    while (used[idx]) idx = (idx + 1) & mask;
    used[idx] = 1;
    offs[idx] = oldOffs[s];
    lens[idx] = oldLens[s];
    counts[idx] = oldCounts[s];
    hashes[idx] = h;
  }
}

// Byte equality of two ranges of `buf` known to share a length.
function sameBytes(aOff: number, bOff: number, len: number): boolean {
  if (len > 32) return buf.compare(buf, bOff, bOff + len, aOff, aOff + len) === 0;
  for (let k = 0; k < len; k++) {
    if (buf[aOff + k] !== buf[bOff + k]) return false;
  }
  return true;
}

// Ascending byte order: negative if word A sorts before word B.
function compareWords(aOff: number, aLen: number, bOff: number, bLen: number): number {
  const shared = aLen < bLen ? aLen : bLen;
  if (shared > 32) {
    const r = buf.compare(buf, bOff, bOff + bLen, aOff, aOff + aLen);
    if (r !== 0) return r;
    return aLen - bLen;
  }
  for (let k = 0; k < shared; k++) {
    const d = buf[aOff + k] - buf[bOff + k];
    if (d !== 0) return d;
  }
  return aLen - bLen;
}

// ---- scan + count ---------------------------------------------------------
let i = 0;
while (i < n) {
  while (i < n && buf[i] <= 32) i++; // skip whitespace
  if (i >= n) break;
  const start = i;
  let hash = 2166136261; // FNV-1a 32-bit offset basis
  while (i < n) {
    const byte = buf[i];
    if (byte <= 32) break;
    hash ^= byte;
    hash = Math.imul(hash, 16777619); // FNV prime
    i++;
  }
  const len = i - start;
  const h = hash >>> 0;

  let idx = (h ^ (h >>> 16)) & mask;
  for (;;) {
    if (!used[idx]) {
      if (distinct + 1 > growAt) {
        grow();
        idx = (h ^ (h >>> 16)) & mask;
        while (used[idx]) idx = (idx + 1) & mask;
      }
      used[idx] = 1;
      offs[idx] = start;
      lens[idx] = len;
      counts[idx] = 1;
      hashes[idx] = h;
      distinct++;
      break;
    }
    if (hashes[idx] === h && lens[idx] === len && sameBytes(offs[idx], start, len)) {
      counts[idx]++;
      break;
    }
    idx = (idx + 1) & mask;
  }
}

// ---- bounded top-10 selection ---------------------------------------------
const top = new Int32Array(10);
let topSize = 0;

for (let s = 0; s < cap; s++) {
  if (!used[s]) continue;
  const c = counts[s];
  if (topSize === 10) {
    const last = top[9];
    const lastCount = counts[last];
    if (c < lastCount) continue;
    if (
      c === lastCount &&
      compareWords(offs[s], lens[s], offs[last], lens[last]) >= 0
    ) {
      continue;
    }
  }
  let pos = topSize < 10 ? topSize : 9;
  while (pos > 0) {
    const prev = top[pos - 1];
    const prevCount = counts[prev];
    const better =
      c > prevCount ||
      (c === prevCount &&
        compareWords(offs[s], lens[s], offs[prev], lens[prev]) < 0);
    if (!better) break;
    top[pos] = prev;
    pos--;
  }
  top[pos] = s;
  if (topSize < 10) topSize++;
}

// ---- output ----------------------------------------------------------------
let out = "";
for (let t = 0; t < topSize; t++) {
  const s = top[t];
  out += buf.toString("ascii", offs[s], offs[s] + lens[s]) + " " + counts[s] + "\n";
}
const outDir = dirname(outPath);
if (outDir && outDir !== ".") mkdirSync(outDir, { recursive: true });
writeFileSync(outPath, out);
