#!/usr/bin/env bash
# Prints the commit of the newest "Deploy Worker" run on main whose Deploy step succeeded,
# or nothing. A run that skipped the deploy does not count: what it checked out never went live.
set -euo pipefail
repo="$1"

gh api "repos/$repo/actions/workflows/worker.yml/runs?branch=main&status=success&per_page=50" \
  --jq '.workflow_runs[] | "\(.id) \(.head_sha)"' |
  while read -r id sha; do
    deployed=$(gh api "repos/$repo/actions/runs/$id/jobs" \
      --jq '[.jobs[].steps[]? | select(.name == "Deploy" and .conclusion == "success")] | length')
    if [ "$deployed" -gt 0 ]; then
      echo "$sha"
      break
    fi
  done
