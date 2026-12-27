#!/bin/sh
set -eu
umask 077

data_dir=/data/agent
if [ -L "$data_dir" ]; then
	echo "Home Pi data directory must not be a symbolic link." >&2
	exit 1
fi
if [ ! -e "$data_dir" ]; then
	install -d -m 0700 -o node -g node "$data_dir"
elif [ ! -d "$data_dir" ]; then
	echo "Home Pi data path is not a directory." >&2
	exit 1
elif [ "$(stat -c '%u:%g' "$data_dir")" != "$(id -u node):$(id -g node)" ]; then
	# Change the top-level owner only after the migration succeeds.
	find "$data_dir" -xdev -depth -mindepth 1 \
		-exec chown --no-dereference node:node -- {} +
	chown --no-dereference node:node -- "$data_dir"
fi

export HOME=/home/node USER=node LOGNAME=node
unset SUPERVISOR_TOKEN
if [ -f /data/options.json ]; then
	# Keep Supervisor's options root-only. Node reads and closes the descriptor.
	exec 3</data/options.json
	exec gosu node:node node /opt/home-pi/app/server.mjs --read-app-options
fi

exec gosu node:node node /opt/home-pi/app/server.mjs
