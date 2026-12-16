# Fastest Top-10 Word Frequency Sprint in Node

Entry for the make.fun bounty
`u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636`
($2 prize pool, free entry).

`main.ts` (Node.js 22, standard library only) reads the single
`/input/<id>.in` file — lowercase ASCII words separated by whitespace —
and writes the ten most frequent words to `/output/<id>.out`, one per
line as `<word> <count>`, sorted by count descending and then by word
in ascending byte order. With fewer than ten distinct words, all of
them are written.

## Approach

- One pass over the raw input bytes; no string is allocated per word
  occurrence.
- Each word is hashed with FNV-1a while scanning and counted in a
  custom open-addressing hash table held in typed arrays (start
  offset, length, count, hash, and the first four bytes packed into
  one integer for fast short-word comparison). The table doubles
  whenever its load factor would pass 0.7.
- A hash hit is always confirmed by comparing the actual word bytes
  (native `Buffer` comparison for words over 32 bytes), so colliding
  hashes never merge distinct words, and words of any length —
  including ones sharing a several-thousand-letter prefix — count
  correctly.
- The top ten are selected in a single pass over the distinct entries
  with a bounded insertion list; most words are rejected by one count
  comparison against the current tenth place, so the vocabulary is
  never fully sorted.

Optional `argv[2]`/`argv[3]` arguments override the input and output
paths for local testing; grading runs with no arguments.
