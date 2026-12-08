# Similarity Checker

A full-stack web app that finds copied code and text. Users create a workspace, upload or paste submissions, and get a ranked list of the most similar pairs, plus a side-by-side viewer that highlights every matching block.

It uses the **winnowing** document-fingerprinting algorithm (Schleimer, Wilkerson & Aiken, *Winnowing: Local Algorithms for Document Fingerprinting*, SIGMOD 2003), with fingerprints stored in an **indexed PostgreSQL table** so a new upload is only compared with submissions that actually share fingerprints instead of with every file (no O(N²) brute force).

**Live demo:** https://code-similarity-checker.vercel.app

## Features

- **Code and prose modes:** C, C++, Java, Python and JavaScript/TypeScript, where renamed variables, edited comments and reformatting don't hide copying, plus essays and reports, where case, spacing and punctuation are ignored.
- **Batch upload with starter-code exclusion:** up to 50 files plus pasted text at once; code everyone was given is left out of the scores.
- **Ranked results and heatmap:** a leaderboard colored red / amber / green, and an N × N matrix that groups files which copied from each other.
- **Side-by-side viewer and exports:** one color per matching block with click-to-jump, PDF export of any comparison, and a CSV of all pairs.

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

1. **Normalize / tokenize.** In code mode a hand-written scanner removes comments, whitespace and `#include`/`import` lines, and turns every identifier into `V`, number into `N` and string into `S`, keeping keywords and operators. `int total = count + 1;` becomes `int V = V + N ;`. In prose mode, every letter or digit is a lower-cased token. Every token keeps its offsets in the original text, which makes accurate highlighting possible.
2. **Rabin-Karp rolling hash.** Every run of *k* consecutive tokens (a k-gram) is hashed with a rolling polynomial hash modulo the Mersenne prime 2⁶¹ − 1, so each hash fits in a Postgres `BIGINT`.
3. **Winnowing.** A window of *w* hashes slides over the sequence and the minimum of each window is kept (the rightmost one on ties). This keeps a small, position-independent subset of hashes and guarantees that any shared run of at least *k + w − 1* tokens is detected. Defaults: code k = 10 tokens, w = 5; prose k = 20 characters, w = 10.
4. **Candidate search.** One indexed SQL query finds only the submissions that share at least one fingerprint with the new one.
5. **Scoring and highlighting.** For each candidate: Jaccard = |A ∩ B| / |A ∪ B|, scoreA = |A ∩ B| / |A|, scoreB = |A ∩ B| / |B|. Overlapping matched fingerprints are merged into a few aligned blocks for the diff viewer.

The engine (`lib/similarity.ts`) is pure TypeScript with no database or UI dependencies and is covered by 19 unit tests.

## Data model

| Table | Purpose | Key indexes |
|---|---|---|
| `Workspace` | A group of submissions; stores mode, k and w | UUID primary key (used in share links) |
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

There is no "list all workspaces" endpoint: workspaces have no accounts, so each one is reachable only through its unguessable UUID link.

## Tech stack

Next.js 16 (App Router, TypeScript) · Tailwind CSS 4 · Prisma 7 with `@prisma/adapter-pg` · PostgreSQL on Neon · Vitest · deployed on Vercel.

## Running locally

```bash
git clone https://github.com/rohitshiva2310/code-similarity-checker.git
cd code-similarity-checker
npm install
```

Create a `.env` file with the Neon connection strings:

```env
DATABASE_URL="postgresql://...-pooler...neon.tech/neondb?sslmode=require"   # pooled, used by the app
DIRECT_URL="postgresql://...neon.tech/neondb?sslmode=require"               # direct, used by the Prisma CLI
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
bash scripts/test-api.sh        # end-to-end API test (requires `npm run dev` to be running)
bash scripts/test-api.sh https://code-similarity-checker.vercel.app   # same test against production
```

Sample files are in `samples/`. For a starter-code demo, upload `starter.cpp` first with "This is starter code" ticked, then the other files.