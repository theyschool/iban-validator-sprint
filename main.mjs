import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

// Bulk IBAN checksum validator, built for least CPU time.
//
// One pass over the input bytes. A 256-entry table classifies each byte:
//   0-9    digit, value is the digit
//   64+v   letter (either case), v = 10..35 as in the IBAN rearrangement
//   253    LF, 254 space, 255 anything else (punctuation, non-ASCII, ...)
//
// The first four non-space characters are checked as CC + check digits and
// kept aside as `head`, their 6-digit value pre-reduced mod 97. The body
// then accumulates m = body-as-integer, reduced mod 97 only when m passes
// 9e13: entering any step m <= 9e13, so m*100+99 < 2^53 and every step
// (and the % 97) is exact in a double. The rearranged number is body
// followed by the 6-digit head and 10^6 mod 97 is 27, so the line is
// valid iff ((m % 97) * 27 + head) % 97 === 1.
//
// As soon as a line's answer is decided (fewer than two leading letters,
// a non-digit check digit, a bad character, a 35th character) the rest of
// the line is skipped with a plain byte scan and the answer written into a
// preallocated output buffer. No regex, no per-line strings, no BigInt.

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const TAB = new Uint8Array(256).fill(255);
for (let b = 48; b <= 57; b++) TAB[b] = b - 48;
for (let b = 65; b <= 90; b++) { TAB[b] = 64 + b - 55; TAB[b + 32] = 64 + b - 55; }
TAB[10] = 253;
TAB[32] = 254;

function run(buf) {
  const len = buf.length;
  let cap = len + (len >> 1) + 65536;
  let out = Buffer.allocUnsafe(cap);
  let o = 0;
  let i = 0;

  function emit(c1, c2, valid) {
    if (o + 11 > cap) { // only when most lines are near-empty
      const bigger = Buffer.allocUnsafe(cap * 2);
      out.copy(bigger, 0, 0, o);
      out = bigger;
      cap *= 2;
    }
    out[o] = c1; out[o + 1] = c2; out[o + 2] = 32;
    if (valid) {
      out[o + 3] = 86; out[o + 4] = 65; out[o + 5] = 76; out[o + 6] = 73; out[o + 7] = 68; out[o + 8] = 10;
      o += 9;
    } else {
      out[o + 3] = 73; out[o + 4] = 78; out[o + 5] = 86; out[o + 6] = 65; out[o + 7] = 76;
      out[o + 8] = 73; out[o + 9] = 68; out[o + 10] = 10;
      o += 11;
    }
  }

  // Invariant: buf ends with LF, so every line scan terminates at one.
  outer: while (i < len) {
    // Country code: two ASCII letters, else XX INVALID.
    let b = buf[i];
    while (b === 32) b = buf[++i];
    let t = TAB[b];
    if (t < 64 || t > 99) { emit(88, 88, false); while (buf[i] !== 10) i++; i++; continue; }
    const c1 = b & 223; // upper-case
    const v1 = t & 63;
    i++;
    b = buf[i];
    while (b === 32) b = buf[++i];
    t = TAB[b];
    if (t < 64 || t > 99) { emit(88, 88, false); while (buf[i] !== 10) i++; i++; continue; }
    const c2 = b & 223;
    const v2 = t & 63;
    i++;
    // Check digits: two ASCII digits, else CC INVALID.
    b = buf[i];
    while (b === 32) b = buf[++i];
    t = TAB[b];
    if (t > 9) { emit(c1, c2, false); while (buf[i] !== 10) i++; i++; continue; }
    const d3 = t;
    i++;
    b = buf[i];
    while (b === 32) b = buf[++i];
    t = TAB[b];
    if (t > 9) { emit(c1, c2, false); while (buf[i] !== 10) i++; i++; continue; }
    // Head kept pre-reduced mod 97; only its residue matters at the end.
    const head = (((v1 * 100 + v2) * 10 + d3) * 10 + t) % 97;
    i++;
    // Body: letters and digits only, 15..34 characters in all.
    let n = 4;
    let m = 0;
    for (;;) {
      t = TAB[buf[i++]];
      // Sentinel bytes (space/LF/bad) are the only table values above 99;
      // testing that first keeps the letter/digit path in one fallthrough
      // block. Measured neutral-to-slightly-faster than testing t < 128
      // first on mixed, letter-heavy and long-line inputs.
      if (t > 99) {
        if (t === 254) continue; // space
        if (t === 253) break; // LF: end of line
        emit(c1, c2, false); while (buf[i] !== 10) i++; i++; continue outer;
      } else {
        if (++n === 35) { emit(c1, c2, false); while (buf[i] !== 10) i++; i++; continue outer; }
        if (t < 10) {
          const t2 = TAB[buf[i]];
          if (t2 < 10) { // two digits in one multiply
            i++;
            if (++n === 35) { emit(c1, c2, false); while (buf[i] !== 10) i++; i++; continue outer; }
            m = m * 100 + t * 10 + t2;
          } else {
            m = m * 10 + t;
          }
          if (m > 9e13) m %= 97;
        } else {
          m = m * 100 + (t & 63);
          if (m > 9e13) m %= 97;
        }
      }
    }
    // Rearranged number is body then the 6-digit head, and 10^6 mod 97
    // is 27, so with head pre-reduced this is the whole checksum test.
    emit(c1, c2, n >= 15 && ((m % 97) * 27 + head) % 97 === 1);
  }
  return out.subarray(0, o);
}

let buf;
let outPath = null;
try {
  const name = readdirSync(inDir)[0];
  buf = readFileSync(inDir + '/' + name);
  outPath = outDir + '/' + (name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out');
} catch {
  buf = readFileSync(0); // run by hand: stdin -> stdout
}
if (buf.length && buf[buf.length - 1] !== 10) buf = Buffer.concat([buf, Buffer.from('\n')]);
const result = buf.length ? run(buf) : Buffer.alloc(0);
if (outPath) writeFileSync(outPath, result);
else process.stdout.write(result);
