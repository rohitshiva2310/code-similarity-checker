/**
 * lib/similarity.ts — the similarity engine (Stage 3)
 *
 * Pure TypeScript: no database, no React, no Next.js imports.
 * Pipeline:  source text → tokens (with original offsets) → k-gram hashes
 *            (Rabin-Karp rolling hash) → winnowing → fingerprints
 *            fingerprints of A + B → scores + matched highlight spans
 *
 * IMPORTANT: all offsets are JavaScript string indices into the EXACT string
 * you pass in. Store that same string in the DB (Submission.rawContent), so
 * the diff viewer can do rawContent.slice(start, end) and get the right text.
 */

// ───────────────────────────── Types ─────────────────────────────

export type Mode = "CODE" | "PROSE";
export type Language = "C" | "CPP" | "JAVA" | "PYTHON" | "JAVASCRIPT" | "TEXT";

/** One normalized token, plus where it came from in the original text. */
export interface Token {
  text: string; // normalized form, e.g. "V", "N", "S", "for", "+="
  start: number; // inclusive offset in the original text
  end: number; // exclusive offset in the original text
}

/** One selected fingerprint (this is what goes into the Fingerprint table). */
export interface Fingerprint {
  hash: bigint; // fits in a signed 64-bit Postgres BIGINT (always < 2^61)
  startOffset: number;
  endOffset: number;
}

export interface MatchedSpan {
  aStart: number;
  aEnd: number;
  bStart: number;
  bEnd: number;
}

export interface Comparison {
  jaccard: number; // |A∩B| / |A∪B|
  scoreA: number; // share of A's fingerprints that also appear in B
  scoreB: number; // share of B's fingerprints that also appear in A
  maxScore: number; // max(scoreA, scoreB) — used for ranking + colors
  matchedCount: number; // number of distinct shared hashes
  matchedSpans: MatchedSpan[]; // aligned highlight blocks, sorted by aStart
}

export interface FingerprintOptions {
  mode: Mode;
  language: Language;
  k: number; // k-gram size (tokens in CODE mode, characters in PROSE mode)
  w: number; // winnowing window size
}

/** Defaults chosen in Stage 3 ("balanced"). */
export const DEFAULT_PARAMS: Record<Mode, { k: number; w: number }> = {
  CODE: { k: 10, w: 5 },
  PROSE: { k: 20, w: 10 },
};

// ──────────────────────── Language detection ────────────────────────

export function detectLanguage(filename: string): Language {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  switch (ext) {
    case "c":
      return "C";
    case "cpp":
    case "cc":
    case "cxx":
    case "hpp":
    case "hh":
    case "h":
      return "CPP";
    case "java":
      return "JAVA";
    case "py":
      return "PYTHON";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
    case "ts":
    case "tsx":
      return "JAVASCRIPT";
    default:
      return "TEXT";
  }
}

// ──────────────────────────── Keywords ────────────────────────────
// Keywords are kept as-is (they carry the program's structure);
// every other identifier becomes "V".

const C_KEYWORDS = [
  "auto", "break", "case", "char", "const", "continue", "default", "do",
  "double", "else", "enum", "extern", "float", "for", "goto", "if", "inline",
  "int", "long", "register", "restrict", "return", "short", "signed",
  "sizeof", "static", "struct", "switch", "typedef", "union", "unsigned",
  "void", "volatile", "while", "bool", "true", "false", "NULL",
];

const CPP_EXTRA = [
  "alignas", "alignof", "asm", "catch", "class", "constexpr", "const_cast",
  "decltype", "delete", "dynamic_cast", "explicit", "export", "friend",
  "mutable", "namespace", "new", "noexcept", "nullptr", "operator",
  "private", "protected", "public", "reinterpret_cast", "static_assert",
  "static_cast", "template", "this", "throw", "try", "typeid", "typename",
  "using", "virtual", "wchar_t", "override", "final",
];

const JAVA_KEYWORDS = [
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char",
  "class", "const", "continue", "default", "do", "double", "else", "enum",
  "extends", "final", "finally", "float", "for", "goto", "if", "implements",
  "import", "instanceof", "int", "interface", "long", "native", "new",
  "package", "private", "protected", "public", "return", "short", "static",
  "strictfp", "super", "switch", "synchronized", "this", "throw", "throws",
  "transient", "try", "void", "volatile", "while", "var", "record", "true",
  "false", "null",
];

const PYTHON_KEYWORDS = [
  "False", "None", "True", "and", "as", "assert", "async", "await", "break",
  "class", "continue", "def", "del", "elif", "else", "except", "finally",
  "for", "from", "global", "if", "import", "in", "is", "lambda", "nonlocal",
  "not", "or", "pass", "raise", "return", "try", "while", "with", "yield",
];

const JS_KEYWORDS = [
  "break", "case", "catch", "class", "const", "continue", "debugger",
  "default", "delete", "do", "else", "export", "extends", "finally", "for",
  "function", "if", "import", "in", "instanceof", "let", "new", "return",
  "super", "switch", "this", "throw", "try", "typeof", "var", "void",
  "while", "with", "yield", "async", "await", "of", "true", "false", "null",
  "undefined",
];

const KEYWORDS: Record<Language, Set<string>> = {
  C: new Set(C_KEYWORDS),
  CPP: new Set([...C_KEYWORDS, ...CPP_EXTRA]),
  JAVA: new Set(JAVA_KEYWORDS),
  PYTHON: new Set(PYTHON_KEYWORDS),
  JAVASCRIPT: new Set(JS_KEYWORDS),
  TEXT: new Set(),
};

// Multi-character operators, longest first so we always match greedily.
const OPERATORS = [
  ">>>=", "===", "!==", "<<=", ">>=", ">>>", "**=", "//=", "...", "->*",
  "<=>", "->", "++", "--", "<<", ">>", "<=", ">=", "==", "!=", "&&", "||",
  "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "::", "**", "=>", ":=",
  "??", "?.",
];

const PY_STRING_PREFIXES = new Set(["r", "u", "f", "b", "rb", "br", "fr", "rf"]);

// ─────────────────────────── Tokenizers ───────────────────────────

export function tokenize(source: string, mode: Mode, language: Language): Token[] {
  return mode === "PROSE" ? tokenizeProse(source) : tokenizeCode(source, language);
}

/**
 * PROSE mode: every letter/digit is one token (lower-cased).
 * Spaces, punctuation and line breaks are ignored, so re-wrapping lines or
 * changing punctuation/capitalisation doesn't hide copying.
 */
function tokenizeProse(source: string): Token[] {
  const tokens: Token[] = [];
  const isWordChar = /[\p{L}\p{N}]/u;
  let i = 0;
  for (const ch of source) {
    // `for...of` walks real characters (emoji etc. can be 2 string units)
    if (isWordChar.test(ch)) {
      tokens.push({ text: ch.toLowerCase(), start: i, end: i + ch.length });
    }
    i += ch.length;
  }
  return tokens;
}

const isIdentStart = (c: string) => /[A-Za-z_$]/.test(c);
const isIdentChar = (c: string) => /[A-Za-z0-9_$]/.test(c);
const isDigit = (c: string) => c >= "0" && c <= "9";

/**
 * CODE mode: a small hand-written scanner.
 *  - removes comments and whitespace
 *  - removes #include / import / package lines (pure boilerplate)
 *  - identifiers → "V", numbers → "N", strings/chars → "S"
 *  - keeps keywords and operators as they are
 * For Language "TEXT" (e.g. a .txt in a code workspace) words are kept as-is.
 */
function tokenizeCode(src: string, language: Language): Token[] {
  const tokens: Token[] = [];
  const keywords = KEYWORDS[language];
  const normalizeNames = language !== "TEXT";
  const cStyleComments = language !== "PYTHON" && language !== "TEXT";
  const n = src.length;
  let i = 0;
  let atLineStart = true; // only whitespace seen since the last newline

  const skipToLineEnd = () => {
    while (i < n && src[i] !== "\n") {
      // C/C++ macros can continue onto the next line with a backslash
      if (src[i] === "\\" && src[i + 1] === "\n") i += 2;
      else i++;
    }
  };

  // Reads a quoted string starting at src[i]. Returns the end offset.
  const readString = (allowMultiline: boolean): number => {
    const quote = src[i];
    // Python triple-quoted strings (also used for docstrings)
    if (language === "PYTHON" && src.startsWith(quote.repeat(3), i)) {
      const close = src.indexOf(quote.repeat(3), i + 3);
      return close === -1 ? n : close + 3;
    }
    let j = i + 1;
    while (j < n) {
      const c = src[j];
      if (c === "\\") {
        j += 2;
        continue;
      }
      if (c === quote) return j + 1;
      if (c === "\n" && !allowMultiline) return j; // unterminated: stop at line end
      j++;
    }
    return n;
  };

  while (i < n) {
    const c = src[i];

    // 1. whitespace
    if (c === "\n") {
      atLineStart = true;
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r" || c === "\f" || c === "\v") {
      i++;
      continue;
    }

    // 2. comments
    if (cStyleComments && c === "/" && src[i + 1] === "/") {
      skipToLineEnd();
      continue;
    }
    if (cStyleComments && c === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2);
      i = close === -1 ? n : close + 2;
      continue;
    }
    if (language === "PYTHON" && c === "#") {
      skipToLineEnd();
      continue;
    }

    // 3. boilerplate lines: #include/#define, import/package
    if ((language === "C" || language === "CPP") && c === "#" && atLineStart) {
      skipToLineEnd();
      continue;
    }
    if (atLineStart && isIdentStart(c)) {
      let j = i;
      while (j < n && isIdentChar(src[j])) j++;
      const word = src.slice(i, j);
      if (language === "PYTHON" && (word === "import" || word === "from")) {
        skipToLineEnd();
        continue;
      }
      if (language === "JAVA" && (word === "import" || word === "package")) {
        const semi = src.indexOf(";", j);
        i = semi === -1 ? n : semi + 1;
        continue;
      }
      if (language === "JAVASCRIPT" && word === "import" && /[\s{*"']/.test(src[j] ?? "")) {
        // skip to end of line, but keep going while inside { ... }
        let depth = 0;
        while (i < n && !(src[i] === "\n" && depth === 0)) {
          if (src[i] === "{") depth++;
          else if (src[i] === "}") depth = Math.max(0, depth - 1);
          i++;
        }
        continue;
      }
    }
    atLineStart = false;

    // 4. strings / char literals
    if (c === '"' || c === "'" || (c === "`" && language === "JAVASCRIPT")) {
      const end = readString(c === "`");
      tokens.push({ text: "S", start: i, end });
      i = end;
      continue;
    }

    // 5. numbers (123, 0xFF, 3.14, 1e-9, .5, 1'000'000 in C++)
    if (isDigit(c) || (c === "." && isDigit(src[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < n) {
        const d = src[j];
        if (/[0-9A-Za-z_.]/.test(d)) j++;
        else if ((d === "+" || d === "-") && /[eEpP]/.test(src[j - 1]) && !/^0[xX]/.test(src.slice(i, j))) j++;
        else if (d === "'" && language === "CPP" && isDigit(src[j + 1] ?? "")) j++;
        else break;
      }
      tokens.push({ text: normalizeNames ? "N" : src.slice(i, j), start: i, end: j });
      i = j;
      continue;
    }

    // 6. identifiers and keywords
    if (isIdentStart(c)) {
      let j = i;
      while (j < n && isIdentChar(src[j])) j++;
      const word = src.slice(i, j);
      // Python string prefixes like f"..." or rb'...'
      if (language === "PYTHON" && PY_STRING_PREFIXES.has(word.toLowerCase()) && (src[j] === '"' || src[j] === "'")) {
        const start = i;
        i = j;
        const end = readString(false);
        tokens.push({ text: "S", start, end });
        i = end;
        continue;
      }
      let text = word;
      if (normalizeNames) text = keywords.has(word) ? word : "V";
      tokens.push({ text, start: i, end: j });
      i = j;
      continue;
    }

    // 7. operators and punctuation
    const op = OPERATORS.find((o) => src.startsWith(o, i));
    const len = op ? op.length : 1;
    tokens.push({ text: src.slice(i, i + len), start: i, end: i + len });
    i += len;
  }
  return tokens;
}

// ─────────────────────── Rabin-Karp k-gram hashing ───────────────────────

// Hashes are computed modulo the Mersenne prime 2^61 − 1, so every hash is
// < 2^61 and always fits in Postgres BIGINT (signed 64-bit).
// (BigInt(...) instead of 123n literals because Next.js's default tsconfig
//  targets ES2017, where `n` literals are a compile error.)
const MOD = BigInt("2305843009213693951"); // 2^61 − 1
const BASE = BigInt("1000000007");

/** 32-bit FNV-1a hash of a token's text → a number per token. */
function tokenValue(text: string): bigint {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return BigInt(h >>> 0) + BigInt(1); // +1 so no token is worth 0
}

export interface KGram {
  hash: bigint;
  start: number; // offset where the k-gram's first token starts
  end: number; // offset where its last token ends
}

/**
 * Rolling hash over every window of k consecutive tokens:
 *   H = t[0]·B^(k-1) + t[1]·B^(k-2) + … + t[k-1]   (mod M)
 * Sliding one step = drop the oldest token, multiply by B, add the new one.
 * If there are fewer than k tokens, the whole (short) text is one k-gram.
 */
export function hashKGrams(tokens: Token[], k: number): KGram[] {
  if (tokens.length === 0) return [];
  const size = Math.min(k, tokens.length);
  const cache = new Map<string, bigint>();
  const val = (t: Token) => {
    let v = cache.get(t.text);
    if (v === undefined) {
      v = tokenValue(t.text);
      cache.set(t.text, v);
    }
    return v;
  };

  // BASE^(size-1) mod M — the weight of the token that falls out of the window
  let highPow = BigInt(1);
  for (let i = 0; i < size - 1; i++) highPow = (highPow * BASE) % MOD;

  let h = BigInt(0);
  for (let i = 0; i < size; i++) h = (h * BASE + val(tokens[i])) % MOD;

  const grams: KGram[] = [{ hash: h, start: tokens[0].start, end: tokens[size - 1].end }];
  for (let i = size; i < tokens.length; i++) {
    const outgoing = (val(tokens[i - size]) * highPow) % MOD;
    h = (h - outgoing + MOD) % MOD;
    h = (h * BASE + val(tokens[i])) % MOD;
    grams.push({ hash: h, start: tokens[i - size + 1].start, end: tokens[i].end });
  }
  return grams;
}

// ──────────────────────────── Winnowing ────────────────────────────

/**
 * Robust winnowing (Schleimer, Wilkerson & Aiken, 2003).
 * Slide a window of w k-gram hashes; in each window pick the MINIMUM hash
 * (the RIGHTMOST one on ties). Record it only if it's a different position
 * than the last pick. Guarantee: any shared run of ≥ (w + k − 1) tokens
 * produces at least one shared fingerprint.
 */
export function winnow(grams: KGram[], w: number): Fingerprint[] {
  if (grams.length === 0) return [];
  const size = Math.max(1, Math.min(w, grams.length));
  const out: Fingerprint[] = [];
  let lastPicked = -1;
  for (let start = 0; start + size <= grams.length; start++) {
    let minIdx = start;
    for (let j = start + 1; j < start + size; j++) {
      if (grams[j].hash <= grams[minIdx].hash) minIdx = j; // <= → rightmost on ties
    }
    if (minIdx !== lastPicked) {
      const g = grams[minIdx];
      out.push({ hash: g.hash, startOffset: g.start, endOffset: g.end });
      lastPicked = minIdx;
    }
  }
  return out;
}

/** The whole pipeline for one document. */
export function fingerprintDocument(
  source: string,
  opts: FingerprintOptions,
): { tokenCount: number; fingerprints: Fingerprint[] } {
  const tokens = tokenize(source, opts.mode, opts.language);
  const fingerprints = winnow(hashKGrams(tokens, opts.k), opts.w);
  return { tokenCount: tokens.length, fingerprints };
}

// ───────────────────────── Comparison & highlights ─────────────────────────

/** Max position pairs we create for one hash that repeats many times. */
const MAX_PAIRS_PER_HASH = 16;

/**
 * Compare two documents' fingerprints.
 * `excludeHashes` = hashes from the starter-code template (ignored entirely).
 */
export function compareFingerprints(
  a: Fingerprint[],
  b: Fingerprint[],
  excludeHashes: Set<bigint> = new Set(),
): Comparison {
  const groupByHash = (fps: Fingerprint[]) => {
    const m = new Map<bigint, Fingerprint[]>();
    for (const fp of fps) {
      if (excludeHashes.has(fp.hash)) continue;
      const list = m.get(fp.hash);
      if (list) list.push(fp);
      else m.set(fp.hash, [fp]);
    }
    return m;
  };
  const mapA = groupByHash(a);
  const mapB = groupByHash(b);

  const pairs: MatchedSpan[] = [];
  let shared = 0;
  for (const [hash, listA] of mapA) {
    const listB = mapB.get(hash);
    if (!listB) continue;
    shared++;
    let made = 0;
    for (const fa of listA) {
      for (const fb of listB) {
        if (made++ >= MAX_PAIRS_PER_HASH) break;
        pairs.push({ aStart: fa.startOffset, aEnd: fa.endOffset, bStart: fb.startOffset, bEnd: fb.endOffset });
      }
    }
  }

  const sizeA = mapA.size;
  const sizeB = mapB.size;
  const union = sizeA + sizeB - shared;
  const ratio = (x: number, y: number) => (y === 0 ? 0 : x / y);
  const scoreA = ratio(shared, sizeA);
  const scoreB = ratio(shared, sizeB);

  return {
    jaccard: ratio(shared, union),
    scoreA,
    scoreB,
    maxScore: Math.max(scoreA, scoreB),
    matchedCount: shared,
    matchedSpans: mergeMatchedSpans(pairs),
  };
}

/**
 * Turn many small overlapping fingerprint matches into a few big aligned
 * blocks: two matches join the same block when they overlap (or touch) in
 * BOTH documents. Each block becomes one colour in the diff viewer.
 */
export function mergeMatchedSpans(pairs: MatchedSpan[]): MatchedSpan[] {
  const sorted = [...pairs].sort((p, q) => p.aStart - q.aStart || p.bStart - q.bStart);
  const blocks: MatchedSpan[] = [];
  for (const p of sorted) {
    // Search recent blocks first — the matching one is almost always near the end
    let target: MatchedSpan | undefined;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const blk = blocks[i];
      if (blk.aEnd < p.aStart) continue; // can't overlap in A
      if (p.bStart <= blk.bEnd && p.bEnd >= blk.bStart) {
        target = blk;
        break;
      }
    }
    if (target) {
      target.aEnd = Math.max(target.aEnd, p.aEnd);
      target.bStart = Math.min(target.bStart, p.bStart);
      target.bEnd = Math.max(target.bEnd, p.bEnd);
    } else {
      blocks.push({ ...p });
    }
  }
  // Drop blocks fully contained (on both sides) inside a bigger block —
  // these come from repeated short patterns and only add noise.
  return blocks.filter(
    (x) =>
      !blocks.some(
        (y) =>
          y !== x &&
          y.aStart <= x.aStart && x.aEnd <= y.aEnd &&
          y.bStart <= x.bStart && x.bEnd <= y.bEnd &&
          (y.aEnd - y.aStart > x.aEnd - x.aStart || y.bEnd - y.bStart > x.bEnd - x.bStart),
      ),
  );
}

/** Merge overlapping [start, end) ranges on ONE side (handy for the viewer). */
export function mergeRanges(ranges: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...ranges].sort((x, y) => x[0] - y[0]);
  const out: Array<[number, number]> = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}
