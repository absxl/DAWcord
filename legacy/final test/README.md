# FL Discord RPC v1.3.24c

A lightweight Windows system-tray application that displays your FL Studio project and production status in Discord Rich Presence.

## Features

- Shows the current FL Studio project in Discord.
- Supports Mixing, Mastering, Sound Design, Arranging, Producing, and custom statuses.
- Displays Playing or Idle state.
- Includes a session timer with reset shortcut support.
- Provides a tray menu and optional keyboard shortcuts:
  - `Ctrl+Shift+F`: open the FL Discord menu
  - `Ctrl+Shift+R`: reset the session timer
- Shows whether FL Studio is connected or not detected.
- Checks for FL Studio every 30 seconds.
- Clears Discord Rich Presence when FL Studio closes or cannot be detected.
- Restores Rich Presence when FL Studio is detected again.
- Supports light and dark Solarized themes.
- Saves settings in `%APPDATA%\FLDiscordRPC\config.json`.
- Runs with a low resource footprint and no extra polling threads.

## Requirements

- Windows 10 or newer
- Discord desktop application running
- FL Studio running when you want Rich Presence to appear

The Python script installs missing Python packages automatically on first launch. The packaged executable does not require a separate Python installation.

## Download and Run

1. Download `FLDiscordRPC.exe` from the GitHub release.
2. Start Discord.
3. Run `FLDiscordRPC.exe`.
4. Open the tray menu to configure the status, project name, theme, and startup behavior.

Discord may take a moment to display the activity after the application connects.

## Build From Source

Install Python 3.10 or newer, then run:

```bat
build_exe.bat
```

The executable is created at:

```text
dist\FLDiscordRPC.exe
```

The build creates a temporary executable first, then promotes it to `dist\FLDiscordRPC.exe`. If the previous executable is still locked, the new build is saved as `dist\FLDiscordRPC-1.3.24c.exe`; close the old FL Discord RPC instance from the system tray before replacing the main executable.

The build script includes `fl_logo.png` automatically when that optional asset is present. Without it, the app uses a generated fallback tray icon.

## Discord Application Assets

The Discord application must contain these image assets if you want custom artwork in Rich Presence:

- `fl_logo`
- `icon_play`
- `icon_pause`
- `icon_record`

The Discord Application ID is configured in `fl_discord_rpc.py` as `DISCORD_CLIENT_ID` before building.

## Troubleshooting

### Discord says the application is not connected

Make sure the Discord desktop application is running. Rich Presence does not connect to the web browser version of Discord.

### FL Studio shows as not detected

Keep the main FL Studio window open and wait for the next 30-second check. The application supports common FL Studio title formats, including project names before or after `FL Studio`.

### The activity disappears

The activity is intentionally cleared when FL Studio is not detected. It returns automatically during the next successful check.

## Release Notes

See [RELEASE_NOTES.md](RELEASE_NOTES.md) for the latest release changes.
