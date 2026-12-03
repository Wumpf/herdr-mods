#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
dest=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}/mods
mkdir -p "$dest"

for src in "$repo"/mods/*; do
    [ -f "$src/mod.json" ] || exit 1
    link=$dest/${src##*/}
    if [ -e "$link" ] || [ -L "$link" ]; then
        [ -L "$link" ] && [ "$link" -ef "$src" ] && continue
        printf 'Move %s aside first. Nothing was linked.\n' "$link" >&2
        exit 1
    fi
done

for src in "$repo"/mods/*; do
    link=$dest/${src##*/}
    [ -L "$link" ] || ln -s "$src" "$link"
done
