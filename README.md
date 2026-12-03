# Herdr mods

Personal mods for Herdr. The repository does not include layouts, key bindings, app state, or stock mods.

Heavily vibe coded. Don't expect fancy craftman's ship here.

## Mods

| Mod | What it does |
| --- | --- |
| [`github-prs`](mods/github-prs/) | Shows which GitHub pull requests need your attention in the status bar. Open a PR in your browser, or open its worktree in a terminal or coding agent. |
| [`one-sidebar-menu`](mods/one-sidebar-menu/) | Combines terminals from selected tabs into a split view and lets you separate them into tabs again. |
| [`repo-navigator`](mods/repo-navigator/) | Lists spaces in the sidebar with Git branch and PR details, and lets you switch between worktrees. |
| [`reviewer`](mods/reviewer/) | Shows syntax-highlighted diffs. Comment on lines, hunks, or whole files, then send the review to the space’s coding agent. |
| [`sidebar-prs-cleanup`](mods/sidebar-prs-cleanup/) | Checks Git worktrees before removal and lets you review which ones to delete. |
| [`sidebar-prs-menu`](mods/sidebar-prs-menu/) | Adds context menus for panes, tabs, and spaces, with shortcuts to open worktrees, PRs, and VS Code. |
| [`sidebar-prs-new-space`](mods/sidebar-prs-new-space/) | Creates a space from a folder and suggests the folder name as the space name. |
| [`sidebar-prs-tabs`](mods/sidebar-prs-tabs/) | Shows the space’s tabs with live agent titles or shell folder names, while keeping names you set yourself. |

## Install

Clone this repository to a permanent location and run `./install.sh`.
It links each folder under `mods/` into `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/`.
It does not replace existing directories or unrelated links.
If a name conflicts, move the existing entry to a backup directory and run the script again.
Running the installer again keeps existing links to this clone.

Installing a mod does not activate it. Reference its name from a Herdr layout or another mod.
Edit files in the clone and run `herdr-app check ~/.config/herdr-app/mods/<name>` to check a mod.
To uninstall a mod, unlink its entry in Herdr’s mods directory; its source stays in the clone.
