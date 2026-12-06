import { describe, expect, it } from "vitest";
import {
  compareFingerprints,
  DEFAULT_PARAMS,
  detectLanguage,
  fingerprintDocument,
  hashKGrams,
  mergeRanges,
  tokenize,
  winnow,
  type FingerprintOptions,
} from "./similarity";

const CPP: FingerprintOptions = { mode: "CODE", language: "CPP", ...DEFAULT_PARAMS.CODE };
const PY: FingerprintOptions = { mode: "CODE", language: "PYTHON", ...DEFAULT_PARAMS.CODE };
const PROSE: FingerprintOptions = { mode: "PROSE", language: "TEXT", ...DEFAULT_PARAMS.PROSE };

const compare = (a: string, b: string, opts: FingerprintOptions, exclude?: Set<bigint>) =>
  compareFingerprints(
    fingerprintDocument(a, opts).fingerprints,
    fingerprintDocument(b, opts).fingerprints,
    exclude,
  );

// ── Sample programs ──
const cppOriginal = `#include <bits/stdc++.h>
using namespace std;

// Binary search for target in a sorted array
int binarySearch(vector<int>& arr, int target) {
    int low = 0, high = arr.size() - 1;
    while (low <= high) {
        int mid = low + (high - low) / 2;
        if (arr[mid] == target) return mid;
        else if (arr[mid] < target) low = mid + 1;
        else high = mid - 1;
    }
    return -1;
}

int main() {
    int n, q;
    cin >> n >> q;
    vector<int> a(n);
    for (int i = 0; i < n; i++) cin >> a[i];
    sort(a.begin(), a.end());
    while (q--) {
        int x; cin >> x;
        cout << binarySearch(a, x) << "\\n";
    }
    return 0;
}`;

// Same program: variables renamed, comments changed, spacing changed
const cppRenamed = `#include <iostream>
#include <vector>
#include <algorithm>
using namespace std;
/* my own work, honest */
int findIt(vector<int>& nums, int key)
{
  int lo = 0, hi = nums.size() - 1;   // bounds
  while (lo <= hi)
  {
    int m = lo + (hi - lo) / 2;
    if (nums[m] == key) return m;
    else if (nums[m] < key) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
}
int main()
{
  int count, queries;
  cin >> count >> queries;
  vector<int> data(count);
  for (int j = 0; j < count; j++) cin >> data[j];
  sort(data.begin(), data.end());
  while (queries--)
  {
    int v; cin >> v;
    cout << findIt(data, v) << "\\n";
  }
  return 0;
}`;

const cppUnrelated = `#include <iostream>
#include <string>
using namespace std;

struct Node { int val; Node* next; };

Node* reverseList(Node* head) {
    Node* prev = nullptr;
    while (head) {
        Node* nxt = head->next;
        head->next = prev;
        prev = head;
        head = nxt;
    }
    return prev;
}

int main() {
    string s;
    getline(cin, s);
    int vowels = 0;
    for (char c : s) {
        switch (tolower(c)) {
            case 'a': case 'e': case 'i': case 'o': case 'u': vowels++; break;
            default: break;
        }
    }
    printf("%d vowels\\n", vowels);
    return 0;
}`;

const pyOriginal = `import sys
from collections import defaultdict

def word_frequencies(text):
    """Count how often each word appears."""
    counts = defaultdict(int)
    for word in text.lower().split():
        word = word.strip(".,!?")
        if word:
            counts[word] += 1
    return sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))

if __name__ == "__main__":
    data = sys.stdin.read()
    for w, c in word_frequencies(data)[:10]:
        print(f"{w}: {c}")
`;

const pyRenamed = `import sys
from collections import defaultdict

# totally different program
def freq(s):
    '''returns frequencies'''
    table = defaultdict(int)
    for token in s.lower().split():
        token = token.strip(";:?!")
        if token:
            table[token] += 1
    return sorted(table.items(), key=lambda p: (-p[1], p[0]))

if __name__ == "__main__":
    inp = sys.stdin.read()
    for a, b in freq(inp)[:20]:
        print(f"{a} -> {b}")
`;

describe("tokenizer", () => {
  it("strips C++ comments and #include lines, normalizes names, keeps keywords", () => {
    const toks = tokenize("#include <x>\nint total = count + 1; // hi\n/* block */ return total;", "CODE", "CPP");
    expect(toks.map((t) => t.text).join(" ")).toBe("int V = V + N ; return V ;");
  });

  it("strips Python comments/imports, treats strings & docstrings as S", () => {
    const toks = tokenize('import os\n# c\ndef f(x):\n    """doc"""\n    return x * 2 + len(f"a{x}")', "CODE", "PYTHON");
    expect(toks.map((t) => t.text).join(" ")).toBe("def V ( V ) : S return V * N + V ( S )");
  });

  it("every token's offsets point back at the original text", () => {
    const src = cppOriginal;
    for (const t of tokenize(src, "CODE", "CPP")) {
      const original = src.slice(t.start, t.end);
      if (t.text === "V") expect(original).toMatch(/^[A-Za-z_$][\w$]*$/);
      else if (t.text === "N") expect(original).toMatch(/^[0-9.]/);
      else if (t.text === "S") expect(original).toMatch(/^["']/);
      else expect(original).toBe(t.text);
    }
  });

  it("prose mode ignores case, spaces and punctuation", () => {
    const a = tokenize("Hello, World!", "PROSE", "TEXT").map((t) => t.text).join("");
    const b = tokenize("hello   world", "PROSE", "TEXT").map((t) => t.text).join("");
    expect(a).toBe("helloworld");
    expect(b).toBe(a);
  });
});

describe("hashing + winnowing", () => {
  it("hashes always fit in a signed 64-bit Postgres BIGINT", () => {
    const { fingerprints } = fingerprintDocument(cppOriginal, CPP);
    expect(fingerprints.length).toBeGreaterThan(0);
    for (const fp of fingerprints) {
      expect(fp.hash >= BigInt(0)).toBe(true);
      expect(fp.hash < BigInt("9223372036854775807")).toBe(true);
    }
  });

  it("rolling hash equals hashing each k-gram from scratch", () => {
    const toks = tokenize(cppOriginal, "CODE", "CPP");
    const rolling = hashKGrams(toks, 10);
    for (let i = 0; i < rolling.length; i += 7) {
      expect(hashKGrams(toks.slice(i, i + 10), 10)[0].hash).toBe(rolling[i].hash);
    }
  });

  it("winnowing guarantee: any shared run of ≥ k+w−1 tokens is detected", () => {
    const { k, w } = DEFAULT_PARAMS.CODE;
    const shared = Array.from({ length: k + w - 1 }, (_, i) => `x${i % 3} = x${(i + 1) % 3} * ${i};`).join(" ");
    const noiseA = "if (a > b) { c = d; } ".repeat(5);
    const noiseB = "while (p) { q--; r += s; } ".repeat(5);
    const res = compare(noiseA + shared + noiseA, noiseB + shared + noiseB, CPP);
    expect(res.matchedCount).toBeGreaterThan(0);
  });

  it("keeps far fewer fingerprints than k-grams", () => {
    const toks = tokenize(cppOriginal, "CODE", "CPP");
    const grams = hashKGrams(toks, 10);
    const fps = winnow(grams, 5);
    expect(fps.length).toBeLessThan(grams.length * 0.6);
  });
});

describe("similarity scores", () => {
  it("C++: renamed copy scores high", () => {
    const res = compare(cppOriginal, cppRenamed, CPP);
    expect(res.maxScore).toBeGreaterThan(0.9);
  });

  it("C++: unrelated programs score low", () => {
    const res = compare(cppOriginal, cppUnrelated, CPP);
    expect(res.maxScore).toBeLessThan(0.2);
  });

  it("Python: renamed copy scores high", () => {
    const res = compare(pyOriginal, pyRenamed, PY);
    expect(res.maxScore).toBeGreaterThan(0.9);
  });

  it("small file copied into a big file: per-file score catches it, Jaccard doesn't", () => {
    const fn = cppOriginal.slice(cppOriginal.indexOf("int binarySearch"), cppOriginal.indexOf("int main"));
    const big = cppUnrelated + "\n" + fn;
    const res = compare(fn, big, CPP);
    expect(res.scoreA).toBeGreaterThan(0.9); // nearly all of the small file is in the big one
    expect(res.jaccard).toBeLessThan(0.6);
  });

  it("prose: same text with different formatting matches", () => {
    const a = "The quick brown fox jumps over the lazy dog. It was a sunny afternoon in the park, and everyone was happy.";
    const b = "the QUICK brown fox -- jumps over the lazy dog!!\nIt was a sunny afternoon in the park; and everyone was happy";
    expect(compare(a, b, PROSE).maxScore).toBeGreaterThan(0.95);
  });

  it("template hashes are excluded from the score", () => {
    const template = cppOriginal.slice(cppOriginal.indexOf("int main"));
    const excluded = new Set(fingerprintDocument(template, CPP).fingerprints.map((f) => f.hash));
    const withTemplate = compare(cppOriginal, cppRenamed, CPP);
    const withoutTemplate = compare(cppOriginal, cppRenamed, CPP, excluded);
    expect(withoutTemplate.matchedCount).toBeLessThan(withTemplate.matchedCount);
    expect(withoutTemplate.maxScore).toBeGreaterThan(0.8); // binarySearch is still copied
  });

  it("empty input gives zeros, never NaN", () => {
    const res = compare("", "", CPP);
    expect(res).toMatchObject({ jaccard: 0, scoreA: 0, scoreB: 0, maxScore: 0, matchedCount: 0 });
    expect(res.matchedSpans).toEqual([]);
  });
});

describe("highlight spans", () => {
  it("spans point at equivalent code in both files", () => {
    const res = compare(cppOriginal, cppRenamed, CPP);
    expect(res.matchedSpans.length).toBeGreaterThan(0);
    expect(res.matchedSpans.length).toBeLessThan(6); // a few big blocks, not hundreds
    for (const s of res.matchedSpans) {
      const normA = tokenize(cppOriginal.slice(s.aStart, s.aEnd), "CODE", "CPP").map((t) => t.text);
      const normB = tokenize(cppRenamed.slice(s.bStart, s.bEnd), "CODE", "CPP").map((t) => t.text);
      expect(normA).toEqual(normB);
    }
  });

  it("covers most of the copied file", () => {
    const res = compare(cppOriginal, cppRenamed, CPP);
    const covered = mergeRanges(res.matchedSpans.map((s) => [s.aStart, s.aEnd]))
      .reduce((sum, [s, e]) => sum + (e - s), 0);
    const codeStart = cppOriginal.indexOf("int binarySearch");
    expect(covered / (cppOriginal.length - codeStart)).toBeGreaterThan(0.8);
  });

  it("mergeRanges merges overlaps", () => {
    expect(mergeRanges([[5, 9], [0, 3], [2, 6], [12, 14]])).toEqual([[0, 9], [12, 14]]);
  });
});

describe("detectLanguage", () => {
  it("maps extensions", () => {
    expect(detectLanguage("a.CPP")).toBe("CPP");
    expect(detectLanguage("main.py")).toBe("PYTHON");
    expect(detectLanguage("Main.java")).toBe("JAVA");
    expect(detectLanguage("x.c")).toBe("C");
    expect(detectLanguage("app.ts")).toBe("JAVASCRIPT");
    expect(detectLanguage("essay.txt")).toBe("TEXT");
    expect(detectLanguage("README")).toBe("TEXT");
  });
});
