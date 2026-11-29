# @home-pi/pi-runtime

Creates Pi SDK sessions from an in-process `Profile` and separately supplied shared resources (`agentDir` and `cwd`). The host owns profile storage, parsing, validation and session lifecycle. The runtime does not read profile files.

Only tool-free sessions are supported currently. Profiles and extensions are not security isolation boundaries.
