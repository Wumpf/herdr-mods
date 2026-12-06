# Herdr mods

Personal mods for Herdr and the [example config](example-config/) I use with them. Herdr supplies the stock mods; session state stays on your machine.

Heavily vibe coded. Don't expect fancy craftman's ship here.

## Mods

| Mod | What it does |
| --- | --- |
| [`github-prs`](mods/github-prs/) | Lists PRs that need your attention in a panel or the status bar. Open a PR in a browser or its worktree in a terminal or coding agent. |
| [`one-sidebar-menu`](mods/one-sidebar-menu/) | Combines terminals from selected tabs into a split view and lets you separate them again. |
| [`repo-navigator`](mods/repo-navigator/) | Lists spaces with their Git branches and PRs, and lets you switch worktrees. |
| [`reviewer`](mods/reviewer/) | Shows syntax-highlighted diffs. Comment on a line, hunk, or file and send the review to the space’s coding agent. |
| [`sidebar-prs-cleanup`](mods/sidebar-prs-cleanup/) | Checks Git worktrees and lets you choose which ones to remove. |
| [`sidebar-prs-menu`](mods/sidebar-prs-menu/) | Adds context menus for spaces, tabs, and panes, with shortcuts to open worktrees, PRs, and VS Code. |
| [`sidebar-prs-new-space`](mods/sidebar-prs-new-space/) | Creates a space from a folder and suggests the folder name as the space name. |
| [`sidebar-prs-tabs`](mods/sidebar-prs-tabs/) | Labels tabs with live agent titles or shell folder names unless you set a name yourself. |

## How the mods fit together

The [`workbench` layout](example-config/layouts/workbench.json) connects the mods like this:

```text
workbench
├── repo-navigator
│   ├── sidebar-prs-menu
│   │   ├── sidebar-prs-new-space
│   │   └── sidebar-prs-cleanup
│   ├── sidebar-prs-cleanup
│   └── one-sidebar-menu → github-prs (open PR in browser)
└── sidebar-prs-tabs
    ├── right-click tab → sidebar-prs-menu
    ├── Changes → changes panel → reviewer
    └── PRs → prs panel → github-prs
```

The tab bar selects a panel by ID; the layout assigns the mod that renders it. `repo-navigator` also reads the grouping choice from `sidebar-prs-menu`, the removal queue from `sidebar-prs-cleanup`, and the saved splits from `one-sidebar-menu`.

## Install

Clone this repository to a permanent location. From the clone, run `./install.sh` on macOS or `.\install.ps1` in PowerShell on Windows. The Windows script creates symbolic links: enable Windows Developer Mode or use an elevated PowerShell if link creation is denied. It links the mods and the contents of [`example-config/`](example-config/) into `${HERDR_APP_HOME:-$HOME/.config/herdr-app}`: the Workbench layout, key bindings, settings, and Atom One Dark theme. Select **workbench** in Herdr’s layout switcher (`Cmd-Shift-L` with these bindings). The installer does not change your active layout or copy spaces, tabs, or mod data.

Existing links to this clone are left alone. If a destination already exists, compare it with the file in the clone. Run `./install.sh --adopt-identical` (Windows: `.\install.ps1 -AdoptIdentical`) to back up identical regular files and replace them with links. For anything that differs, move it aside yourself before installing.

On Windows, the default destination is `$HOME\.config\herdr-app`. Set `$env:HERDR_APP_HOME` before running the installer if Herdr uses a different directory.

### Windows portability notes

The installer links the same files on both systems; it does not translate shortcuts or commands.

- `example-config/keys.json` uses `cmd-*` shortcuts and macOS actions such as `app.hide_others`. Use the layout switcher in the UI if the shortcut does not work. The settings, theme, and workbench layout have no apparent host-specific paths.
- `github-prs` runs `sh` helpers and needs authenticated `gh` on Herdr’s PATH. Its browser fallback uses `open`. `sidebar-prs-menu` uses `/usr/bin/open` for PR links, Finder, and VS Code. Installing Git alone does not provide those macOS actions.
- `one-sidebar-menu` launches split operations through `/bin/sh`, `nohup`, and `python3`; its helper falls back to the macOS Herdr app bundle when `herdr-app` is not on PATH.
- `repo-navigator` checks directories with `/bin/test`; it and `github-prs` also split local paths on `/`, which can misread Windows paths. `reviewer` uses `/dev/null` for its empty-tree fallback. Check these flows before relying on them on Windows.

Edit the config and mods in this clone. To check a mod, run `herdr-app check mods/<name>`. To uninstall, unlink the installed entries and restore any originals from the backup directory printed by the installer.
