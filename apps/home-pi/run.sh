#!/bin/sh
set -eu
umask 077

fail() {
	printf '%s [error] %s\n' "$(date -u +'%Y-%m-%dT%H:%M:%S.%3NZ')" "$1" >&2
	exit 1
}

set -- /opt/home-pi/app/server.mjs
data_dir=/data/agent
if [ -L "$data_dir" ]; then
	fail "Home Pi data directory must not be a symbolic link."
fi
if [ ! -e "$data_dir" ]; then
	install -d -m 0700 -o node -g node "$data_dir" 2>/dev/null ||
		fail "Cannot create /data/agent. Check the app data mount and permissions."
elif [ ! -d "$data_dir" ]; then
	fail "Home Pi data path is not a directory."
elif [ "$(stat -c '%u:%g' "$data_dir")" != "$(id -u node):$(id -g node)" ]; then
	# Change the top-level owner only after the migration succeeds.
	find "$data_dir" -xdev -depth -mindepth 1 \
		-exec chown --no-dereference node:node -- {} + 2>/dev/null ||
		fail "Cannot migrate ownership under /data/agent. Check the app data permissions."
	chown --no-dereference node:node -- "$data_dir" 2>/dev/null ||
		fail "Cannot update ownership of /data/agent. Check the app data permissions."
	set -- "$@" --migrated-data
fi

export HOME=/home/node USER=node LOGNAME=node
unset SUPERVISOR_TOKEN
if [ -f /data/options.json ]; then
	# Keep Supervisor's options root-only. Node reads and closes the descriptor.
	exec 3</data/options.json
	set -- "$@" --read-app-options
fi
exec gosu node:node node "$@"
