# Fastest Bulk IBAN Checksum Validator in Node

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![rank](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/theyschool/iban-validator-sprint/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)
[![reward](https://make.fun/badge/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9/theyschool/iban-validator-sprint/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-bulk-iban-checksum-validator-in-689658c9)

Validates one candidate IBAN per line: spaces stripped, upper-cased, then
`CC VALID` / `CC INVALID` (or `XX INVALID` when the first two characters
are not both ASCII letters). Valid means 15–34 characters,
`/^[A-Z]{2}\d{2}[A-Z0-9]+$/`, and the rearranged number (first four
characters moved to the end, A–Z = 10–35) is 1 mod 97.

Reads the single file in `$MAKEFUN_INPUT_DIR` (fallback `/input`) and writes
the matching `.out` in `$MAKEFUN_OUTPUT_DIR` (fallback `/output`). Run by
hand with no input directory, it reads stdin and writes stdout:

```
$ printf 'GB82 WEST 1234 5698 7654 32\nDE89 3704 0044 0532 0130 01\n12345\n' | node main.ts
GB VALID
DE INVALID
XX INVALID
```

## Approach

`main.ts` is a one-line shim importing `main.mjs`, so the timed run does not
pay TypeScript type-stripping over the whole program (measured locally at
roughly 45 ms of startup on this machine; the shim keeps only the one line).
`package.json` declares `"type": "module"` so Node does not reparse the
entrypoint to detect its module syntax.

The validator itself is a single pass over the input `Buffer`:

- A 256-entry table classifies every byte: digit (0–9), letter (64 + value
  10–35, both cases), LF, space, or anything else. No regex, no per-line
  strings, no `BigInt`.
- The first four non-space characters are checked as country code + check
  digits and kept as `head`, their 6-digit value pre-reduced mod 97. The
  body accumulates `m` as an integer, reduced mod 97 only when it passes
  9e13 — entering any step `m <= 9e13`, so `m * 100 + 99 < 2^53` and every
  step, including the `% 97`, is exact in a double. Digit pairs fold into
  one multiply, and the body loop tests the sentinel table values
  (space/LF/bad, the only values above 99) first so the letter/digit path
  is one fallthrough block. The rearranged number is body-then-head and
  `10^6 mod 97` is 27, so a line is valid iff
  `((m % 97) * 27 + head) % 97 === 1`.
- The moment a line's answer is decided — fewer than two leading letters, a
  non-digit check digit, a punctuation/non-ASCII byte, a 35th character —
  the rest of the line is skipped with a plain byte scan (measurably faster
  than `Buffer.indexOf` here) and the answer is written as raw bytes into a
  preallocated output buffer, written out in one `writeFileSync`.

## Benchmarks

Local machine (shared, throttled CPU; Node 24 — the grader runs Node 22, so
treat these as relative, not absolute). Whole-process wall time, minimum of
15 interleaved runs, Node startup included:

| input | lines | `node main.ts` | `node main.mjs` | do-nothing |
|---|---|---|---|---|
| public practice example | ~95,000 | 167 ms | 121 ms | 79 ms |
| synthetic mixed (valid / one-error / junk / letter-heavy) | 200,000 | 188 ms | 139 ms | — |

Optimization rounds, each measured interleaved against the previous version
on ~100k-line mixes (mixed, space-layout-heavy, letter-heavy, XX-heavy,
long-line, mostly-valid) and 8× concatenations of them: a straightforward
byte loop reducing mod 97 per character with string output (~207 ms on the
practice example) → table-driven single pass with deferred reduction,
early line-skip and buffered byte output (~182 ms as a full `main.ts`) →
manual skip scan instead of `Buffer.indexOf`, digit/letter branch and
digit-pair folding, and the `main.ts` → `main.mjs` shim (167 ms). Variants
that measured slower and were dropped: branchless multi-table body,
generic pair processing, packed single-table body, inlined emit blocks,
compact-head fast path, and removing the length check from the body loop
(catastrophic on long lines). A later round (sentinel-first body branch,
head pre-reduced mod 97 with the `* 27` combine) measured neutral to
slightly faster interleaved on the same mixes and was kept for the simpler
final combine; four-digit folding, 32-bit output writes, a larger
preallocated output buffer and hoisted table locals measured no better and
were dropped.

## Correctness

Checked against the three public examples (brief, edges, ~95k-line
practice) byte-for-byte, plus hand cases (known-valid GB/DE/FR IBANs,
mutations, lowercase, spaces anywhere, empty/space-only lines, non-ASCII
letters, punctuation, 14/35/100-character lines) and randomized fuzzing
against a slow `BigInt` reference implementation written straight from the
brief: 20,000 mixed lines and seven 100k–200k-line synthetic mixes
resembling the described test kinds, all matching.
