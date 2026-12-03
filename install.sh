#!/bin/sh
# Installs the review mod. --link symlinks it to this checkout instead of copying (for working on it).
set -e
here=$(cd "$(dirname "$0")" && pwd)
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
target="$app/mods/review"
link=false; [ "$1" = "--link" ] && link=true

if [ -e "$target" ] || [ -L "$target" ]; then
  if [ -L "$target" ] && [ "$(readlink "$target")" = "$here/mods/review" ]; then echo "already linked: $target"; exit 0; fi
  if ! $link && diff -rq -x jsconfig.json -x gpui-kit.d.ts -x .DS_Store "$here/mods/review" "$target" >/dev/null 2>&1; then echo "already installed: $target"; exit 0; fi
  echo "$target exists and differs from this checkout; move it away and rerun" >&2; exit 1
fi
mkdir -p "$app/mods"
if $link; then ln -s "$here/mods/review" "$target"; else cp -R "$here/mods/review" "$target"; fi
command -v herdr-app >/dev/null && herdr-app check "$target"
echo "installed: $target"
