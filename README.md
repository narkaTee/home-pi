# home-pi

## Configuration

home-pi aims for maximum Pi compatibility. Each profile is a native Pi agent directory with its own workspace. Home Pi adds profile identity and shared provider configuration. Pi handles settings, packages, and extension discovery as usual.

```text
<data>/
├── shared/                  # Provider credentials, model definitions, and model defaults
└── profiles/
    └── <id>/                # Pi agent directory for this profile simelar to ~/.pi/agent/
        ├── profile.json     # Home Pi profile identity
        ├── settings.json    # Native Pi profile settings
        ├── extensions/      # Profile extensions
        ├── sessions/        # Saved sessions
        └── workspace/       # Session working directory
            └── .pi/         # Optional native Pi project settings and extensions
```

Pi reads profile settings from the agent directory and project settings from the workspace’s `.pi/` directory. Each profile gets a separate working directory without introducing a Home Pi configuration format for Pi settings.
