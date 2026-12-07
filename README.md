# Similarity Checker

A full-stack web app that finds copied code and text. Create a workspace, upload or paste submissions, and get a ranked list of the most similar pairs, plus a side-by-side viewer that highlights every matching block.

It uses the **winnowing** algorithm (Schleimer, Wilkerson & Aiken, SIGMOD 2003), the same idea behind Stanford's MOSS, with fingerprints stored in an **indexed PostgreSQL table** so a new upload is only compared with submissions that actually share fingerprints instead of with every file (no O(N²) brute force).

**Live demo:** https://code-similarity-checker.vercel.app

## Features

- **Code mode** for C, C++, Java, Python and JavaScript/TypeScript. Renaming variables, changing numbers or strings, editing comments and reformatting do not hide copying.
- **Prose mode** for essays and reports. Case, spacing, punctuation and line breaks are ignored.
- **Batch upload:** up to 50 files plus pasted text in one go. Files in the same batch are compared with each other.
- **Starter-code exclusion:** mark a template file and its fingerprints are ignored when scoring, so shared boilerplate doesn't cause false positives.
- **Two kinds of score:** Jaccard similarity, plus "% of A found in B" and "% of B found in A". The second catches a small file pasted into a large one, which Jaccard alone underrates.
- **Ranked leaderboard:** red ≥ 70%, amber 40–69%, green < 40%.
- **Similarity heatmap:** an N × N matrix of every pair. "Group similar" ordering puts files that copied from each other side by side, so a cheating ring shows up as one red block; an A–Z order is also available.
- **Exports:** download all pairs as a CSV (opens in Excel / Google Sheets, with a link to each comparison), and save any comparison as a PDF with its colored highlights.
- **Side-by-side diff viewer:** one color per matching block on both sides; click a block to jump to its match.
- **No accounts:** each workspace is an unguessable UUID link, and your browser remembers your own workspaces. Light and dark mode follow your system setting.

## Architecture

```mermaid
flowchart LR
    U[Browser<br/>Next.js pages + Tailwind] -->|upload / paste| API[Next.js API routes<br/>on Vercel, region sin1]
    API --> ENG[lib/similarity.ts<br/>normalize → k-grams → winnow]
    ENG --> API
    API -->|Prisma 7 + pg adapter| DB[(Neon PostgreSQL<br/>Singapore)]
    DB -->|indexed hash lookup<br/>candidate submissions| API
    API -->|scores + matched spans| U
```

### What happens on upload

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as POST /api/workspaces/:id/submissions
    participant E as Similarity engine
    participant D as PostgreSQL
    B->>A: files + pasted text (multipart)
    loop each file
        A->>E: fingerprintDocument(text)
        E-->>A: fingerprints [hash, start, end]
        A->>D: insert Submission + Fingerprints (one transaction)
        A->>D: which other submissions share any of these hashes?<br/>(index on workspaceId, hash, submissionId)
        D-->>A: candidate submissions only
        A->>E: compareFingerprints(new, candidate, templateHashes)
        A->>D: insert MatchReport (scores + matched spans)
    end
    A-->>B: created / failed per file
```

## How the algorithm works

1. **Normalize / tokenize.** In code mode a hand-written scanner removes comments, whitespace and `#include`/`import` lines, and turns every identifier into `V`, number into `N` and string into `S`, keeping keywords and operators. `int total = count + 1;` becomes `int V = V + N ;`. In prose mode, every letter or digit is a lower-cased token. **Every token keeps its offsets in the original text**, which is what makes accurate highlighting possible.
2. **Rabin-Karp rolling hash.** Every run of *k* consecutive tokens (a k-gram) is hashed with a rolling polynomial hash modulo the Mersenne prime 2⁶¹ − 1, so each hash fits in a Postgres `BIGINT`.
3. **Winnowing.** Slide a window of *w* hashes and keep the minimum of each window (the rightmost one on ties). This keeps a small, position-independent subset of hashes and **guarantees** that any shared run of at least *k + w − 1* tokens is detected. Defaults: code k = 10 tokens, w = 5; prose k = 20 characters, w = 10.
4. **Candidate search.** One indexed SQL query finds only the submissions that share at least one fingerprint with the new one.
5. **Scoring and highlighting.** For each candidate: Jaccard = |A ∩ B| / |A ∪ B|, scoreA = |A ∩ B| / |A|, scoreB = |A ∩ B| / |B|. Overlapping matched fingerprints are merged into a few aligned blocks for the diff viewer.

The engine (`lib/similarity.ts`) is pure TypeScript with no database or UI dependencies and is covered by 19 unit tests.

## Data model

| Table | Purpose | Key indexes |
|---|---|---|
| `Workspace` | A group of submissions; stores mode, k and w | UUID primary key (the secret link) |
| `Submission` | One file or pasted text, with its exact original content | `(workspaceId, createdAt)` |
| `Fingerprint` | One selected hash + start/end offsets | `(workspaceId, hash, submissionId)`, `(submissionId)` |
| `MatchReport` | Scores + matched spans for one pair (A = the smaller id) | unique `(submissionAId, submissionBId)`, `(workspaceId, maxScore DESC)`, `(submissionBId)` |

Deleting a workspace or submission cascades to its fingerprints and reports.

## API

| Method | Route | Description |
|---|---|---|
| `POST` | `/api/workspaces` | Create a workspace `{ title, mode: "CODE" \| "PROSE" }` |
| `GET` | `/api/workspaces/:id` | Workspace + submissions + leaderboard (top 500) + total pair count |
| `GET` | `/api/workspaces/:id/pairs` | Every pair in a compact form, for the heatmap |
| `GET` | `/api/workspaces/:id/export` | Every pair as a CSV download |
| `DELETE` | `/api/workspaces/:id` | Delete a workspace and everything in it |
| `POST` | `/api/workspaces/:id/submissions` | Multipart: `files` (repeatable), `pasteText`, `pasteName`, `isTemplate` |
| `DELETE` | `/api/submissions/:id` | Delete one submission and its reports |
| `GET` | `/api/reports/:id` | Both files' text + matched character ranges |

There is deliberately no "list all workspaces" endpoint: without accounts, it would expose everyone's workspaces.

## Tech stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · Prisma 7 with `@prisma/adapter-pg` · PostgreSQL on Neon · Vitest · deployed on Vercel.

## Running locally

```bash
git clone <your-repo-url>
cd code-similarity-checker
npm install
```

Create a `.env` file with your Neon connection strings:

```env
DATABASE_URL="postgresql://...-pooler...neon.tech/neondb?sslmode=require"   # pooled, used by the app
DIRECT_URL="postgresql://...neon.tech/neondb?sslmode=require"               # direct, used by Prisma CLI
```

Then:

```bash
npx prisma db push      # create the tables
npx prisma generate     # generate the client
npm run dev             # http://localhost:3000
```

## Testing

```bash
npm test                        # 19 unit tests for the similarity engine
bash scripts/test-api.sh        # end-to-end API test (needs `npm run dev` running)
bash scripts/test-api.sh https://your-app.vercel.app   # same test against production
```

Sample files are in `samples/`. Upload `starter.cpp` first with "This is starter code" ticked, then the rest.

## Limitations and ideas

- Uploading a template after student files doesn't recalculate earlier reports.
- Python indentation is ignored, so code differing only in block structure may look more similar than it is.
- Ideas: `.zip` upload, AST-based structural matching.

## References

- S. Schleimer, D. S. Wilkerson, A. Aiken. *Winnowing: Local Algorithms for Document Fingerprinting.* SIGMOD 2003.
