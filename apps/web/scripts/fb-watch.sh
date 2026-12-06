#!/bin/bash
# Waits for comments from the lab's comment tool (press C on a page) and prints the new ones.
# Exits when he presses "Done, send to Claude" (a "go" line), or when new notes have sat for 90 s.
# Run it in the background at the start of a UI session; relaunch it after handling a batch.
#   apps/web/.feedback/inbox.jsonl  one JSON line per note
#   apps/web/.feedback/done.txt     how many lines are already handled
#   apps/web/.feedback/status.json  { "<id>": { "status": "done", "reply": "..." } }  (the page polls it)
DIR="$(cd "$(dirname "$0")/.." && pwd)/.feedback"
INBOX="$DIR/inbox.jsonl"; DONE="$DIR/done.txt"
mkdir -p "$DIR"; touch "$INBOX"; [ -f "$DONE" ] || echo 0 > "$DONE"
seen=$(cat "$DONE" 2>/dev/null || echo 0)
quiet=0
while true; do
  total=$(wc -l < "$INBOX" | tr -d ' ')
  if [ "$total" -gt "$seen" ]; then
    if tail -n +"$((seen + 1))" "$INBOX" | grep -q '"type":"go"'; then break; fi
    quiet=$((quiet + 2)); [ "$quiet" -ge 90 ] && break
  fi
  sleep 2
done
echo "NEW COMMENTS (lines $((seen + 1)) to $total of $INBOX):"
tail -n +"$((seen + 1))" "$INBOX"
