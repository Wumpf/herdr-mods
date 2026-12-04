# Reloading Herdr mods

After editing a mod, check it from the repository root. If Herdr is running on macOS and the installed mod directory is a symlink to this checkout, touch the link to reload the mod in the open window:

```sh
mod=repo-navigator  # Set this to the mod you changed.
link="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/$mod"
herdr-app check "mods/$mod" && test -L "$link" && touch -h "$link"
```

Run this once per changed mod after the last edit. `check` validates the mod; it does not reload the window. Keep `-h`: it touches the symlink rather than its target. No reinstall or window restart is needed.

If the change does not appear, use `ls -ld "$link"` to check which checkout the link points to, and `herdr-app status` to check for load errors.
