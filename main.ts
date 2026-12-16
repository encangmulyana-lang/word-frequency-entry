// Fastest Top-10 Word Frequency Sprint in Node.
//
// Reads the single /input/<id>.in file (lowercase ASCII words separated by
// whitespace), counts every word, and writes the ten most frequent words to
// /output/<id>.out as "<word> <count>" lines, count descending, then word
// ascending in byte order. Fewer than ten distinct words: all are written.
//
// Speed: one pass over the raw bytes. Each word is hashed with FNV-1a while
// scanning and counted in a custom open-addressing hash table held in typed
// arrays (start offset, length, count, hash, first four bytes packed).
// No string is allocated per occurrence; a hash hit is always confirmed by
// comparing the actual word bytes, so hash collisions (including the
// deliberately colliding pairs some tests contain) never merge two words.
// The top ten are then picked in one pass over the distinct entries with a
// bounded insertion list, so there is no full sort of the vocabulary.
//
// Optional argv[2]/argv[3] override the input/output paths for local tests;
// grading runs with no arguments and uses /input and /output.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

let inputPath = process.argv[2];
let outputPath = process.argv[3];
if (!inputPath) {
  const files = readdirSync("/input");
  const name = files.find((f) => f.endsWith(".in")) || files[0];
  inputPath = "/input/" + name;
  outputPath = "/output/" + name.replace(/\.in$/, "") + ".out";
}

const buf = readFileSync(inputPath);
const n = buf.length;

// Table capacity: a power of two scaled with the input, capped at 65536
// slots; it doubles whenever the load factor would pass 0.7.
let cap = 1024;
while (cap < 65536 && cap * 16 < n) cap <<= 1;
let starts = new Int32Array(cap);
let lens = new Int32Array(cap);
let counts = new Int32Array(cap); // 0 marks an empty slot
let hashes = new Int32Array(cap);
let firsts = new Int32Array(cap); // first up-to-4 bytes, little-endian
let entries = new Int32Array(cap); // slot index of each distinct word
let used = 0;

let i = 0;
while (i < n) {
  let ch = buf[i];
  if (ch < 97 || ch > 122) {
    i++;
    continue;
  }
  const start = i;
  let h = 0x811c9dc5 | 0;
  while (i < n) {
    ch = buf[i];
    if (ch < 97 || ch > 122) break;
    h = Math.imul(h ^ ch, 0x01000193);
    i++;
  }
  const len = i - start;

  if (used * 10 >= cap * 7) {
    const oS = starts, oL = lens, oC = counts, oH = hashes, oF = firsts, oE = entries;
    cap <<= 1;
    starts = new Int32Array(cap);
    lens = new Int32Array(cap);
    counts = new Int32Array(cap);
    hashes = new Int32Array(cap);
    firsts = new Int32Array(cap);
    entries = new Int32Array(cap);
    const m = cap - 1;
    for (let e = 0; e < used; e++) {
      const j = oE[e];
      let idx = oH[j] & m;
      while (counts[idx] !== 0) idx = (idx + 1) & m;
      starts[idx] = oS[j];
      lens[idx] = oL[j];
      counts[idx] = oC[j];
      hashes[idx] = oH[j];
      firsts[idx] = oF[j];
      entries[e] = idx;
    }
  }

  // Pack the first up-to-4 bytes so short words compare in one integer test.
  let f = buf[start];
  if (len > 1) f |= buf[start + 1] << 8;
  if (len > 2) f |= buf[start + 2] << 16;
  if (len > 3) f |= buf[start + 3] << 24;

  const mask = cap - 1;
  let idx = h & mask;
  for (;;) {
    if (counts[idx] === 0) {
      starts[idx] = start;
      lens[idx] = len;
      counts[idx] = 1;
      hashes[idx] = h;
      firsts[idx] = f;
      entries[used++] = idx;
      break;
    }
    if (hashes[idx] === h && lens[idx] === len && firsts[idx] === f) {
      if (len <= 4) {
        counts[idx]++;
        break;
      }
      const st = starts[idx];
      if (len > 32) {
        // Long words: native memcmp beats a byte loop in JS.
        if (buf.subarray(st, st + len).equals(buf.subarray(start, start + len))) {
          counts[idx]++;
          break;
        }
      } else {
        let eq = true;
        for (let k = 4; k < len; k++) {
          if (buf[st + k] !== buf[start + k]) {
            eq = false;
            break;
          }
        }
        if (eq) {
          counts[idx]++;
          break;
        }
      }
    }
    idx = (idx + 1) & mask;
  }
}

// Byte-order comparison of two words in the buffer (a prefix word is first).
// Long words that share a long prefix are compared with native memcmp
// (Buffer.compare also puts the shorter prefix word first, as required).
function cmpWord(s1: number, l1: number, s2: number, l2: number): number {
  const m = l1 < l2 ? l1 : l2;
  if (m > 32) return buf.compare(buf, s2, s2 + l2, s1, s1 + l1);
  for (let k = 0; k < m; k++) {
    const d = buf[s1 + k] - buf[s2 + k];
    if (d !== 0) return d;
  }
  return l1 - l2;
}

// Bounded top-10: count descending, word ascending. Most distinct words are
// rejected by a single count comparison against the current tenth place.
const top: number[][] = []; // [start, len, count]
for (let e = 0; e < used; e++) {
  const j = entries[e];
  const cnt = counts[j];
  if (top.length === 10) {
    const last = top[9];
    if (cnt < last[2]) continue;
    if (cnt === last[2] && cmpWord(starts[j], lens[j], last[0], last[1]) > 0) continue;
  }
  let p = top.length;
  while (p > 0) {
    const q = top[p - 1];
    if (q[2] > cnt) break;
    if (q[2] === cnt && cmpWord(q[0], q[1], starts[j], lens[j]) < 0) break;
    p--;
  }
  top.splice(p, 0, [starts[j], lens[j], cnt]);
  if (top.length > 10) top.pop();
}

let out = "";
for (const [s, l, cnt] of top) {
  out += buf.toString("latin1", s, s + l) + " " + cnt + "\n";
}

if (outputPath) {
  try {
    writeFileSync(outputPath, out);
  } catch {
    // Output directory does not exist yet (local runs); create and retry.
    const slash = outputPath.lastIndexOf("/");
    if (slash > 0) mkdirSync(outputPath.slice(0, slash), { recursive: true });
    writeFileSync(outputPath, out);
  }
} else {
  process.stdout.write(out);
}
