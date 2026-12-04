# Code style

Run `npm ci` once from the repository root. Use `npm run format` to format mod JavaScript and JSON, including the example config. Use `npm run format:check` to check without writing. Node is only needed for development.

- Give names to conditions that encode a rule, such as whether a PR needs review. Use an `if` when a nested ternary would hide the cases.
- If a UI callback mixes data conversion, rendering, and side effects, move the conversion into a named function that you can test without Herdr.
- Use names that describe what a value holds. Short names are fine in a short scope; avoid carrying them across a whole handler.
- Comment on constraints that the code cannot show, such as why a diff row cannot contain an input. Do not narrate each step.

# Reloading Herdr mods

After editing a mod, check it from the repository root. If Herdr is running on macOS and the installed mod directory is a symlink to this checkout, touch the link to reload the mod in the open window:

```sh
mod=repo-navigator  # Set this to the mod you changed.
link="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/$mod"
herdr-app check "mods/$mod" && test -L "$link" && touch -h "$link"
```

Run this once per changed mod after the last edit. `check` validates the mod; it does not reload the window. Keep `-h`: it touches the symlink rather than its target. No reinstall or window restart is needed.

If the change does not appear, use `ls -ld "$link"` to check which checkout the link points to, and `herdr-app status` to check for load errors.
