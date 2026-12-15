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
| [`sidebar-prs-pane`](mods/sidebar-prs-pane/) | Reports pane header positions for split previews in the Workbench sidebar. |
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

Move the pointer in a split tab to update its sidebar preview. Workbench remembers the pane positions when you switch tabs. Until it has measured the panes, the sidebar shows columns or a count. If you already installed Workbench, rerun the installer to link the new `sidebar-prs-pane` mod.

The tab bar selects a panel by ID; the layout assigns the mod that renders it. `repo-navigator` groups spaces by repository and reads the removal queue from `sidebar-prs-cleanup` and the saved splits from `one-sidebar-menu`.

With the Workbench sidebar visible, press `Cmd-Shift-B` on macOS or choose **Search worktree branches** in **Search or run**. Type a branch, repository, or path to filter the local checkouts known to the sidebar. Use the arrow keys and Enter to focus an existing space or open one for that checkout. To filter the sidebar in place, use the field next to **Worktrees**. Clearing it restores the previous collapsed groups.

## Install

Clone this repository to a permanent location. From the clone, run `./install.sh` on macOS or `.\install.ps1` in PowerShell on Windows. The Windows script creates symbolic links: enable Windows Developer Mode or use an elevated PowerShell if link creation is denied. Both installers link the mods and Workbench layout. Neither installs or replaces settings or themes. Only macOS installs the [Mac key bindings](example-config/keys.mac.json) as `keys.json`; Windows leaves `keys.json` untouched. Select **workbench** in Herdr’s layout switcher (`Cmd-Shift-L` on macOS). The installer does not change your active layout or copy spaces, tabs, or mod data.

If an older installation linked `settings.json` to this clone, remove only that link and restore your saved settings (on Windows, `settings.old.json`, if present).

Existing links to this clone are left alone. If a destination already exists, compare it with the file in the clone. Run `./install.sh --adopt-identical` (Windows: `.\install.ps1 -AdoptIdentical`) to back up identical regular files and replace them with links. For anything that differs, move it aside yourself before installing.

On Windows, the default destination is `$HOME\.config\herdr-app`. Set `$env:HERDR_APP_HOME` before running the installer if Herdr uses a different directory.

The PR panel needs an authenticated GitHub CLI (`gh`). Pinning an account uses Windows PowerShell on native Windows or Perl on macOS and WSL; following the active account needs only `gh`. Avatars use `curl`; without it the panel shows initials. Split and separate run in the Workbench sidebar and do not need Python.

In Workbench on Windows, the mouse Back and Forward buttons move through the terminals you have visited, including split panes. The buttons work with the pointer over a terminal; no key bindings are needed.

### Remaining Windows limitations

- `reviewer` uses `/dev/null` for its empty-tree fallback. Check root-commit diffs before relying on them on Windows.

Edit the config and mods in this clone. To check a mod, run `herdr-app check mods/<name>`. To uninstall, unlink the installed entries and restore any originals from the backup directory printed by the installer.

## Implementation details

Each mod keeps its own path helpers because Herdr restricts relative imports to the mod’s directory. Edit the helpers in the mod that uses them. There is no build or sync step.
