#!/usr/bin/env bash
# Read-only progress report for CipherFlow. Prints version, git state, and plan checklist.
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(git -C "$SCRIPT_DIR" rev-parse --show-toplevel 2>/dev/null || true)"
[ -n "$ROOT" ] || ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
cd "$ROOT" || { echo "Not inside the CipherFlow repo."; exit 1; }

echo "CipherFlow progress report — $(date +%Y-%m-%d)"
echo

ver="unknown"
if [ -f package.json ]; then
  ver="$(grep -m1 '"version"' package.json | sed -E 's/.*"version"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/')"
  [ -n "$ver" ] || ver="unknown"
fi
built="$(grep -o '<meta name="cipherflow-version" content="[^"]*"' index.html 2>/dev/null | sed 's/.*content="//;s/"$//')"
[ -n "$built" ] || built="missing"

echo "Version:  $ver (package.json) · built shell: $built"
if [ "$ver" = "$built" ]; then
  echo "Build:    in sync"
else
  echo "Build:    OUT OF SYNC — rebuild with node dev/build.mjs"
fi
echo

branch="$(git branch --show-current 2>/dev/null)"
[ -n "$branch" ] || branch="detached"
commits="$(git rev-list --count HEAD 2>/dev/null || echo 0)"
echo "Branch:   $branch · $commits commits"
git log -1 --format='Latest:   %h %ad %s' --date=short 2>/dev/null || true

changes="$(git status --porcelain 2>/dev/null | wc -l | tr -d ' ')"
echo "Worktree: $changes uncommitted path(s)"
if [ "$changes" -gt 0 ]; then
  git status --porcelain 2>/dev/null | awk '{ print "          " $0 }' | head -20
  if [ "$changes" -gt 20 ]; then
    echo "          … $((changes - 20)) more"
  fi
fi
echo

# Current plan: plans/CURRENT first, then the newest runnable plan per AGENTS.md.
plan=""
if [ -f plans/CURRENT ]; then
  candidate="$(sed -n '1p' plans/CURRENT | tr -d '\r' | sed -E 's/^[[:space:]]+|[[:space:]]+$//g')"
  if [ -n "$candidate" ] && [ -f "$candidate" ]; then
    plan="$candidate"
  elif [ -n "$candidate" ] && [ -f "plans/$candidate" ]; then
    plan="plans/$candidate"
  fi
fi

if [ -z "$plan" ]; then
  for f in $(ls -t plans/*.md 2>/dev/null); do
    base="$(basename "$f")"
    case "$base" in
      RUN-A-PLAN.md|MAKE-A-PLAN.md|TEMPLATE.md|PLAN-BRIEF.md|README.md) continue ;;
      *-brief.md) continue ;;
    esac
    grep -qE '^## \[ \] Step ' "$f" || continue
    ctx="$(grep -m1 '^\*\*Context:\*\*' "$f" || true)"
    [ -n "$ctx" ] || continue
    case "$ctx" in *'<placeholder>'*) continue ;; esac
    plan="$f"
    break
  done
fi

if [ -z "$plan" ]; then
  echo "Plan:     none found"
  exit 0
fi

title="$(grep -m1 '^# ' "$plan" | sed 's/^# //')"
[ -n "$title" ] || title="$plan"
total="$(grep -cE '^## \[[ x]\] Step ' "$plan")"
done_n="$(grep -cE '^## \[x\] Step ' "$plan")"
remaining=$((total - done_n))

echo "Plan:     $title"
echo "File:     $plan"
echo "Progress: $done_n/$total steps done"
echo
echo "Checklist:"
awk '
  /^## \[x\] Step / { sub(/^## \[x\] /, "  [x] "); print; next }
  /^## \[ \] Step / { sub(/^## \[ \] /, "  [ ] "); print; next }
' "$plan"
echo

next_line="$(grep -m1 -E '^## \[ \] Step ' "$plan" || true)"
if [ -n "$next_line" ]; then
  echo "Next:     ${next_line#\#\# \[ \] }"
elif [ "$total" -gt 0 ]; then
  echo "Next:     none — plan complete"
else
  echo "Next:     none — plan has no steps"
fi
