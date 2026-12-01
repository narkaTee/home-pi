# pi-runtime

Creates Pi SDK sessions using a profile directory, a shared credentials/models directory, and a working directory. Pi persists session history under the profile's `sessions/` directory; sessions can be reopened by Pi session ID. Pi reads native profile settings and resources from the profile directory. The configured workspace is trusted: Pi can load project settings, resources and applicable context files there and in its parent directories. Extensions run with the server's privileges. Changes to files apply to new sessions.
