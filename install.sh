#!/bin/sh
set -eu

repo=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
home=${HERDR_APP_HOME:-"$HOME/.config/herdr-app"}
adopt=false
case $#:$* in
    0:) ;;
    1:--adopt-identical) adopt=true ;;
    *) printf 'Usage: %s [--adopt-identical]\n' "$0" >&2; exit 2 ;;
esac

# Check every destination before installing anything.
backup=
for pass in check install; do
    for src in "$repo"/mods/* "$repo"/example-config/*.json "$repo"/example-config/layouts/*.json "$repo"/example-config/themes/*.json; do
        case $src in
            "$repo"/mods/*) rel=mods/${src##*/}; [ -f "$src/mod.json" ] || exit 1 ;;
            "$repo/example-config/keys.mac.json") rel=keys.json ;;
            *) rel=${src#"$repo/example-config/"}; [ -f "$src" ] || exit 1 ;;
        esac
        link=$home/$rel
        if [ -L "$link" ] && [ "$link" -ef "$src" ]; then continue; fi
        if [ "$rel" = keys.json ] && [ -L "$link" ] && [ "$(readlink "$link")" = "$repo/example-config/keys.json" ]; then
            # Migrate the link made by this installer before the keymap was renamed.
            if [ "$pass" = install ]; then ln -sfn "$src" "$link"; fi
            continue
        fi
        if [ -e "$link" ] || [ -L "$link" ]; then
            if ! $adopt || [ -L "$link" ] || [ ! -f "$src" ] || [ ! -f "$link" ] || ! cmp -s "$src" "$link"; then
                printf 'Move %s aside first.\n' "$link" >&2
                exit 1
            fi
            if [ "$pass" = install ]; then
                if [ -z "$backup" ]; then
                    backup=$(mktemp -d "$home/config-backup.XXXXXX")
                    printf 'Backing up original files to %s\n' "$backup"
                fi
                mkdir -p "$(dirname "$backup/$rel")"
                mv "$link" "$backup/$rel"
            fi
        fi
        if [ "$pass" = install ]; then
            mkdir -p "$(dirname "$link")"
            ln -s "$src" "$link"
        fi
    done
done
