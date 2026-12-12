#!/bin/sh
# Installs the usual-bot plugin once, for the main Bot (the default profile), links every other
# Hermes profile to that copy, and turns it on in each. It also takes out the two plugins it replaces
# (usual-push and usual-browser). Run it where your gateway runs, and again after adding a profile:
# a rerun turns older copies in profiles into links. It sits outside the plugin's folder: Hermes
# scans that folder when Usual Bot installs it.
set -eu
here=$(cd "$(dirname "$0")" && pwd)/usual-bot
root=${HERMES_HOME:-$HOME/.hermes}
name=usual-bot
real=$root/plugins/$name

# Whether a folder is a copy of this plugin: its manifest names it.
is_ours() { grep -Eq "^name:[[:space:]]*\"?$name\"?[[:space:]]*$" "$1/plugin.yaml" 2>/dev/null; }

take_out_replaced() { # the arguments that select a profile for `hermes`; its home
    home=$1
    shift
    # Their settings stay where they were, and this plugin reads them from there: your devices,
    # and the browser flags the old plugin wrote, which come back out when a Bot stops using them.
    for old in usual-push usual-browser; do
        if [ -d "$home/plugins/$old" ]; then hermes "$@" plugins remove "$old" >/dev/null || true; fi
    done
}

# The one real copy. Hermes refuses to update a plugin folder that's a link, so this is never one.
rm -rf "$real"
mkdir -p "$root/plugins"
cp -R "$here" "$real"
rm -rf "$real/tests"
find "$real" -name __pycache__ -type d -prune -exec rm -rf {} +
hermes plugins enable "$name" >/dev/null
take_out_replaced "$root"
echo "Installed for default."

for home in "$root"/profiles/*/; do
    [ -d "$home" ] || continue
    home=${home%/}
    profile=$(basename "$home")
    # A folder Hermes doesn't list as a profile is left alone.
    hermes -p "$profile" plugins list >/dev/null 2>&1 || { echo "Skipped $profile: not a profile."; continue; }
    slot=$home/plugins/$name
    # Relative, so the link still works if the whole Hermes folder moves.
    link=../../../plugins/$name
    if [ -L "$slot" ]; then
        [ "$(readlink "$slot")" = "$link" ] || rm "$slot"
    elif [ -d "$slot" ]; then
        if ! is_ours "$slot"; then
            echo "Skipped $profile: its plugins/$name isn't Usual Bot's. Move it, then run this again."
            continue
        fi
        rm -rf "$slot"
    elif [ -e "$slot" ]; then
        echo "Skipped $profile: something else is at plugins/$name."
        continue
    fi
    mkdir -p "$home/plugins"
    [ -L "$slot" ] || ln -s "$link" "$slot"
    hermes -p "$profile" plugins enable "$name" >/dev/null
    take_out_replaced "$home" -p "$profile"
    echo "Linked $profile."
done
echo "Restart your gateway (hermes gateway restart), and its dashboard if you run one."
