#!/bin/sh
set -eu
folder=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$HOME"
exec node "$folder/launcher.mjs"
