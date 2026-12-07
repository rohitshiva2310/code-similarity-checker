#!/usr/bin/env bash
# API smoke test. Usage: bash scripts/test-api.sh [base-url]
# Defaults to http://localhost:3000 (run `npm run dev` first).
set -e
B="${1:-http://localhost:3000}/api"
json() { node -e "const j=JSON.parse(require('fs').readFileSync(0,'utf8')); $1"; }

echo "1) Creating a CODE workspace..."
ID=$(curl -sf -X POST "$B/workspaces" -H 'Content-Type: application/json' \
  -d '{"title":"API smoke test","mode":"CODE"}' | json 'console.log(j.id)')
echo "   workspace id: $ID"

echo "2) Uploading 5 files + 1 pasted snippet in ONE request..."
curl -s -X POST "$B/workspaces/$ID/submissions" \
  -F files=@samples/alice.cpp -F files=@samples/bob.cpp -F files=@samples/carol.cpp \
  -F files=@samples/dave.py -F files=@samples/erin.py \
  --form-string 'pasteText=print("hello world")' --form-string 'pasteName=frank.py' \
  | json 'for (const c of j.created) console.log("   ", c.filename.padEnd(10), c.language.padEnd(7), "top match:", c.topMatch ? c.topMatch.filename + " " + Math.round(c.topMatch.maxScore*100) + "%" : "-");
          if (j.failed.length) console.log("   FAILED:", j.failed);'

echo "3) Leaderboard (highest similarity first):"
curl -sf "$B/workspaces/$ID" | json '
  for (const r of j.reports) console.log("   ", r.submissionA.filename, "<->", r.submissionB.filename, Math.round(r.maxScore*100) + "%");
  require("fs").writeFileSync("/tmp/csc_report_id", j.reports[0].id);'

echo "4) First highlighted block of the top report:"
curl -sf "$B/reports/$(cat /tmp/csc_report_id)" | json '
  const s = j.matchedSpans[0];
  console.log("    A (" + j.submissionA.filename + "):", JSON.stringify(j.submissionA.rawContent.slice(s.aStart, s.aStart + 50)) + "...");
  console.log("    B (" + j.submissionB.filename + "):", JSON.stringify(j.submissionB.rawContent.slice(s.bStart, s.bStart + 50)) + "...");'

echo "5) Cleaning up (deleting the test workspace)..."
curl -sf -X DELETE "$B/workspaces/$ID" > /dev/null && echo "   deleted"
echo "All checks passed."
