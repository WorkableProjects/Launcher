#!/bin/bash
# Swaps the app bundle after the app has quit (S7). Written to <userData>/updates/install-<version>.sh and run
# detached. Every path arrives as a positional argument and is only ever used quoted; nothing is interpolated
# into this text.
#   $1 pid to wait for   $2 current bundle   $3 new bundle   $4 relaunch (1 or 0)   $5 log file
set -euo pipefail

pid="$1"
cur="$2"
new="$3"
relaunch="$4"
logfile="$5"

say() {
  printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S')" "$*" >>"$logfile" 2>/dev/null || true
}

say "START pid=$pid"

case "$pid" in
  '' | *[!0-9]*) say "FAIL bad pid"; exit 1 ;;
esac

# Wait for the app to exit: poll every 0.2 s, give up after 60 s.
waited=0
while kill -0 "$pid" 2>/dev/null; do
  sleep 0.2
  waited=$((waited + 1))
  if [ "$waited" -ge 300 ]; then
    say "FAIL app still running after 60 s, nothing changed"
    exit 1
  fi
done
say "app exited"

stamp="$(date +%s)"
old="$cur.old-$stamp"
incoming="$cur.new-$stamp"

# 1. Bring the new bundle next to the old one (a copy if it is on another volume), so the swap is two renames.
if ! mv -- "$new" "$incoming"; then
  say "FAIL could not move the new bundle next to the app, nothing changed"
  exit 1
fi
say "new bundle staged"

# 2. Old bundle aside.
if ! mv -- "$cur" "$old"; then
  say "FAIL could not move the current bundle aside"
  rm -rf -- "$incoming" || true
  exit 1
fi

# 3. New bundle into place; put the old one back on failure.
if ! mv -- "$incoming" "$cur"; then
  say "FAIL could not move the new bundle into place, restoring the old one"
  mv -- "$old" "$cur" || say "FAIL restore did not work, old bundle is at $old"
  exit 1
fi
say "swapped"

if command -v xattr >/dev/null 2>&1; then
  xattr -dr com.apple.quarantine "$cur" 2>/dev/null || true
fi

rm -rf -- "$old" || say "could not delete $old"
say "old bundle removed"

if [ "$relaunch" = "1" ]; then
  say "RELAUNCH $cur"
  if [ "$(uname)" = "Darwin" ]; then
    open -n "$cur" || say "FAIL open"
  fi
else
  say "no relaunch"
fi
say "DONE"
