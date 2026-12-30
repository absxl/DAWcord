<div align="center">

<img src="docs/brand/dawcord-icon.svg" width="112" alt="DAWcord">

# DAWcord

**Your studio, on the record.**

DAWcord keeps a record of every session in FL Studio, Ableton Live or Pro Tools and shows what you're working on as Discord Rich Presence. Free, open source, and everything stays on your computer.
You can Export Import sessions and makes statistics based on DAW usage.
[![Release](https://img.shields.io/github/v/release/absxl/DAWcord?style=flat-square)](https://github.com/absxl/DAWcord/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/absxl/DAWcord/total?style=flat-square)](https://github.com/absxl/DAWcord/releases/latest)
![Licence](https://img.shields.io/badge/licence-MIT-8834f5?style=flat-square)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-578aae?style=flat-square)
[![Website](https://img.shields.io/badge/Website-dawcord.carletti.work-ff7e1b?style=flat-square)](https://dawcord.carletti.work)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?style=flat-square&logo=discord&logoColor=white)](https://discord.gg/jeM65U49Rt)
[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support-ff5e5b?style=flat-square&logo=kofi&logoColor=white)](https://ko-fi.com/absxl)

**[Download for Windows](https://github.com/absxl/DAWcord/releases/latest)** · [Website](https://dawcord.carletti.work) · [Discord](https://discord.gg/jeM65U49Rt) · [Ko-fi](https://ko-fi.com/absxl)

</div>

![DAWcord with a FL Studio project and the Discord card](docs/screenshots/dashboard.png)

## Quick start

1. Download **`DAWcord_<version>_x64-setup.exe`** from the [latest release](https://github.com/absxl/DAWcord/releases/latest) and run it. It installs for your Windows account, without administrator rights.
2. Open a project in your DAW. DAWcord finds it within a second and puts it on your Discord profile.
3. Click the tray icon to show or hide the window. Right-click it for the menu, or press `Ctrl+Shift+F`.

Coming from FL Discord RPC? Your settings are imported on the first start.

## Features

| | |
| --- | --- |
| <img src="docs/icons/chart.svg" width="22" alt=""> **Session statistics**<br>Time per project, DAW, day and week, each figure next to the period before. Records, the hours you keep, and every session searchable. | <img src="docs/icons/share.svg" width="22" alt=""> **Share cards**<br>A card of your week in your DAW's colours, made on your computer, to save or copy. Nothing is uploaded. |
| <img src="docs/icons/waveform.svg" width="22" alt=""> **Rich Presence for three DAWs**<br>FL Studio, Ableton Live and Pro Tools are found on their own. When several are open, the one in front is shown. | <img src="docs/icons/palette.svg" width="22" alt=""> **The colours of your DAW**<br>FL Studio orange, Ableton amber, Pro Tools steel blue. In dark, light or OLED. |
| <img src="docs/icons/sparkle.svg" width="22" alt=""> **Auto mode**<br>Follows the sound your DAW outputs and goes idle after a quiet spell, so the card is right without a click. | <img src="docs/icons/sliders.svg" width="22" alt=""> **Your own words**<br>Eight statuses and three of your own, templates with `{project}`, `{status}` and `{time}`, and up to two buttons. |
| <img src="docs/icons/power.svg" width="22" alt=""> **Lives in the tray**<br>Close the window and it keeps running on 33 MB. It comes back with a click or a shortcut you choose, where you left it. | <img src="docs/icons/shield.svg" width="22" alt=""> **Signed updates**<br>From GitHub, Stable or Beta, with the release notes before anything is installed, and a way back. |
| <img src="docs/icons/keyboard.svg" width="22" alt=""> **Shortcuts that make sense**<br>`Esc` hides the window, `Ctrl+,` opens Settings, `Ctrl+1` to `5` switch pages. | <img src="docs/icons/moon.svg" width="22" alt=""> **Dark, light, OLED**<br>Follow Windows or pick one. OLED is pure black. English and Italian. |

## The colours of your DAW

The interface takes its accent from the DAW you are in, and so does the Discord card's artwork.

| FL Studio | Ableton Live | Pro Tools |
| --- | --- | --- |
| ![FL Studio](docs/screenshots/dashboard.png) | ![Ableton Live](docs/screenshots/dashboard-ableton.png) | ![Pro Tools](docs/screenshots/dashboard-pro-tools.png) |

| Light | OLED |
| --- | --- |
| ![The light theme](docs/screenshots/settings-light.png) | ![The OLED theme](docs/screenshots/dashboard-oled.png) |

## Statistics and sharing

Every session is written to a file on your computer, and nothing else. Compare each figure with the period before, keep your records, filter by DAW, search every session, and export to CSV or JSON.

[![The statistics page](docs/screenshots/stats.png)](docs/screenshots/stats.png)

Share the week as a picture or a few lines of text:

![A share card](docs/screenshots/share-card.png)

## Coming in DAWcord 3.0

In development, with no dates attached: wrapped stories for every month and the year, leaderboards (weekly, monthly and yearly, each also per DAW, global boards opt-in), friends who see that you're in the studio — never the project's name — and an optional public profile page for your figures. Signing in with Discord is optional; the app works signed out exactly as it does today.

## Install

| | Installer | Portable |
| --- | --- | --- |
| File | `DAWcord_<version>_x64-setup.exe` | `DAWcord_<version>_x64-portable.exe` |
| Size | 3.4 MB | 8.1 MB |
| | Start menu entry, updates inside the app | One file to put anywhere and run |
| | Installs for your account, no administrator rights | No installer, no entries |

Windows 10 and 11. The interface needs Microsoft Edge WebView2, which Windows 11 includes and the installer fetches if it is missing.

Windows SmartScreen may warn the first time, because the program is not code-signed. Choose **More info**, then **Run anyway**. Updates inside the app are signed separately and checked before anything is installed.

## Questions

**Does it send anything anywhere?**
Three things: the card, to the Discord app on your own computer; a request to GitHub to look for updates; and a check-in to the DAWcord website once a day, so that installations can be counted, which sends a random ID and the version number and nothing else. Both requests can be switched off. No accounts, no advertising, no trackers. The [privacy policy](docs/PRIVACY_POLICY.md) lists every file the app writes.

**Which DAWs does it work with?**
FL Studio, Ableton Live and Pro Tools today. The project is read from the DAW's window title, so a DAW update that changes the title can break detection until the next DAWcord release. The About page has a report you can paste into an issue.

**Where are my statistics kept?**
In one file on your computer: `stats.db`, inside DAWcord's data folder, which the Settings page can show you. Nothing is uploaded, ever. You can export any period to CSV or JSON, and clearing the statistics in the app empties the file for good.

**Do I need my own Discord application?**
No. DAWcord ships ready to use. For your own name and artwork on the card, create an application in the [Discord Developer Portal](https://discord.com/developers/applications) and enter its Application ID under **Settings → Discord application**; leave the field empty to use DAWcord's own. The [custom artwork guide](https://dawcord.carletti.work/guide) walks through it, and the pictures to upload are in [`docs/discord-assets`](docs/discord-assets).

**Why does Windows warn when I run it?**
The program is not code-signed with an Authenticode certificate, so SmartScreen cannot vouch for it yet.

**Is there a version for Mac or Linux?**
No. DAWcord is a Windows program, and depends on Windows' own audio metering for Auto mode.

## Build from source

Needs [Rust](https://rustup.rs), Node.js 20 or later, and the [WebView2 runtime](https://developer.microsoft.com/microsoft-edge/webview2/).

```powershell
npm install
npm run tauri dev      # the app, with the interface reloading on change
npm run tauri build    # the installer in src-tauri/target/release/bundle
```

```powershell
cargo test --manifest-path src-tauri/Cargo.toml   # the core
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo fmt --manifest-path src-tauri/Cargo.toml --check
npm test                                          # the interface
```

The website in [`site/`](site) is served by a Cloudflare Worker. `npm run site` gathers the fonts, the scroll library and the pictures into it after a change.

## How it is made

A Rust core does all the work on a single thread: it finds the DAW among the open windows, reads the project from the window title, measures the DAW's audio output, and talks to the Discord client over its local pipe. A React interface shows what the core is doing and can be closed at any time. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the design.

## Licence and support

[MIT](LICENSE). FL Studio is a trademark of Image-Line, Ableton Live of Ableton, and Pro Tools of Avid. DAWcord is not affiliated with any of them.

If DAWcord is useful to you, you can [support its author on Ko-fi](https://ko-fi.com/absxl).
