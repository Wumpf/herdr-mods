# Herdr mods

Personal mods for Herdr. The repository does not include layouts, key bindings, app state, or stock mods.

## Install

Clone this repository to a permanent location and run `./install.sh`.
It links each folder under `mods/` into `${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods/`.
It does not replace existing directories or unrelated links.
If a name conflicts, move the existing entry to a backup directory and run the script again.
Running the installer again keeps existing links to this clone.

Installing a mod does not activate it. Reference its name from a Herdr layout or another mod.
Edit files in the clone and run `herdr-app check ~/.config/herdr-app/mods/<name>` to check a mod.
To uninstall a mod, unlink its entry in Herdr’s mods directory; its source stays in the clone.
