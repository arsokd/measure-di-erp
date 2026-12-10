#!/bin/bash
# Session-start routine (works in any project that has these files).
# Runs at every session start, resume, /clear and auto-compact. Whatever this
# prints is added to Claude's context, so a fresh chat always starts with the
# latest PROGRESS.md and the start/end routine below.
set -uo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

source="$(jq -r '.source // "startup"' 2>/dev/null || echo startup)"

echo "=== SESSION ROUTINE (from .claude/hooks/session-start.sh, source: $source) ==="
echo "1. CLAUDE.md is already loaded. PROGRESS.md is included below - read it"
echo "   before doing anything, and in your FIRST reply tell the owner in 2-3"
echo "   plain-language lines where things stand and what the next step is."
echo "2. Before the chat ends - the owner says they're done, going to bed,"
echo "   'bye', or mentions /clear - ASK: 'Shall I update PROGRESS.md and"
echo "   CLAUDE.md before you close/clear?' (or suggest running /wrapup)."
echo "   /clear wipes this chat's memory instantly, so this must happen BEFORE it."

# Safety net: notes edited but never committed/pushed in an earlier chat.
pending="$(git status --porcelain -- PROGRESS.md CLAUDE.md 2>/dev/null)"
if [ -n "$pending" ]; then
  echo "3. WARNING: PROGRESS.md / CLAUDE.md have changes that were never"
  echo "   committed (probably from the previous chat). Tell the owner and"
  echo "   offer to commit + push them now:"
  echo "$pending"
fi
echo

if [ -f PROGRESS.md ]; then
  echo "=== PROGRESS.md (current contents) ==="
  cat PROGRESS.md
else
  echo "(No PROGRESS.md in this project yet - offer to create one.)"
fi
exit 0
