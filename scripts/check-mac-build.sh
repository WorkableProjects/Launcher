#!/usr/bin/env bash
# Inspects the built macOS bundle and DMG (plan 9.5 step 7). Run on macOS after electron-builder.
#   bash scripts/check-mac-build.sh [dist-dir]
# Exits non-zero on the first failed check.
set -uo pipefail

DIST="${1:-dist}"
FAILED=0
fail() { echo "FAIL: $*"; FAILED=1; }
ok() { echo "ok:   $*"; }
section() { echo; echo "== $* =="; }

APP="$(find "$DIST" -maxdepth 2 -name '*.app' -type d | head -n 1)"
[ -n "$APP" ] || { echo "FAIL: no .app bundle under $DIST"; exit 1; }
PLIST="$APP/Contents/Info.plist"
echo "App bundle: $APP"

section "Bundle tree (2 levels)"
find "$APP" -maxdepth 2 | sort | sed "s#^$APP#.#"

section "Icon"
ICON="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIconFile' "$PLIST" 2>/dev/null || true)"
echo "CFBundleIconFile = ${ICON:-<none>}"
if [ -z "$ICON" ]; then fail "CFBundleIconFile is not set"; else
  case "$ICON" in *.icns) ;; *) ICON="$ICON.icns" ;; esac
  if [ -f "$APP/Contents/Resources/$ICON" ]; then ok "Resources/$ICON exists"; else fail "Resources/$ICON is missing"; fi
fi

section "Architectures"
EXE_NAME="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$PLIST")"
EXE="$APP/Contents/MacOS/$EXE_NAME"
LIPO="$(lipo -info "$EXE" 2>&1)"; echo "$LIPO"
case "$LIPO" in *x86_64*) ok "x86_64 present" ;; *) fail "x86_64 missing" ;; esac
case "$LIPO" in *arm64*) ok "arm64 present" ;; *) fail "arm64 missing" ;; esac

section "Signature"
SIG="$(codesign -dv --verbose=4 "$APP" 2>&1)"; echo "$SIG"
case "$SIG" in *"Signature=adhoc"*) ok "ad-hoc signature" ;; *) fail "bundle is not ad-hoc signed" ;; esac
if codesign --verify --deep --strict "$APP" 2>&1; then ok "codesign --verify passed"; else fail "codesign --verify failed"; fi

section "Electron fuses (S9)"
# Reads the fuse wire from the built binary; each must match electron-builder.yml electronFuses.
FUSES="$(node -e '
  const { getCurrentFuseWire, FuseV1Options: O } = require("@electron/fuses");
  getCurrentFuseWire(process.argv[1]).then((w) => {
    const want = { RunAsNode: 48, EnableNodeOptionsEnvironmentVariable: 48, EnableNodeCliInspectArguments: 48,
      EnableCookieEncryption: 49, OnlyLoadAppFromAsar: 49, EnableEmbeddedAsarIntegrityValidation: 49,
      GrantFileProtocolExtraPrivileges: 48 };
    let bad = 0;
    for (const [name, v] of Object.entries(want)) {
      const got = w[O[name]];
      const okv = got === v;
      if (!okv) bad++;
      console.log((okv ? "ok:   " : "FAIL: ") + name + " = " + (got === 49 ? "on" : got === 48 ? "off" : String(got)));
    }
    process.exit(bad ? 1 : 0);
  }, (e) => { console.log("FAIL: could not read fuses: " + e.message); process.exit(1); });
' "$APP" 2>&1)"; FRC=$?
echo "$FUSES"
[ $FRC -eq 0 ] || fail "Electron fuses do not match electron-builder.yml"

section "Dock icons"
for f in default dark mono; do
  if [ -f "$APP/Contents/Resources/dock/$f.png" ]; then ok "Resources/dock/$f.png"; else fail "Resources/dock/$f.png is missing"; fi
done

section "DMG"
DMG="$(find "$DIST" -maxdepth 1 -name '*.dmg' | head -n 1)"
if [ -z "$DMG" ]; then fail "no .dmg in $DIST"; else
  echo "DMG: $DMG"
  MNT="$(mktemp -d)"
  if hdiutil attach "$DMG" -nobrowse -readonly -noverify -mountpoint "$MNT" >/dev/null; then
    ls -la "$MNT"
    if ls -d "$MNT"/*.app >/dev/null 2>&1; then ok "DMG holds an app"; else fail "DMG has no .app"; fi
    if [ -L "$MNT/Applications" ]; then ok "Applications symlink present"; else fail "Applications symlink missing"; fi
    hdiutil detach "$MNT" -force >/dev/null || fail "could not detach the DMG"
  else
    fail "DMG did not mount"
  fi
fi

section "Launch check"
DATA="$(mktemp -d)"
OUT="$(mktemp)"
LAUNCHER_SMOKE=1 LAUNCHER_DATA_DIR="$DATA" "$EXE" >"$OUT" 2>&1 &
PID=$!
FOUND=0
for _ in $(seq 1 60); do
  if grep -q '^SMOKE {"ok":true' "$OUT" 2>/dev/null; then FOUND=1; break; fi
  kill -0 "$PID" 2>/dev/null || break
  sleep 1
done
if [ "$FOUND" = 1 ]; then
  # Smoke mode quits on its own; give it a few seconds, then stop it.
  for _ in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$PID" 2>/dev/null || break; sleep 1; done
  if kill -0 "$PID" 2>/dev/null; then kill "$PID" 2>/dev/null; fail "app did not quit after the smoke run"; else ok "app quit by itself"; fi
  grep '^SMOKE ' "$OUT" | head -n 1
  ok "smoke line reported ok:true"
else
  kill "$PID" 2>/dev/null || true
  echo "---- app output ----"; cat "$OUT"; echo "--------------------"
  fail "no 'SMOKE {\"ok\":true' line within 60 s"
fi

echo
if [ "$FAILED" = 0 ]; then echo "ALL MAC BUILD CHECKS PASSED"; else echo "MAC BUILD CHECKS FAILED"; fi
exit "$FAILED"
