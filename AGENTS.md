# Code style

Run `npm ci` once from the repository root. Use `npm run format` to format mod JavaScript and JSON, including the example config. Use `npm run format:check` to check without writing. Node is only needed for development.

- Give names to conditions that encode a rule, such as whether a PR needs review. Use an `if` when a nested ternary would hide the cases.
- If a UI callback mixes data conversion, rendering, and side effects, move the conversion into a named function that you can test without Herdr.
- Use names that describe what a value holds. Short names are fine in a short scope; avoid carrying them across a whole handler.
- Comment on constraints that the code cannot show, such as why a diff row cannot contain an input. Do not narrate each step.

# Portability

- Distinguish the desktop from the machine that runs a command. Choose browser and file-manager actions for the desktop. Choose Git commands, tools, and paths for the checkout: native Windows, macOS, a WSL distribution (`settings()?.wsl`), or a remote space. Pass `on` for remote commands.
- Prefer Herdr APIs. For example, use `cx.open_url()` for HTTP(S) links and Herdr commands to move terminals. If an operation must finish after a popup closes, give it to the persistent sidebar rather than starting a detached shell process.
- Call tools such as `git`, `gh`, and `curl` with `exec(program, args, { cwd, on })`. Pass paths and queries as arguments, not shell source. Do not assume Git Bash, Homebrew, or a particular terminal profile is on Herdr’s PATH. Keep platform-specific launchers small. If an optional tool is missing, disable only its feature (for example, show initials instead of an avatar).
- Use the mod’s path helpers for comparisons; keep the original spelling for Git and display. Match whole directory components. Prefer exact spelling with normalized separators; ask Git for the checkout’s root and admin directory when paths differ. Never infer identity from case alone on macOS, Windows, or a network share. Before removal, keep the checkout if identity is ambiguous or a probe fails. Use Git’s NUL-delimited output (`-z`) when listing worktrees.
- Treat a directory probe as **present**, **missing**, or **unknown**. A denied read, failed command, or unreachable machine is not evidence that a checkout is gone. Keep its saved state and retry later.
- Keep platform defaults intact. Do not install the macOS keymap on Windows or translate every `Cmd` binding to `Ctrl`: that can take shortcuts such as `Ctrl-C` away from the terminal.
- Run `npm test` for portability changes. Use disposable worktrees for cleanup tests; include mixed separators, UNC paths, and case-sensitive Unix paths. For desktop actions, distinguish a passing `herdr-app check` from a live test on the target OS. Verify a suspected incompatibility with the actual tool before adding a workaround: Git for Windows, for example, accepts `/dev/null` in `git hash-object`.

# Reloading Herdr mods

After editing a mod, check it from the repository root. If Herdr is running on macOS or Windows and the installed mod directory is a symlink to this checkout, touch the link to reload the mod in the open window. On Windows, run this in Git Bash: saving a file in the checkout may not trigger a reload, but touching the installed link does (verified with Herdr 0.1.20).

```sh
mod=repo-navigator  # Set this to the mod you changed.
link="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/$mod"
herdr-app check "mods/$mod" && test -L "$link" && touch -h "$link"
```

Run this once per changed mod after the last edit. `check` validates the mod; it does not reload the window. Keep `-h`: it touches the symlink rather than its target. No reinstall or window restart is needed.

If the change does not appear, use `ls -ld "$link"` to check which checkout the link points to, and `herdr-app status` to check for load errors.
