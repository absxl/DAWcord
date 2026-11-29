# FL Discord RPC v1.3.24c

## What's New

- Added an FL Studio connection indicator showing `Connected` or `Not detected`.
- FL Studio detection now refreshes every 30 seconds.
- Discord Rich Presence automatically clears when FL Studio is closed or no longer detected.
- Rich Presence automatically resumes when FL Studio is detected again.
- Improved compatibility with multiple FL Studio window-title formats.
- Added a fallback project name so Discord never receives an empty activity details field.
- Improved PyInstaller resource handling for the optional FL Studio logo.
- Updated the build script to include `fl_logo.png` in packaged builds when available.

## Performance

- Uses a single lightweight connection check every 30 seconds.
- Uses an interruptible wait so the application can shut down promptly.
- Adds no additional polling threads or repeating UI timers.
- Keeps Discord updates limited to meaningful state or project changes.

## Upgrade

Replace the previous executable with the new `dist/FLDiscordRPC.exe` and ensure Discord is running before starting the application.
