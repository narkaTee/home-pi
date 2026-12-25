#!/bin/sh
set -eu

install -d -m 0700 -o roam -g roam /data/home /data/state

# Do not pass Supervisor credentials into Roam or its workers.
exec env -i HOME=/data/home USER=roam LOGNAME=roam PATH="$PATH" \
	gosu roam node /opt/home-pi-roam/launch.mjs
