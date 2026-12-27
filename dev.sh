#!/bin/bash

# Start Claude Code with this repo's plugins loaded from source, for this session only.
# Extra arguments go to `claude`. After editing a plugin, run /reload-plugins in the session.

set -euo pipefail

PLUGINS_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/plugins"

# Pass each plugin folder, not plugins/ itself: Claude Code silently skips subfolders
# that have no plugin.json, and ours are defined in marketplace.json instead.
plugin_args=()
for dir in "$PLUGINS_DIR"/*/; do
  plugin_args+=(--plugin-dir "${dir%/}")
done

# --plugin-dir replaces the installed plugins without a message, and
# `claude plugin list` still shows the release, so say it here.
echo "DEV MODE: plugins load from $PLUGINS_DIR"

exec claude "${plugin_args[@]}" "$@"
