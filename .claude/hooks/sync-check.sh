#!/usr/bin/env bash
# SessionStart hook: tell Claude what teammates pushed to origin/working.
# Read-only: fetches, never pulls or merges. Always exits 0 so a session still starts offline.
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

if ! timeout 50 git fetch --quiet origin 2>/dev/null; then
  echo "Repo sync: could not reach GitHub; working from the local copy."
  exit 0
fi

branch=$(git rev-parse --abbrev-ref HEAD)
echo "Repo sync (current branch: $branch)"

behind=$(git rev-list --count HEAD..origin/working 2>/dev/null || echo 0)
if [ "$behind" -gt 0 ]; then
  echo "origin/working has $behind commit(s) that $branch does not:"
  git log --oneline -n 15 HEAD..origin/working
  echo "Files changed on working since $branch split off:"
  git diff --stat HEAD...origin/working | tail -n 25
  echo "Tell the owner about these at the start of your reply and suggest bringing them in before new work. Do not pull or merge on your own."
else
  echo "Up to date with origin/working."
fi

if upstream=$(git rev-parse --abbrev-ref '@{u}' 2>/dev/null) && [ "$upstream" != "origin/working" ]; then
  mine=$(git rev-list --count "HEAD..$upstream")
  [ "$mine" -gt 0 ] && echo "$upstream also has $mine commit(s) not pulled into this copy."
fi
exit 0
